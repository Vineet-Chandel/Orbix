BEGIN;

CREATE SCHEMA IF NOT EXISTS orbix_reports;
REVOKE ALL ON SCHEMA orbix_reports FROM PUBLIC;

DO $$
DECLARE
    api_role text;
BEGIN
    FOR api_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role') LOOP
        EXECUTE format('REVOKE ALL ON SCHEMA orbix_reports FROM %I', api_role);
    END LOOP;
END;
$$;

-- 1. Saved Report Configurations & Custom Templates
CREATE TABLE IF NOT EXISTS orbix_reports.report_templates (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug VARCHAR(64) NOT NULL UNIQUE,
    name VARCHAR(160) NOT NULL,
    description VARCHAR(400) NOT NULL DEFAULT '',
    template_type VARCHAR(24) NOT NULL DEFAULT 'builtin' CHECK (template_type IN ('builtin', 'custom')),
    template_version VARCHAR(24) NOT NULL DEFAULT '1.0.0',
    sections JSONB NOT NULL,
    default_period VARCHAR(24) NOT NULL DEFAULT 'previous_month',
    default_format VARCHAR(12) NOT NULL DEFAULT 'pdf' CHECK (default_format IN ('pdf', 'xlsx', 'csv', 'json')),
    default_filters JSONB NOT NULL DEFAULT '{}'::jsonb,
    is_shared BOOLEAN NOT NULL DEFAULT true,
    created_by_admin_id UUID NULL REFERENCES orbix_admin.admin_accounts(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Recurring Report Schedules (templates inactive by default until explicitly enabled)
CREATE TABLE IF NOT EXISTS orbix_reports.report_schedules (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(160) NOT NULL,
    template_slug VARCHAR(64) NOT NULL,
    frequency VARCHAR(20) NOT NULL CHECK (frequency IN ('daily', 'weekly', 'monthly', 'quarterly', 'annual')),
    cron_label VARCHAR(80) NOT NULL,
    timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata',
    output_format VARCHAR(12) NOT NULL DEFAULT 'pdf' CHECK (output_format IN ('pdf', 'xlsx', 'csv', 'json')),
    filters JSONB NOT NULL DEFAULT '{}'::jsonb,
    recipient_admin_ids UUID[] NOT NULL DEFAULT '{}',
    delivery_mode VARCHAR(24) NOT NULL DEFAULT 'admin_link' CHECK (delivery_mode IN ('admin_link', 'in_console_only')),
    email_delivery_enabled BOOLEAN NOT NULL DEFAULT false,
    status VARCHAR(20) NOT NULL DEFAULT 'paused' CHECK (status IN ('active', 'paused', 'canceled')),
    last_run_at TIMESTAMPTZ NULL,
    next_run_at TIMESTAMPTZ NOT NULL,
    missed_run_policy VARCHAR(24) NOT NULL DEFAULT 'skip_stale' CHECK (missed_run_policy IN ('skip_stale', 'catch_up_latest')),
    locked_by VARCHAR(128) NULL,
    locked_at TIMESTAMPTZ NULL,
    created_by_admin_id UUID NOT NULL REFERENCES orbix_admin.admin_accounts(id) ON DELETE RESTRICT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Reproducible Report Generation Requests
CREATE TABLE IF NOT EXISTS orbix_reports.report_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    report_ref VARCHAR(36) NOT NULL UNIQUE,
    name VARCHAR(180) NOT NULL,
    template_slug VARCHAR(64) NOT NULL,
    template_version VARCHAR(24) NOT NULL DEFAULT '1.0.0',
    metric_dictionary_version VARCHAR(24) NOT NULL DEFAULT '2.0.0',
    sections JSONB NOT NULL,
    period_preset VARCHAR(24) NOT NULL,
    period_from TIMESTAMPTZ NOT NULL,
    period_to TIMESTAMPTZ NOT NULL,
    compare_previous BOOLEAN NOT NULL DEFAULT true,
    timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata',
    filters JSONB NOT NULL DEFAULT '{}'::jsonb,
    output_format VARCHAR(12) NOT NULL CHECK (output_format IN ('pdf', 'xlsx', 'csv', 'json')),
    narrative_notes TEXT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'completed', 'failed', 'canceled', 'expired')),
    progress_stage VARCHAR(32) NOT NULL DEFAULT 'queued',
    progress_percent SMALLINT NOT NULL DEFAULT 0 CHECK (progress_percent BETWEEN 0 AND 100),
    data_watermark_at TIMESTAMPTZ NULL,
    completeness_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
    snapshot_payload JSONB NULL,
    duration_ms INTEGER NULL,
    error_message VARCHAR(300) NULL,
    schedule_id UUID NULL REFERENCES orbix_reports.report_schedules(id) ON DELETE SET NULL,
    schedule_occurrence_at TIMESTAMPTZ NULL,
    requested_by_admin_id UUID NOT NULL REFERENCES orbix_admin.admin_accounts(id) ON DELETE RESTRICT,
    is_demo BOOLEAN NOT NULL DEFAULT false,
    started_at TIMESTAMPTZ NULL,
    completed_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_report_schedule_occurrence
    ON orbix_reports.report_requests (schedule_id, schedule_occurrence_at)
    WHERE schedule_id IS NOT NULL AND schedule_occurrence_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_report_requests_status ON orbix_reports.report_requests (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_report_requests_template ON orbix_reports.report_requests (template_slug, created_at DESC);

-- 4. Private Encrypted/Protected Report Artifacts (never public URLs)
CREATE TABLE IF NOT EXISTS orbix_reports.report_artifacts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    report_request_id UUID NOT NULL REFERENCES orbix_reports.report_requests(id) ON DELETE CASCADE,
    artifact_version INTEGER NOT NULL DEFAULT 1,
    file_name VARCHAR(200) NOT NULL,
    mime_type VARCHAR(120) NOT NULL,
    storage_relative_path VARCHAR(260) NOT NULL UNIQUE,
    sha256_hash CHAR(64) NOT NULL,
    byte_size BIGINT NOT NULL CHECK (byte_size > 0),
    row_count INTEGER NOT NULL DEFAULT 0,
    page_or_sheet_count INTEGER NOT NULL DEFAULT 1,
    download_count INTEGER NOT NULL DEFAULT 0,
    last_downloaded_at TIMESTAMPTZ NULL,
    expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '90 days'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_report_artifacts_request ON orbix_reports.report_artifacts (report_request_id);

ALTER TABLE orbix_reports.report_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE orbix_reports.report_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE orbix_reports.report_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE orbix_reports.report_artifacts ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON ALL TABLES IN SCHEMA orbix_reports FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA orbix_reports FROM PUBLIC;

COMMIT;
