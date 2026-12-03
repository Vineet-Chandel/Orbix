BEGIN;

-- Phase 2: Dedicated Orbix Platform Observability & Analytics Schema
-- Logical separation from public transactional tables and orbix_admin auth store.

CREATE SCHEMA IF NOT EXISTS orbix_analytics;

REVOKE ALL ON SCHEMA orbix_analytics FROM PUBLIC;

DO $$
DECLARE
    api_role text;
BEGIN
    FOR api_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role') LOOP
        EXECUTE format('REVOKE ALL ON SCHEMA orbix_analytics FROM %I', api_role);
    END LOOP;
END;
$$;

CREATE TABLE IF NOT EXISTS orbix_analytics.analytics_events (
    sequence_id BIGSERIAL PRIMARY KEY,
    event_id UUID NOT NULL DEFAULT gen_random_uuid(),
    idempotency_key VARCHAR(128) NULL,
    event_name VARCHAR(96) NOT NULL,
    category VARCHAR(32) NOT NULL,
    severity VARCHAR(16) NOT NULL DEFAULT 'info'
        CHECK (severity IN ('info', 'warning', 'error', 'critical')),
    title VARCHAR(200) NOT NULL,
    subtitle VARCHAR(300) NOT NULL DEFAULT '',
    actor_type VARCHAR(24) NOT NULL DEFAULT 'system'
        CHECK (actor_type IN ('personal', 'club', 'educator', 'admin', 'anonymous', 'system')),
    actor_ref VARCHAR(64) NULL,
    entity_type VARCHAR(48) NULL,
    entity_ref VARCHAR(64) NULL,
    route VARCHAR(180) NULL,
    status_code INTEGER NULL,
    duration_ms INTEGER NULL,
    correlation_id VARCHAR(64) NULL,
    source VARCHAR(24) NOT NULL DEFAULT 'server'
        CHECK (source IN ('server', 'worker', 'client_rum', 'health_probe')),
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_analytics_events_event_id UNIQUE (event_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_analytics_events_idempotency
    ON orbix_analytics.analytics_events (idempotency_key)
    WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_analytics_events_occurred
    ON orbix_analytics.analytics_events (occurred_at DESC, sequence_id DESC);

CREATE INDEX IF NOT EXISTS idx_analytics_events_category_seq
    ON orbix_analytics.analytics_events (category, sequence_id DESC);

CREATE INDEX IF NOT EXISTS idx_analytics_events_name_occurred
    ON orbix_analytics.analytics_events (event_name, occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_analytics_events_severity_seq
    ON orbix_analytics.analytics_events (severity, sequence_id DESC)
    WHERE severity IN ('warning', 'error', 'critical');

CREATE TABLE IF NOT EXISTS orbix_analytics.event_outbox (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id UUID NOT NULL,
    event_name VARCHAR(96) NOT NULL,
    payload JSONB NOT NULL,
    status VARCHAR(24) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'processing', 'processed', 'dead_letter')),
    attempts SMALLINT NOT NULL DEFAULT 0,
    next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    processed_at TIMESTAMPTZ NULL,
    last_error TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_analytics_event_outbox_pending
    ON orbix_analytics.event_outbox (status, next_attempt_at, created_at)
    WHERE status IN ('pending', 'processing');

CREATE TABLE IF NOT EXISTS orbix_analytics.rollup_hourly (
    bucket_start TIMESTAMPTZ NOT NULL,
    metric_key VARCHAR(96) NOT NULL,
    dimension_key VARCHAR(48) NOT NULL DEFAULT '_all',
    dimension_value VARCHAR(96) NOT NULL DEFAULT '_all',
    metric_value NUMERIC(18, 4) NOT NULL DEFAULT 0,
    sample_count BIGINT NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (bucket_start, metric_key, dimension_key, dimension_value)
);

CREATE INDEX IF NOT EXISTS idx_rollup_hourly_metric
    ON orbix_analytics.rollup_hourly (metric_key, bucket_start DESC);

CREATE TABLE IF NOT EXISTS orbix_analytics.rollup_daily (
    bucket_date DATE NOT NULL,
    metric_key VARCHAR(96) NOT NULL,
    dimension_key VARCHAR(48) NOT NULL DEFAULT '_all',
    dimension_value VARCHAR(96) NOT NULL DEFAULT '_all',
    metric_value NUMERIC(18, 4) NOT NULL DEFAULT 0,
    sample_count BIGINT NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (bucket_date, metric_key, dimension_key, dimension_value)
);

CREATE INDEX IF NOT EXISTS idx_rollup_daily_metric
    ON orbix_analytics.rollup_daily (metric_key, bucket_date DESC);

CREATE TABLE IF NOT EXISTS orbix_analytics.api_latency_histograms (
    bucket_minute TIMESTAMPTZ NOT NULL,
    method VARCHAR(12) NOT NULL,
    namespace VARCHAR(48) NOT NULL,
    route_template VARCHAR(160) NOT NULL,
    request_count INTEGER NOT NULL DEFAULT 0,
    error_4xx_count INTEGER NOT NULL DEFAULT 0,
    error_5xx_count INTEGER NOT NULL DEFAULT 0,
    duration_sum_ms NUMERIC(14, 2) NOT NULL DEFAULT 0,
    duration_max_ms NUMERIC(12, 2) NOT NULL DEFAULT 0,
    p50_ms NUMERIC(12, 2) NOT NULL DEFAULT 0,
    p95_ms NUMERIC(12, 2) NOT NULL DEFAULT 0,
    p99_ms NUMERIC(12, 2) NOT NULL DEFAULT 0,
    db_duration_sum_ms NUMERIC(14, 2) NOT NULL DEFAULT 0,
    db_query_sum INTEGER NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (bucket_minute, method, namespace, route_template)
);

CREATE INDEX IF NOT EXISTS idx_api_latency_histograms_bucket
    ON orbix_analytics.api_latency_histograms (bucket_minute DESC);

CREATE INDEX IF NOT EXISTS idx_api_latency_histograms_namespace
    ON orbix_analytics.api_latency_histograms (namespace, bucket_minute DESC);

CREATE TABLE IF NOT EXISTS orbix_analytics.rum_vitals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    route_pattern VARCHAR(160) NOT NULL,
    device_type VARCHAR(20) NOT NULL DEFAULT 'unknown',
    browser_family VARCHAR(32) NOT NULL DEFAULT 'unknown',
    os_family VARCHAR(32) NOT NULL DEFAULT 'unknown',
    lcp_ms NUMERIC(10, 2) NULL,
    inp_ms NUMERIC(10, 2) NULL,
    cls NUMERIC(8, 4) NULL,
    ttfb_ms NUMERIC(10, 2) NULL,
    foreground_ms INTEGER NULL,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rum_vitals_occurred
    ON orbix_analytics.rum_vitals (occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_rum_vitals_route
    ON orbix_analytics.rum_vitals (route_pattern, occurred_at DESC);

CREATE TABLE IF NOT EXISTS orbix_analytics.dependency_health_snapshots (
    id BIGSERIAL PRIMARY KEY,
    dependency_id VARCHAR(48) NOT NULL,
    state VARCHAR(24) NOT NULL
        CHECK (state IN ('operational', 'degraded', 'unavailable', 'unknown', 'not_configured')),
    configured BOOLEAN NOT NULL DEFAULT false,
    latency_ms INTEGER NULL,
    summary VARCHAR(240) NOT NULL,
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_dependency_health_snapshots_lookup
    ON orbix_analytics.dependency_health_snapshots (dependency_id, checked_at DESC);

CREATE TABLE IF NOT EXISTS orbix_analytics.analytics_watermarks (
    pipeline_name VARCHAR(64) PRIMARY KEY,
    last_sequence_id BIGINT NOT NULL DEFAULT 0,
    last_bucket_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    lag_seconds INTEGER NOT NULL DEFAULT 0,
    status VARCHAR(24) NOT NULL DEFAULT 'idle',
    last_error TEXT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO orbix_analytics.analytics_watermarks (pipeline_name, status)
VALUES
    ('api_histogram_flush', 'idle'),
    ('hourly_event_rollup', 'idle'),
    ('daily_event_rollup', 'idle'),
    ('dependency_health_probe', 'idle'),
    ('retention_pruner', 'idle')
ON CONFLICT (pipeline_name) DO NOTHING;

CREATE TABLE IF NOT EXISTS orbix_analytics.ingestion_quality_log (
    bucket_hour TIMESTAMPTZ NOT NULL,
    source VARCHAR(32) NOT NULL,
    accepted_count INTEGER NOT NULL DEFAULT 0,
    rejected_count INTEGER NOT NULL DEFAULT 0,
    dropped_pii_fields INTEGER NOT NULL DEFAULT 0,
    last_rejection_reason VARCHAR(160) NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (bucket_hour, source)
);

ALTER TABLE orbix_analytics.analytics_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE orbix_analytics.event_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE orbix_analytics.rollup_hourly ENABLE ROW LEVEL SECURITY;
ALTER TABLE orbix_analytics.rollup_daily ENABLE ROW LEVEL SECURITY;
ALTER TABLE orbix_analytics.api_latency_histograms ENABLE ROW LEVEL SECURITY;
ALTER TABLE orbix_analytics.rum_vitals ENABLE ROW LEVEL SECURITY;
ALTER TABLE orbix_analytics.dependency_health_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE orbix_analytics.analytics_watermarks ENABLE ROW LEVEL SECURITY;
ALTER TABLE orbix_analytics.ingestion_quality_log ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON ALL TABLES IN SCHEMA orbix_analytics FROM PUBLIC;

COMMIT;
