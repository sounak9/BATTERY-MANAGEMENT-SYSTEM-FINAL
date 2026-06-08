"""
models.py — SQLAlchemy ORM models for the Battery Management System.

Changes from v1:
  ┌─────────────────────────────────────────────────────────────────────────┐
  │ MqttData                                                                │
  │  • soc        column added  (was hidden in payload_json — unusable)     │
  │  • resistance column added  (key fault indicator, now a first-class col)│
  │  • ml_label, confidence_pct columns added (store inference result)      │
  │  • anomaly_score column added (for drift monitoring over time)          │
  │  • Composite index on (battery_id, ts) for fast sliding-window queries  │
  │                                                                         │
  │ BattHealth                                                              │
  │  • resistance column added (matches MqttData + feature columns)         │
  │  • timestamp  column added (was missing — health log had no time ref)   │
  │                                                                         │
  │ BattFaultLog                                                            │
  │  • confidence_pct column added (store confidence as 0–100 %)            │
  │  • anomaly_score column added                                           │
  │  • note/resolve text removed; chatbot now explains active faults        │
  │                                                                         │
  │ General                                                                 │
  │  • __repr__ on every model for clean debug output                       │
  │  • __init__ kept as super(**kwargs) — no change to existing call sites  │
  └─────────────────────────────────────────────────────────────────────────┘
"""

from datetime import datetime

from extensions import db


# ─── Company ──────────────────────────────────────────────────────────────────

class CompanyProfile(db.Model):
    __tablename__ = "tbl_company_profile"

    company_id        = db.Column(db.Integer, primary_key=True)
    company_name      = db.Column(db.String(100), nullable=False)
    gstin             = db.Column(db.String(20))
    address           = db.Column(db.Text)
    geo_tag           = db.Column(db.String(100))
    emergency_contact = db.Column(db.String(20))
    email             = db.Column(db.String(100))
    created_at        = db.Column(db.DateTime, default=datetime.utcnow)
    is_active         = db.Column(db.Boolean,  default=True)

    users    = db.relationship("TblUser",     back_populates="company",  cascade="all, delete-orphan")
    products = db.relationship("Product",     back_populates="company",  cascade="all, delete-orphan")

    def __init__(self, **kwargs):
        super().__init__(**kwargs)

    def __repr__(self):
        return f"<CompanyProfile id={self.company_id} name={self.company_name!r}>"


# ─── User ─────────────────────────────────────────────────────────────────────

class TblUser(db.Model):
    __tablename__ = "tbl_user"

    u_id         = db.Column(db.Integer,     primary_key=True)
    username     = db.Column(db.String(50),  nullable=False, unique=True)
    password     = db.Column(db.String(255), nullable=False)
    email        = db.Column(db.String(100), unique=True, nullable=False)
    phone        = db.Column(db.String(15))
    security_qn  = db.Column(db.Text)
    security_ans = db.Column(db.String(255))
    role         = db.Column(db.String(50))
    created_at   = db.Column(db.DateTime, default=datetime.utcnow)
    last_login   = db.Column(db.DateTime)
    company_id   = db.Column(db.Integer,  db.ForeignKey("tbl_company_profile.company_id"))

    company = db.relationship("CompanyProfile", back_populates="users")

    def __init__(self, **kwargs):
        super().__init__(**kwargs)

    def __repr__(self):
        return f"<TblUser id={self.u_id} username={self.username!r} role={self.role!r}>"


# ─── Product ──────────────────────────────────────────────────────────────────

class Product(db.Model):
    __tablename__ = "product"

    product_sl_no      = db.Column(db.Integer,     primary_key=True)
    company_id         = db.Column(db.Integer,     db.ForeignKey("tbl_company_profile.company_id"))
    total_capacity     = db.Column(db.Numeric)
    total_voltage      = db.Column(db.Numeric)
    no_of_batt         = db.Column(db.Integer)
    batt_type          = db.Column(db.String(50))
    subscription_type  = db.Column(db.String(50))
    firmware_version   = db.Column(db.String(50))

    company           = db.relationship("CompanyProfile",  back_populates="products")
    batt_descriptions = db.relationship("BattDescription", back_populates="product", cascade="all, delete-orphan")

    def __init__(self, **kwargs):
        super().__init__(**kwargs)

    def __repr__(self):
        return f"<Product sl_no={self.product_sl_no} type={self.batt_type!r}>"


# ─── Battery description ──────────────────────────────────────────────────────

class BattDescription(db.Model):
    __tablename__ = "batt_description"

    batt_uid         = db.Column(db.Integer,  primary_key=True)
    product_sl_no    = db.Column(db.Integer,  db.ForeignKey("product.product_sl_no"))
    batt_voltage     = db.Column(db.Numeric)
    batt_capacity    = db.Column(db.Numeric)
    batt_temp        = db.Column(db.Numeric)
    batt_mfg_date    = db.Column(db.Date)
    batt_install_date= db.Column(db.Date)
    is_warranty      = db.Column(db.Boolean, default=False)
    status           = db.Column(db.String(50))

    product     = db.relationship("Product",      back_populates="batt_descriptions")
    health_logs = db.relationship("BattHealth",   back_populates="battery", cascade="all, delete-orphan")
    fault_logs  = db.relationship("BattFaultLog", back_populates="battery", cascade="all, delete-orphan")

    def __init__(self, **kwargs):
        super().__init__(**kwargs)

    def __repr__(self):
        return f"<BattDescription uid={self.batt_uid} status={self.status!r}>"


# ─── Battery health snapshot ──────────────────────────────────────────────────

class BattHealth(db.Model):
    __tablename__ = "batt_health"

    measurement_id       = db.Column(db.Integer, primary_key=True)
    batt_uid             = db.Column(db.Integer, db.ForeignKey("batt_description.batt_uid"))

    # Timestamp — FIX: was missing in v1, health log had no time reference
    timestamp            = db.Column(db.DateTime, default=datetime.utcnow, nullable=False)

    # Electrical measurements
    batt_volt            = db.Column(db.Numeric(6, 3))
    batt_current         = db.Column(db.Numeric(8, 3))
    batt_temp            = db.Column(db.Numeric(6, 3))
    soc                  = db.Column(db.Numeric(5, 2))

    # NEW: resistance — matches MqttData and FEATURE_COLUMNS
    resistance           = db.Column(db.Numeric(8, 6))

    position             = db.Column(db.String(50))
    batt_remaining_time  = db.Column(db.Interval)
    batt_severity        = db.Column(db.String(50))

    battery = db.relationship("BattDescription", back_populates="health_logs")

    def __init__(self, **kwargs):
        super().__init__(**kwargs)

    def __repr__(self):
        return (
            f"<BattHealth id={self.measurement_id} "
            f"uid={self.batt_uid} ts={self.timestamp}>"
        )


# ─── Battery fault log ────────────────────────────────────────────────────────

class BattFaultLog(db.Model):
    __tablename__ = "batt_fault_log"

    fault_id      = db.Column(db.Integer,  primary_key=True)
    batt_uid      = db.Column(db.Integer,  db.ForeignKey("batt_description.batt_uid"))

    fault_type    = db.Column(db.String(100))
    detected_at   = db.Column(db.DateTime, default=datetime.utcnow)
    severity      = db.Column(db.String(50))
    predicted_by  = db.Column(db.String(50))   # "lstm+xgboost" | "rule_engine" | "manual"

    # ML output stored at fault-log time for audit / drift analysis
    confidence_pct = db.Column("confidence_pct", db.Numeric(5, 2))   # fault confidence 0–100 %
    anomaly_score  = db.Column(db.Numeric(6, 4))                     # IF anomaly score [0–1]

    battery = db.relationship("BattDescription", back_populates="fault_logs")

    def __init__(self, **kwargs):
        super().__init__(**kwargs)

    def __repr__(self):
        return (
            f"<BattFaultLog id={self.fault_id} "
            f"uid={self.batt_uid} type={self.fault_type!r} "
            f"confidence_pct={self.confidence_pct}>"
        )


# ─── MQTT / real-time data ────────────────────────────────────────────────────

class MqttData(db.Model):
    __tablename__ = "mqtt_data"

    # Composite index on (battery_id, ts DESC) — used by the sliding-window
    # query in fault_engine / ml_predictor.  Without this, every inference
    # call does a full table scan on a potentially millions-row table.
    __table_args__ = (
        db.Index("ix_mqtt_battery_ts", "battery_id", "ts"),
    )

    id         = db.Column(db.Integer, primary_key=True)
    ts         = db.Column(db.DateTime(timezone=True), nullable=False)
    device_id  = db.Column(db.Text)
    battery_id = db.Column(db.Integer)

    # Core measurements
    voltage     = db.Column(db.Numeric(6, 3))
    current     = db.Column(db.Numeric(8, 3))
    temperature = db.Column(db.Numeric(6, 3))

    # NEW: soc + resistance as first-class columns
    # Previously buried in payload_json — impossible to query or index.
    # Precision matches generate_dataset.py emit() rounding.
    soc         = db.Column(db.Numeric(6, 3))    # State of charge (%)
    resistance  = db.Column(db.Numeric(10, 6))   # Internal resistance (Ω)

    # ML inference results stored per-row for drift monitoring
    ml_label       = db.Column(db.String(50),   nullable=True)    # predicted fault label
    confidence_pct = db.Column("confidence_pct", db.Numeric(5, 2), nullable=True)  # confidence 0–100 %
    anomaly_score  = db.Column(db.Numeric(6, 4), nullable=True)   # IF anomaly score [0–1]

    # Keep payload_json for any extra metadata (source, step, firmware, etc.)
    payload_json = db.Column(db.JSON)

    def __init__(self, **kwargs):
        super().__init__(**kwargs)

    def __repr__(self):
        return (
            f"<MqttData id={self.id} "
            f"battery={self.battery_id} ts={self.ts} "
            f"V={self.voltage} I={self.current} T={self.temperature} "
            f"soc={self.soc} R={self.resistance} "
            f"label={self.ml_label!r}>"
        )

    def to_dict(self) -> dict:
        """Serialise to dict for SocketIO emit or REST API response."""
        return {
            "id":            self.id,
            "ts":            self.ts.isoformat() if self.ts else None,
            "device_id":     self.device_id,
            "battery_id":    self.battery_id,
            "voltage":       float(self.voltage)     if self.voltage     is not None else None,
            "current":       float(self.current)     if self.current     is not None else None,
            "temperature":   float(self.temperature) if self.temperature is not None else None,
            "soc":           float(self.soc)         if self.soc         is not None else None,
            "resistance":    float(self.resistance)  if self.resistance  is not None else None,
            "ml_label":      self.ml_label,
            "confidence_pct": float(self.confidence_pct) if self.confidence_pct is not None else None,
            "anomaly_score": float(self.anomaly_score)  if self.anomaly_score  is not None else None,
        }
