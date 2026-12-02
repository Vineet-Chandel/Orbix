BEGIN;

-- Phase 1: Completely isolated Administrator Identity, Authentication, MFA, Session & Audit Architecture.
-- Zero foreign keys or trust links to public Personal, Club, or Educator account tables.
-- Note: Runs within the same PostgreSQL cluster using a dedicated schema (logical/privilege separation,
-- not separate physical database hardware).

CREATE SCHEMA IF NOT EXISTS orbix_admin;

REVOKE ALL ON SCHEMA orbix_admin FROM PUBLIC;

DO $$
BEGIN
    REVOKE ALL ON SCHEMA orbix_admin FROM anon, authenticated;
EXCEPTION WHEN undefined_object THEN
    NULL;
END;
$$;

CREATE TABLE IF NOT EXISTS orbix_admin.admin_accounts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email VARCHAR(255) NOT NULL,
    normalized_email VARCHAR(255) NOT NULL,
    username VARCHAR(64) NOT NULL,
    normalized_username VARCHAR(64) NOT NULL,
    first_name VARCHAR(100) NOT NULL,
    last_name VARCHAR(100) NOT NULL,
    password_hash TEXT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT true,
    must_change_password BOOLEAN NOT NULL DEFAULT true,
    password_changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    credentials_invalidated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_login_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    disabled_at TIMESTAMPTZ NULL,
    CONSTRAINT uq_admin_accounts_normalized_email UNIQUE (normalized_email),
    CONSTRAINT uq_admin_accounts_normalized_username UNIQUE (normalized_username),
    CONSTRAINT chk_admin_accounts_email_nonempty CHECK (length(trim(email)) > 2 AND normalized_email = lower(trim(email))),
    CONSTRAINT chk_admin_accounts_username_nonempty CHECK (length(trim(username)) >= 3 AND normalized_username = lower(trim(username))),
    CONSTRAINT chk_admin_accounts_names_nonempty CHECK (length(trim(first_name)) >= 1 AND length(trim(last_name)) >= 1),
    CONSTRAINT chk_admin_accounts_password_hash_nonempty CHECK (length(password_hash) >= 20),
    CONSTRAINT chk_admin_accounts_active_state CHECK (
        (is_active = true AND disabled_at IS NULL) OR (is_active = false AND disabled_at IS NOT NULL)
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_admin_accounts_ci_email
    ON orbix_admin.admin_accounts (lower(trim(email)));

CREATE UNIQUE INDEX IF NOT EXISTS idx_admin_accounts_ci_username
    ON orbix_admin.admin_accounts (lower(trim(username)));

CREATE TABLE IF NOT EXISTS orbix_admin.admin_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    admin_id UUID NOT NULL REFERENCES orbix_admin.admin_accounts(id) ON DELETE CASCADE,
    token_hash CHAR(64) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_activity_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ NULL,
    revocation_reason VARCHAR(64) NULL,
    client_ip VARCHAR(64) NULL,
    user_agent VARCHAR(512) NULL,
    CONSTRAINT uq_admin_sessions_token_hash UNIQUE (token_hash)
);

CREATE INDEX IF NOT EXISTS idx_admin_sessions_admin_active
    ON orbix_admin.admin_sessions (admin_id, revoked_at, expires_at);

CREATE INDEX IF NOT EXISTS idx_admin_sessions_expires_at
    ON orbix_admin.admin_sessions (expires_at);

CREATE INDEX IF NOT EXISTS idx_admin_sessions_last_activity
    ON orbix_admin.admin_sessions (last_activity_at)
    WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS orbix_admin.admin_mfa (
    admin_id UUID PRIMARY KEY REFERENCES orbix_admin.admin_accounts(id) ON DELETE CASCADE,
    encrypted_secret TEXT NULL,
    pending_encrypted_secret TEXT NULL,
    pending_expires_at TIMESTAMPTZ NULL,
    is_enrolled BOOLEAN NOT NULL DEFAULT false,
    enrolled_at TIMESTAMPTZ NULL,
    last_accepted_step BIGINT NULL,
    key_version INTEGER NOT NULL DEFAULT 1,
    pending_key_version INTEGER NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_admin_mfa_enrolled_secret CHECK (
        is_enrolled = false OR (encrypted_secret IS NOT NULL AND enrolled_at IS NOT NULL)
    )
);

CREATE TABLE IF NOT EXISTS orbix_admin.admin_mfa_recovery_codes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    admin_id UUID NOT NULL REFERENCES orbix_admin.admin_accounts(id) ON DELETE CASCADE,
    code_hash TEXT NOT NULL,
    batch_id UUID NOT NULL,
    used_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_mfa_recovery_active
    ON orbix_admin.admin_mfa_recovery_codes (admin_id, batch_id)
    WHERE used_at IS NULL;

CREATE TABLE IF NOT EXISTS orbix_admin.admin_auth_challenges (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    admin_id UUID NOT NULL REFERENCES orbix_admin.admin_accounts(id) ON DELETE CASCADE,
    challenge_token_hash CHAR(64) NOT NULL,
    purpose VARCHAR(40) NOT NULL,
    client_ip VARCHAR(64) NULL,
    user_agent VARCHAR(512) NULL,
    failed_attempts INTEGER NOT NULL DEFAULT 0,
    expires_at TIMESTAMPTZ NOT NULL,
    consumed_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_admin_auth_challenges_token_hash UNIQUE (challenge_token_hash),
    CONSTRAINT chk_admin_auth_challenges_purpose CHECK (
        purpose IN (
            'password_change_required',
            'mfa_enroll_required',
            'mfa_verify_required',
            'mfa_reenroll_required',
            'recovery_ack_required'
        )
    )
);

CREATE INDEX IF NOT EXISTS idx_admin_auth_challenges_active
    ON orbix_admin.admin_auth_challenges (admin_id, purpose, expires_at)
    WHERE consumed_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_admin_auth_challenges_expires_at
    ON orbix_admin.admin_auth_challenges (expires_at);

CREATE TABLE IF NOT EXISTS orbix_admin.admin_audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    admin_id UUID NULL REFERENCES orbix_admin.admin_accounts(id) ON DELETE RESTRICT,
    event_type VARCHAR(80) NOT NULL,
    outcome VARCHAR(24) NOT NULL,
    request_id VARCHAR(128) NULL,
    client_ip VARCHAR(64) NULL,
    user_agent VARCHAR(512) NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_admin_audit_logs_outcome CHECK (outcome IN ('success', 'failure', 'blocked'))
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_admin_time
    ON orbix_admin.admin_audit_logs (admin_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_event_time
    ON orbix_admin.admin_audit_logs (event_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created_at
    ON orbix_admin.admin_audit_logs (created_at DESC);

CREATE OR REPLACE FUNCTION orbix_admin.prevent_audit_log_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'orbix_admin.admin_audit_logs is append-only; % is prohibited', TG_OP;
END;
$$;

DROP TRIGGER IF EXISTS trg_admin_audit_logs_append_only ON orbix_admin.admin_audit_logs;
CREATE TRIGGER trg_admin_audit_logs_append_only
    BEFORE UPDATE OR DELETE ON orbix_admin.admin_audit_logs
    FOR EACH ROW
    EXECUTE FUNCTION orbix_admin.prevent_audit_log_mutation();

REVOKE ALL ON ALL TABLES IN SCHEMA orbix_admin FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA orbix_admin FROM PUBLIC;

COMMIT;
