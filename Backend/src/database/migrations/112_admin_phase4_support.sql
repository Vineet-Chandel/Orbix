BEGIN;

CREATE SCHEMA IF NOT EXISTS orbix_support;
REVOKE ALL ON SCHEMA orbix_support FROM PUBLIC;

DO $$
DECLARE
    api_role text;
BEGIN
    FOR api_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role') LOOP
        EXECUTE format('REVOKE ALL ON SCHEMA orbix_support FROM %I', api_role);
    END LOOP;
END;
$$;

-- 1. SLA Policy Definitions (snapshot at ticket creation so edits never rewrite history)
CREATE TABLE IF NOT EXISTS orbix_support.sla_policies (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    policy_version VARCHAR(32) NOT NULL,
    priority VARCHAR(20) NOT NULL CHECK (priority IN ('low', 'normal', 'high', 'critical', 'urgent')),
    category VARCHAR(50) NOT NULL DEFAULT '*',
    first_response_minutes INTEGER NOT NULL CHECK (first_response_minutes > 0),
    resolution_minutes INTEGER NOT NULL CHECK (resolution_minutes >= first_response_minutes),
    clock_mode VARCHAR(20) NOT NULL DEFAULT 'business_hours' CHECK (clock_mode IN ('elapsed', 'business_hours')),
    timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata',
    is_active BOOLEAN NOT NULL DEFAULT true,
    updated_by_admin_id UUID NULL REFERENCES orbix_admin.admin_accounts(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (policy_version, priority, category)
);

INSERT INTO orbix_support.sla_policies (policy_version, priority, category, first_response_minutes, resolution_minutes, clock_mode, timezone)
VALUES
    ('sla-v1', 'critical', '*', 60, 240, 'business_hours', 'Asia/Kolkata'),
    ('sla-v1', 'urgent', '*', 60, 240, 'business_hours', 'Asia/Kolkata'),
    ('sla-v1', 'high', '*', 240, 1440, 'business_hours', 'Asia/Kolkata'),
    ('sla-v1', 'normal', '*', 480, 2880, 'business_hours', 'Asia/Kolkata'),
    ('sla-v1', 'low', '*', 1440, 5760, 'business_hours', 'Asia/Kolkata')
ON CONFLICT (policy_version, priority, category) DO NOTHING;

-- 2. Incident Groups (correlating customer complaints with infrastructure/deployments)
CREATE TABLE IF NOT EXISTS orbix_support.incidents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    incident_ref VARCHAR(36) NOT NULL UNIQUE,
    title VARCHAR(200) NOT NULL,
    summary TEXT NOT NULL DEFAULT '',
    affected_service VARCHAR(80) NOT NULL,
    deployment_ref VARCHAR(80) NULL,
    severity VARCHAR(20) NOT NULL DEFAULT 'high' CHECK (severity IN ('low', 'medium', 'high', 'critical')),
    status VARCHAR(24) NOT NULL DEFAULT 'investigating' CHECK (status IN ('investigating', 'identified', 'monitoring', 'resolved')),
    correlation_signals JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_by_admin_id UUID NULL REFERENCES orbix_admin.admin_accounts(id) ON DELETE SET NULL,
    is_demo BOOLEAN NOT NULL DEFAULT false,
    first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    resolved_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Extend public.help_tickets safely without breaking existing Personal/Club/Educator rows
ALTER TABLE public.help_tickets DROP CONSTRAINT IF EXISTS help_tickets_category_check;
ALTER TABLE public.help_tickets ADD CONSTRAINT help_tickets_category_check CHECK (category IN (
    'account_auth',
    'personal_profile',
    'student_verification',
    'connected_profiles',
    'orbix_score',
    'leaderboards',
    'clubs',
    'events',
    'certificates',
    'creator_workspace',
    'marketplace',
    'payments_refunds',
    'bug_report',
    'feature_request',
    'security_privacy',
    'sync_issue',
    'college_verification',
    'general_inquiry'
));

ALTER TABLE public.help_tickets DROP CONSTRAINT IF EXISTS help_tickets_priority_check;
ALTER TABLE public.help_tickets ADD CONSTRAINT help_tickets_priority_check CHECK (priority IN (
    'low', 'normal', 'high', 'critical', 'urgent'
));

ALTER TABLE public.help_tickets DROP CONSTRAINT IF EXISTS help_tickets_status_check;
ALTER TABLE public.help_tickets ADD CONSTRAINT help_tickets_status_check CHECK (status IN (
    'open', 'acknowledged', 'in_progress', 'investigating',
    'waiting_on_user', 'waiting_internal', 'escalated',
    'resolved', 'closed', 'reopened'
));

ALTER TABLE public.help_tickets
    ADD COLUMN IF NOT EXISTS assigned_admin_id UUID NULL REFERENCES orbix_admin.admin_accounts(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS claimed_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS closed_by_admin_id UUID NULL REFERENCES orbix_admin.admin_accounts(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS first_human_response_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS first_resolved_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS reopened_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS reopen_count INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS escalated_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS sla_policy_snapshot JSONB NULL,
    ADD COLUMN IF NOT EXISTS first_response_due_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS resolution_due_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS sla_paused_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS sla_paused_seconds INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS related_entity_type VARCHAR(48) NULL,
    ADD COLUMN IF NOT EXISTS related_entity_id VARCHAR(120) NULL,
    ADD COLUMN IF NOT EXISTS incident_id UUID NULL REFERENCES orbix_support.incidents(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS user_urgency VARCHAR(20) NULL,
    ADD COLUMN IF NOT EXISTS csat_score SMALLINT NULL CHECK (csat_score IS NULL OR csat_score BETWEEN 1 AND 5),
    ADD COLUMN IF NOT EXISTS csat_comment VARCHAR(600) NULL,
    ADD COLUMN IF NOT EXISTS csat_submitted_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS is_demo BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_help_tickets_admin_assigned ON public.help_tickets (assigned_admin_id, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_help_tickets_incident ON public.help_tickets (incident_id) WHERE incident_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_help_tickets_sla_due ON public.help_tickets (resolution_due_at) WHERE status NOT IN ('resolved', 'closed');

-- Add idempotency & admin author metadata to public messages (strictly public-facing conversation only!)
ALTER TABLE public.help_ticket_messages
    ADD COLUMN IF NOT EXISTS sender_admin_id UUID NULL REFERENCES orbix_admin.admin_accounts(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(128) NULL,
    ADD COLUMN IF NOT EXISTS delivery_status VARCHAR(24) NOT NULL DEFAULT 'persisted';

CREATE UNIQUE INDEX IF NOT EXISTS idx_help_ticket_msgs_idempotency
    ON public.help_ticket_messages (ticket_id, idempotency_key)
    WHERE idempotency_key IS NOT NULL;

-- 4. Strictly Isolated Internal Admin Notes (NEVER exposed to public /api/help/*)
CREATE TABLE IF NOT EXISTS orbix_support.ticket_internal_notes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_id UUID NOT NULL REFERENCES public.help_tickets(id) ON DELETE CASCADE,
    admin_id UUID NOT NULL REFERENCES orbix_admin.admin_accounts(id) ON DELETE RESTRICT,
    note TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_support_internal_notes_ticket ON orbix_support.ticket_internal_notes (ticket_id, created_at ASC);

-- 5. Append-Only Ticket Lifecycle Transition History
CREATE TABLE IF NOT EXISTS orbix_support.ticket_transitions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_id UUID NOT NULL REFERENCES public.help_tickets(id) ON DELETE CASCADE,
    actor_type VARCHAR(16) NOT NULL CHECK (actor_type IN ('user', 'admin', 'system')),
    actor_id UUID NULL,
    from_status VARCHAR(30) NULL,
    to_status VARCHAR(30) NOT NULL,
    from_priority VARCHAR(20) NULL,
    to_priority VARCHAR(20) NULL,
    assigned_admin_id UUID NULL,
    reason VARCHAR(240) NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_support_transitions_ticket ON orbix_support.ticket_transitions (ticket_id, created_at ASC);

-- 6. Canned Responses & Knowledge Base Revisions
CREATE TABLE IF NOT EXISTS orbix_support.canned_responses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug VARCHAR(80) NOT NULL UNIQUE,
    title VARCHAR(160) NOT NULL,
    category VARCHAR(50) NOT NULL DEFAULT 'general',
    body_template TEXT NOT NULL,
    allowed_placeholders TEXT[] NOT NULL DEFAULT ARRAY['ticketNumber', 'accountName', 'category'],
    is_active BOOLEAN NOT NULL DEFAULT true,
    usage_count INTEGER NOT NULL DEFAULT 0,
    created_by_admin_id UUID NULL REFERENCES orbix_admin.admin_accounts(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO orbix_support.canned_responses (slug, title, category, body_template) VALUES
    ('payment-reconcile-check', 'Checking Razorpay capture & entitlement', 'payments_refunds',
     'Hello {{accountName}}, we are verifying your Razorpay capture status and buyer entitlement for ticket {{ticketNumber}}. We will update you shortly once reconciliation finishes.'),
    ('github-resync-steps', 'Connected profile verification & cache refresh', 'connected_profiles',
     'Hello {{accountName}}, please ensure your verification token remains visible on your public profile bio/README and run a manual sync from Settings -> Connected Profiles. Reference: {{ticketNumber}}.'),
    ('certificate-reissue-check', 'Investigating certificate issuance job', 'certificates',
     'Hello {{accountName}}, we are inspecting the certificate generation job linked to {{ticketNumber}}. If the PDF render failed, we will notify the issuing club workspace or verify eligibility.')
ON CONFLICT (slug) DO NOTHING;

CREATE TABLE IF NOT EXISTS orbix_support.kb_article_revisions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    faq_id UUID NOT NULL REFERENCES public.help_faqs(id) ON DELETE CASCADE,
    revision_number INTEGER NOT NULL,
    title VARCHAR(300) NOT NULL,
    body TEXT NOT NULL,
    tags TEXT[] NOT NULL DEFAULT '{}',
    state VARCHAR(20) NOT NULL DEFAULT 'published' CHECK (state IN ('draft', 'published', 'archived')),
    reviewed_by_admin_id UUID NULL REFERENCES orbix_admin.admin_accounts(id) ON DELETE SET NULL,
    reviewed_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (faq_id, revision_number)
);

ALTER TABLE orbix_support.sla_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE orbix_support.incidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE orbix_support.ticket_internal_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE orbix_support.ticket_transitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE orbix_support.canned_responses ENABLE ROW LEVEL SECURITY;
ALTER TABLE orbix_support.kb_article_revisions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON ALL TABLES IN SCHEMA orbix_support FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA orbix_support FROM PUBLIC;

COMMIT;
