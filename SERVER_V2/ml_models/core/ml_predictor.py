"""
ml_predictor.py — Real-time battery fault inference engine.

Pipeline per call:
  Buffer (WINDOW_SIZE) → extract_fault_features (72-dim)
  → Isolation Forest  → anomaly score / normal decision
  → XGBoost           → fault-type label + per-class probabilities
  → Confidence        = 0.7 × xgb_max_prob + 0.3 × anomaly_score

Return contract:
  predict_fault() → (label, confidence, anomaly_score, prob_dict, all_classes)

  label options:
    "collecting"        — not enough data yet (< WINDOW_SIZE rows)
    "normal"            — Isolation Forest says inlier
    "uncertain_anomaly" — anomaly detected but XGBoost confidence below gate
    "over_temperature" / "over_voltage" / "under_voltage" / "over_current"
    "ml_unavailable"    — models missing (run training first)
"""

import json
import logging
from collections import deque

import joblib
import numpy as np

from ml_models.config import (
    CONFIDENCE_GATE,
    FAULT_CLASSIFIER_PATH,
    FAULT_LABEL_ENCODER_PATH,
    FAULT_SCALER_PATH,
    FEATURE_COLUMNS,
    IF_SCALER_PATH,
    IF_SCORE_RANGE_PATH,
    ISOLATION_FOREST_PATH,
    METADATA_PATH,
    NORMAL_LABEL,
    WINDOW_SIZE,
)

logger = logging.getLogger(__name__)


def _load(path, name):
    if not path.exists():
        logger.warning("%s missing at %s — run training/train_hybrid_pipeline.py first", name, path)
        return None
    try:
        return joblib.load(path)
    except Exception as exc:
        logger.exception("Failed to load %s: %s", name, exc)
        return None


# ─── Load models once at import time ──────────────────────────────────────────

logger.info("Loading ML models …")

iforest          = _load(ISOLATION_FOREST_PATH, "Isolation Forest")
if_scaler        = _load(IF_SCALER_PATH,        "IF scaler")
fault_classifier = _load(FAULT_CLASSIFIER_PATH, "fault classifier")
fault_scaler     = _load(FAULT_SCALER_PATH,     "fault scaler")
label_encoder    = _load(FAULT_LABEL_ENCODER_PATH, "label encoder")

# Load IF score range and confidence gate from metadata
_if_score_min = -0.1
_if_score_max =  0.1
_conf_gate    = CONFIDENCE_GATE

if METADATA_PATH.exists():
    try:
        _meta = json.loads(METADATA_PATH.read_text(encoding="utf-8"))
        _if_score_min = float(_meta.get("if_score_min", _if_score_min))
        _if_score_max = float(_meta.get("if_score_max", _if_score_max))
        _conf_gate    = float(_meta.get("confidence_gate", CONFIDENCE_GATE))
        logger.info("Metadata loaded — IF score range [%.4f, %.4f]", _if_score_min, _if_score_max)
    except Exception as exc:
        logger.warning("Could not read metadata: %s", exc)
elif if_scaler is not None:
    # Fallback: try to load score range directly from its own pkl
    _score_range_obj = _load(IF_SCORE_RANGE_PATH, "IF score range")
    if _score_range_obj is not None:
        _if_score_min, _if_score_max = _score_range_obj

_models_ready = all(m is not None for m in [iforest, if_scaler, fault_classifier, fault_scaler, label_encoder])

# ─── Per-battery sliding window buffers ───────────────────────────────────────

_buffers: dict[int, deque] = {}


def _get_buffer(battery_id: int) -> deque:
    if battery_id not in _buffers:
        _buffers[battery_id] = deque(maxlen=WINDOW_SIZE)
    return _buffers[battery_id]


# ─── Feature extraction ───────────────────────────────────────────────────────

def _extract_features(window: np.ndarray) -> np.ndarray:
    """
    72 hand-crafted features from a (WINDOW_SIZE, n_features) window.
    Must mirror extract_fault_features() in train_hybrid_pipeline.py exactly.
    """
    feat   = []
    recent = 12

    for col_idx in range(window.shape[1]):
        signal = window[:, col_idx]
        x      = np.arange(len(signal), dtype=np.float32)
        slope  = float(np.polyfit(x, signal, 1)[0])
        half   = len(signal) // 2
        last_q = max(4, len(signal) // 4)

        feat.extend([
            float(np.mean(signal)),
            float(np.std(signal)),
            float(np.min(signal)),
            float(np.max(signal)),
            float(signal[-1] - signal[0]),
            float(np.mean(np.diff(signal))),
            float(np.std(np.diff(signal))),
            float(np.mean(signal[:half])),
            float(np.mean(signal[half:])),
            float(np.mean(signal[-last_q:])),
            slope,
            float(np.mean(np.diff(signal[-recent:]))),
        ])

    v, i, t = window[:, 0], window[:, 1], window[:, 2]
    feat.extend([
        float(np.mean(v * i)),
        float(np.mean(i * t)),
        float(np.mean(t / (v + 1e-6))),
        float(np.max(t) - np.min(t)),
        float(np.max(i) - np.min(i)),
        float(np.max(v) - np.min(v)),
        float(np.mean(np.diff(v[-recent:]))),
        float(np.mean(np.diff(i[-recent:]))),
        float(np.mean(np.diff(t[-recent:]))),
    ])

    if window.shape[1] >= 5:
        r = window[:, 4]
        feat.extend([
            float(np.mean(r)),
            float(np.max(r) - np.min(r)),
            float(np.mean(np.diff(r[-recent:]))),
        ])

    return np.array(feat, dtype=np.float32)


# ─── Rule engine ──────────────────────────────────────────────────────────────

def _classify_with_rules(raw_window: np.ndarray, ml_label: str) -> str:
    v, i, t = raw_window[:, 0], raw_window[:, 1], raw_window[:, 2]
    recent  = 12
    t_slope = float(np.mean(np.diff(t[-recent:])))
    v_slope = float(np.mean(np.diff(v[-recent:])))
    i_slope = float(np.mean(np.diff(i[-recent:])))

    if t[-1] > 38.0 and t_slope > 0.10:   return "Overheating"
    if v[-1] > 4.12 and v_slope > 0.008:  return "Overvoltage"
    if v[-1] < 3.72 and v_slope < -0.008: return "Undervoltage"
    if i[-1] > 2.80 and i_slope > 0.06:   return "Overcurrent"
    return ml_label


# ─── Label normalisation ──────────────────────────────────────────────────────

_LABEL_MAP = {
    "Overheating": "over_temperature",
    "Overvoltage":  "over_voltage",
    "Undervoltage": "under_voltage",
    "Overcurrent":  "over_current",
}


# ─── Public API ───────────────────────────────────────────────────────────────

def predict_fault(
    battery_id:  int,
    voltage:     float,
    current:     float,
    temperature: float,
    soc:         float = 88.0,
    resistance:  float = 0.045,
) -> tuple[str, float, float, dict, list]:
    """
    Append one reading to the battery's sliding window and run inference.

    Returns
    -------
    label         str   — "collecting" | "normal" | fault type (API key) | "uncertain_anomaly"
    confidence    float — [0, 1]; blend of XGBoost probability + IF anomaly strength
    anomaly_score float — [0, 1]; 0 = most normal, 1 = most anomalous (from IF)
    prob_dict     dict  — {fault_api_key: probability, …}  (empty for normal/collecting)
    all_classes   list  — list of fault API keys in prob_dict
    """
    buf = _get_buffer(battery_id)

    row = [voltage, current, temperature]
    if len(FEATURE_COLUMNS) >= 4:
        row.append(soc)
    if len(FEATURE_COLUMNS) >= 5:
        row.append(resistance)

    buf.append(row)

    if len(buf) < WINDOW_SIZE:
        return "collecting", 0.0, 0.0, {}, []

    if not _models_ready:
        return "ml_unavailable", 0.0, 0.0, {}, []

    # ── Feature extraction ────────────────────────────────────────────────────
    raw_seq  = np.array(buf, dtype=np.float32)           # (WINDOW_SIZE, n_feat)
    feat_raw = _extract_features(raw_seq).reshape(1, -1)  # (1, 72)

    # ── Stage 1: Isolation Forest anomaly detection ───────────────────────────
    feat_if  = if_scaler.transform(feat_raw)
    if_pred  = iforest.predict(feat_if)[0]                # +1 normal, -1 anomaly
    if_score = float(iforest.decision_function(feat_if)[0])

    # Normalise: higher decision_function → more normal
    # → convert to anomaly_score where 1 = most anomalous
    score_range   = max(_if_score_max - _if_score_min, 1e-6)
    anomaly_score = float(np.clip((_if_score_max - if_score) / score_range, 0.0, 1.0))

    if if_pred == 1:
        # Normal — confidence is strength of normality
        normality = float(np.clip(1.0 - anomaly_score, 0.0, 1.0))
        return "normal", normality, anomaly_score, {"normal": 1.0}, ["normal"]

    # ── Stage 2: XGBoost fault classification ─────────────────────────────────
    if fault_classifier is None or fault_scaler is None or label_encoder is None:
        return "uncertain_anomaly", 0.0, anomaly_score, {}, []

    feat_xgb   = fault_scaler.transform(feat_raw)
    probs      = fault_classifier.predict_proba(feat_xgb)[0]
    pred_idx   = int(probs.argmax())
    ml_label   = label_encoder.inverse_transform([pred_idx])[0]

    # Rule-engine override (interpretable safety net)
    ml_label   = _classify_with_rules(raw_seq, ml_label)

    # ── Stage 3: Confidence ───────────────────────────────────────────────────
    xgb_max_prob = float(probs.max())
    confidence   = float(np.clip(0.7 * xgb_max_prob + 0.3 * anomaly_score, 0.0, 1.0))

    # Low-confidence → uncertain anomaly
    if confidence < _conf_gate:
        rule_label   = _classify_with_rules(raw_seq, "")
        mapped_rule  = _LABEL_MAP.get(rule_label, "uncertain_anomaly")
        prob_dict    = {_LABEL_MAP.get(c, c): float(p) for c, p in zip(label_encoder.classes_, probs)}
        return mapped_rule, confidence, anomaly_score, prob_dict, list(prob_dict.keys())

    # High-confidence fault
    mapped_label = _LABEL_MAP.get(ml_label, ml_label)
    prob_dict    = {_LABEL_MAP.get(c, c): float(p) for c, p in zip(label_encoder.classes_, probs)}

    return mapped_label, confidence, anomaly_score, prob_dict, list(prob_dict.keys())


def reset_buffer(battery_id: int) -> None:
    """Clear the sliding window for a given battery (useful after reconnect)."""
    if battery_id in _buffers:
        _buffers[battery_id].clear()


def buffer_fill_ratio(battery_id: int) -> float:
    """Return how full the buffer is as a fraction [0, 1]."""
    return len(_get_buffer(battery_id)) / WINDOW_SIZE
