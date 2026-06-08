"""
train_hybrid_pipeline.py — Isolation Forest + XGBoost battery fault detector.

Pipeline:
  1. Generate / load synthetic dataset
  2. Build sliding-window sequences (WINDOW_SIZE steps per battery)
  3. Extract 72-dim statistical feature vector per window (extract_fault_features)
  4. Isolation Forest trained on NORMAL features → anomaly detection
  5. XGBoost trained on FAULT features → fault-type classification
  6. Evaluate on held-out test split → save reports + metadata
"""

import json

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import IsolationForest
from sklearn.metrics import classification_report, confusion_matrix
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import LabelEncoder, StandardScaler
from sklearn.utils.class_weight import compute_sample_weight
from xgboost import XGBClassifier

from ml_models.config import (
    CLASSIFICATION_REPORT_PATH,
    CLASS_NAMES,
    CONFIDENCE_GATE,
    CONFUSION_MATRIX_PATH,
    DATASET_PATH,
    FAULT_CLASSIFIER_PATH,
    FAULT_LABEL_ENCODER_PATH,
    FAULT_SCALER_PATH,
    FEATURE_COLUMNS,
    IF_CONTAMINATION,
    IF_N_ESTIMATORS,
    IF_SCALER_PATH,
    IF_SCORE_RANGE_PATH,
    ISOLATION_FOREST_PATH,
    METADATA_PATH,
    NORMAL_LABEL,
    OUTPUTS_DIR,
    PREDICTION_HORIZON,
    WINDOW_SIZE,
    XGB_COLSAMPLE_BYTREE,
    XGB_EARLY_STOPPING,
    XGB_LEARNING_RATE,
    XGB_MAX_DEPTH,
    XGB_N_ESTIMATORS,
    XGB_REG_LAMBDA,
    XGB_SUBSAMPLE,
)


# ─── 1. Sequence builder ───────────────────────────────────────────────────────

def create_sequences(df: pd.DataFrame, label_col: str):
    """
    Build sliding-window sequences per battery.
    Target label is PREDICTION_HORIZON steps ahead (early warning).
    """
    X, y = [], []
    for battery_id, group in df.groupby("battery_id"):
        group  = group.sort_values("timestamp").reset_index(drop=True)
        values = group[FEATURE_COLUMNS].values.astype(np.float32)
        labels = group[label_col].values
        max_start = len(group) - WINDOW_SIZE - PREDICTION_HORIZON + 1
        if max_start <= 0:
            continue
        for start in range(max_start):
            end    = start + WINDOW_SIZE
            target = end   + PREDICTION_HORIZON - 1
            X.append(values[start:end])
            y.append(labels[target])
    return np.array(X, dtype=np.float32), np.array(y)


# ─── 2. Feature engineering ───────────────────────────────────────────────────

def extract_fault_features(window: np.ndarray) -> np.ndarray:
    """
    72 hand-crafted features from a raw (WINDOW_SIZE, n_features) window.
    Used by BOTH Isolation Forest and XGBoost so both models share the same
    feature space.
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


# ─── 3. Rule-based override ───────────────────────────────────────────────────

def classify_with_rules(raw_window: np.ndarray, ml_label: str) -> str:
    v, i, t = raw_window[:, 0], raw_window[:, 1], raw_window[:, 2]
    recent   = 12
    t_slope  = float(np.mean(np.diff(t[-recent:])))
    v_slope  = float(np.mean(np.diff(v[-recent:])))
    i_slope  = float(np.mean(np.diff(i[-recent:])))

    if t[-1] > 38.0 and t_slope > 0.10:   return "Overheating"
    if v[-1] > 4.12 and v_slope > 0.008:  return "Overvoltage"
    if v[-1] < 3.72 and v_slope < -0.008: return "Undervoltage"
    if i[-1] > 2.80 and i_slope > 0.06:   return "Overcurrent"
    return ml_label


# ─── 4. Main training loop ────────────────────────────────────────────────────

def main():
    print("=" * 60)
    print("Battery Fault Detection — Isolation Forest + XGBoost Training")
    print("=" * 60)

    OUTPUTS_DIR.mkdir(exist_ok=True)

    # ── Load data ──────────────────────────────────────────────────────────────
    print("\n[1/6] Loading dataset …")
    if not DATASET_PATH.exists():
        print("      Dataset not found — generating synthetic data first …")
        from ml_models.training.generate_dataset import main as _gen
        _gen()
    df = pd.read_csv(DATASET_PATH)
    df = df.sort_values(["battery_id", "timestamp"]).reset_index(drop=True)

    df["target_fault"] = (
        df.groupby("battery_id")["fault"]
        .shift(-PREDICTION_HORIZON)
        .fillna(NORMAL_LABEL)
    )

    # ── Build sequences ────────────────────────────────────────────────────────
    print("[2/6] Building sequences …")
    X_raw, y_labels = create_sequences(df, "target_fault")
    print(f"      Total sequences: {len(X_raw):,}")
    unique, counts = np.unique(y_labels, return_counts=True)
    for cls, cnt in zip(unique, counts):
        print(f"        {cls:15s}: {cnt:,}  ({cnt/len(y_labels):.1%})")

    # ── Stratified train / val / test split ────────────────────────────────────
    print("[3/6] Splitting data (70 / 15 / 15) …")
    X_tr_r, X_tmp_r, y_tr, y_tmp = train_test_split(
        X_raw, y_labels, test_size=0.30, random_state=42, stratify=y_labels
    )
    X_val_r, X_te_r, y_val, y_te = train_test_split(
        X_tmp_r, y_tmp, test_size=0.50, random_state=42, stratify=y_tmp
    )

    # ── Extract features from ALL windows ─────────────────────────────────────
    print("[4/6] Extracting features …")
    print("      Training windows …")
    X_tr_feat  = np.array([extract_fault_features(w) for w in X_tr_r],  dtype=np.float32)
    print("      Validation windows …")
    X_val_feat = np.array([extract_fault_features(w) for w in X_val_r], dtype=np.float32)
    print("      Test windows …")
    X_te_feat  = np.array([extract_fault_features(w) for w in X_te_r],  dtype=np.float32)
    print(f"      Feature dimensions: {X_tr_feat.shape[1]}")

    # ── Train Isolation Forest on NORMAL training windows ─────────────────────
    print("[5/6] Training Isolation Forest + XGBoost …")

    normal_tr_mask = y_tr == NORMAL_LABEL
    X_tr_normal    = X_tr_feat[normal_tr_mask]

    if_scaler = StandardScaler()
    if_scaler.fit(X_tr_normal)
    joblib.dump(if_scaler, IF_SCALER_PATH)

    X_tr_if_scaled  = if_scaler.transform(X_tr_feat)
    X_val_if_scaled = if_scaler.transform(X_val_feat)
    X_te_if_scaled  = if_scaler.transform(X_te_feat)

    X_tr_normal_sc = if_scaler.transform(X_tr_normal)

    iforest = IsolationForest(
        n_estimators=IF_N_ESTIMATORS,
        contamination=IF_CONTAMINATION,
        max_samples="auto",
        random_state=42,
        n_jobs=-1,
    )
    iforest.fit(X_tr_normal_sc)
    joblib.dump(iforest, ISOLATION_FOREST_PATH)

    # Compute score range from training data for normalization at inference time
    tr_scores  = iforest.decision_function(X_tr_if_scaled)
    if_score_min = float(tr_scores.min())
    if_score_max = float(tr_scores.max())
    joblib.dump((if_score_min, if_score_max), IF_SCORE_RANGE_PATH)
    print(f"      IF score range: [{if_score_min:.4f}, {if_score_max:.4f}]")

    # Sanity check on training data
    tr_preds   = iforest.predict(X_tr_if_scaled)
    tr_anomaly = (y_tr != NORMAL_LABEL).astype(int)
    tr_pred_a  = (tr_preds == -1).astype(int)
    tp = int(((tr_pred_a == 1) & (tr_anomaly == 1)).sum())
    fn = int(((tr_pred_a == 0) & (tr_anomaly == 1)).sum())
    fp = int(((tr_pred_a == 1) & (tr_anomaly == 0)).sum())
    recall_tr    = tp / max(tp + fn, 1)
    precision_tr = tp / max(tp + fp, 1)
    print(f"      IF train-set anomaly recall={recall_tr:.3f}  precision={precision_tr:.3f}")

    # ── Train XGBoost fault classifier ────────────────────────────────────────
    fault_tr_mask  = y_tr  != NORMAL_LABEL
    fault_val_mask = y_val != NORMAL_LABEL

    X_xgb_tr  = X_tr_feat[fault_tr_mask]
    X_xgb_val = X_val_feat[fault_val_mask]
    y_xgb_tr  = y_tr[fault_tr_mask]
    y_xgb_val = y_val[fault_val_mask]

    label_encoder = LabelEncoder()
    y_xgb_tr_enc  = label_encoder.fit_transform(y_xgb_tr)
    y_xgb_val_enc = label_encoder.transform(y_xgb_val)
    joblib.dump(label_encoder, FAULT_LABEL_ENCODER_PATH)

    fault_scaler  = StandardScaler()
    X_xgb_tr_sc   = fault_scaler.fit_transform(X_xgb_tr)
    X_xgb_val_sc  = fault_scaler.transform(X_xgb_val)
    joblib.dump(fault_scaler, FAULT_SCALER_PATH)

    sample_weights = compute_sample_weight("balanced", y_xgb_tr_enc)

    fault_model = XGBClassifier(
        n_estimators=XGB_N_ESTIMATORS,
        max_depth=XGB_MAX_DEPTH,
        learning_rate=XGB_LEARNING_RATE,
        subsample=XGB_SUBSAMPLE,
        colsample_bytree=XGB_COLSAMPLE_BYTREE,
        reg_lambda=XGB_REG_LAMBDA,
        objective="multi:softprob",
        eval_metric="mlogloss",
        early_stopping_rounds=XGB_EARLY_STOPPING,
        random_state=42,
        device="cpu",
    )
    fault_model.fit(
        X_xgb_tr_sc, y_xgb_tr_enc,
        sample_weight=sample_weights,
        eval_set=[(X_xgb_val_sc, y_xgb_val_enc)],
        verbose=50,
    )
    joblib.dump(fault_model, FAULT_CLASSIFIER_PATH)
    print(f"      XGB best iteration: {fault_model.best_iteration}")

    # ── Evaluate on held-out test set (vectorised) ────────────────────────────
    print("[6/6] Evaluating on test set …")

    # XGBoost fault-class accuracy on true-fault windows only
    fault_te_mask = y_te != NORMAL_LABEL
    X_xgb_te_sc   = fault_scaler.transform(X_te_feat[fault_te_mask])
    y_xgb_te_enc  = label_encoder.transform(y_te[fault_te_mask])
    xgb_acc = (fault_model.predict(X_xgb_te_sc) == y_xgb_te_enc).mean()
    print(f"      XGB fault-class accuracy (fault-only): {xgb_acc:.4f}")

    # ── Batch IF prediction on all test windows ────────────────────────────
    te_if_preds  = iforest.predict(X_te_if_scaled)          # +1 normal / -1 anomaly
    te_if_scores = iforest.decision_function(X_te_if_scaled)
    score_range  = max(if_score_max - if_score_min, 1e-6)
    te_anomaly_scores = np.clip((if_score_max - te_if_scores) / score_range, 0.0, 1.0)

    # IF recall / precision on test set
    te_anomaly_true = (y_te != NORMAL_LABEL).astype(int)
    te_anomaly_pred = (te_if_preds == -1).astype(int)
    tp_te = int(((te_anomaly_pred == 1) & (te_anomaly_true == 1)).sum())
    fn_te = int(((te_anomaly_pred == 0) & (te_anomaly_true == 1)).sum())
    fp_te = int(((te_anomaly_pred == 1) & (te_anomaly_true == 0)).sum())
    recall_te    = tp_te / max(tp_te + fn_te, 1)
    precision_te = tp_te / max(tp_te + fp_te, 1)
    print(f"      IF test-set anomaly recall={recall_te:.3f}  precision={precision_te:.3f}")

    # ── Batch XGBoost on IF-flagged anomaly windows ────────────────────────
    anomaly_mask    = te_if_preds == -1
    final_preds     = np.full(len(y_te), NORMAL_LABEL, dtype=object)
    anomaly_indices = np.where(anomaly_mask)[0]

    if anomaly_indices.size > 0:
        X_anom_xgb_sc = fault_scaler.transform(X_te_feat[anomaly_mask])
        all_probs      = fault_model.predict_proba(X_anom_xgb_sc)   # batch predict

        for j, (idx, probs, raw_window) in enumerate(
            zip(anomaly_indices, all_probs, X_te_r[anomaly_mask])
        ):
            confidence = 0.7 * float(probs.max()) + 0.3 * float(te_anomaly_scores[idx])
            pred_idx   = int(probs.argmax())
            ml_label   = label_encoder.inverse_transform([pred_idx])[0]
            ml_label   = classify_with_rules(raw_window, ml_label)

            if confidence < CONFIDENCE_GATE:
                ml_label = classify_with_rules(raw_window, NORMAL_LABEL)

            final_preds[idx] = ml_label

    report = classification_report(
        y_te, final_preds, labels=CLASS_NAMES, zero_division=0
    )
    cm     = confusion_matrix(y_te, final_preds, labels=CLASS_NAMES)
    cm_df  = pd.DataFrame(cm, index=CLASS_NAMES, columns=CLASS_NAMES)

    with open(CLASSIFICATION_REPORT_PATH, "w", encoding="utf-8") as f:
        f.write(report)
    cm_df.to_csv(CONFUSION_MATRIX_PATH)

    # ── Save metadata ──────────────────────────────────────────────────────────
    metadata = {
        "window_size":        WINDOW_SIZE,
        "prediction_horizon": PREDICTION_HORIZON,
        "feature_columns":    FEATURE_COLUMNS,
        "n_features":         int(X_tr_feat.shape[1]),
        "confidence_gate":    CONFIDENCE_GATE,
        "classes":            CLASS_NAMES,
        "fault_classes":      list(label_encoder.classes_),
        "xgb_best_iteration": int(fault_model.best_iteration),
        "if_score_min":       if_score_min,
        "if_score_max":       if_score_max,
        "anomaly_model":      "IsolationForest",
        "if_n_estimators":    IF_N_ESTIMATORS,
        "if_contamination":   IF_CONTAMINATION,
    }
    with open(METADATA_PATH, "w", encoding="utf-8") as f:
        json.dump(metadata, f, indent=2)

    print("\n" + "=" * 60)
    print("CLASSIFICATION REPORT")
    print("=" * 60)
    print(report)
    print("=" * 60)
    print("CONFUSION MATRIX")
    print("=" * 60)
    print(cm_df.to_string())
    print(f"\nModels saved -> {ISOLATION_FOREST_PATH.parent}")


if __name__ == "__main__":
    main()
