-- SERVER_V2 fault-log cleanup.
-- Apply this to the PostgreSQL database used by DATABASE_URL.

ALTER TABLE batt_fault_log
    ADD COLUMN IF NOT EXISTS confidence NUMERIC(5, 4),
    ADD COLUMN IF NOT EXISTS anomaly_score NUMERIC(6, 4);

ALTER TABLE batt_fault_log
    DROP COLUMN IF EXISTS note,
    DROP COLUMN IF EXISTS resolve_text,
    DROP COLUMN IF EXISTS resolved_at;
