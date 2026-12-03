BEGIN;

CREATE SCHEMA IF NOT EXISTS orbix_comms;
REVOKE ALL ON SCHEMA orbix_comms FROM PUBLIC;

DO $$
DECLARE
    api_role text;
BEGIN
    FOR api_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role') LOOP
        EXECUTE format('REVOKE ALL ON SCHEMA orbix_comms FROM %I', api_role);
    END LOOP;
END;
$$;

-- 1. Official Announcement Templates (strictly separate from Club Announcements)
CREATE TABLE IF NOT EXISTS orbix_comms.official_announcement_templates (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug VARCHAR(64) NOT NULL UNIQUE,
    name VARCHAR(120) NOT NULL,
    announcement_type VARCHAR(36) NOT NULL,
    severity VARCHAR(16) NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'critical')),
    title_template VARCHAR(180) NOT NULL,
    body_markdown_template TEXT NOT NULL,
    default_channels JSONB NOT NULL DEFAULT '["in_app_notification","official_feed"]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO orbix_comms.official_announcement_templates
    (slug, name, announcement_type, severity, title_template, body_markdown_template, default_channels)
VALUES
    ('scheduled-maintenance', 'Planned Maintenance Window', 'maintenance', 'warning',
     'Scheduled Orbix Maintenance Window',
     'Orbix will undergo scheduled maintenance to upgrade database and infrastructure capacity. Core profile reads remain available; brief delays may occur for background syncs.',
     '["in_app_notification","official_feed","platform_banner"]'::jsonb),
    ('feature-release', 'Platform Feature Release', 'platform_update', 'info',
     'Introducing New Orbix Capabilities',
     'We have shipped new improvements across Orbix workspaces. Review the release notes to explore what changed.',
     '["in_app_notification","official_feed"]'::jsonb),
    ('incident-update', 'Service Incident Update', 'incident', 'critical',
     'Service Degradation Investigation Update',
     'Our engineering team is investigating an issue affecting platform services. Follow official updates here until full recovery is confirmed.',
     '["in_app_notification","official_feed","platform_banner"]'::jsonb),
    ('security-advisory', 'Official Security Notice', 'security_alert', 'critical',
     'Important Security Advisory for Orbix Accounts',
     'Please review your active sessions and two-factor authentication settings as part of our recommended account protection checks.',
     '["in_app_notification","official_feed","announcement_modal"]'::jsonb),
    ('creator-policy', 'Creator Publishing Guidelines', 'creator_announcement', 'info',
     'Creator Workspace Publishing Update',
     'Review updated document verification and preview quality standards for notes and bundles published on the Orbix Marketplace.',
     '["in_app_notification","official_feed"]'::jsonb)
ON CONFLICT (slug) DO NOTHING;

-- 2. Official Platform Announcements (never writable by clubs or public accounts)
CREATE TABLE IF NOT EXISTS orbix_comms.official_announcements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    internal_name VARCHAR(140) NOT NULL,
    title VARCHAR(200) NOT NULL,
    body_markdown TEXT NOT NULL,
    body_html_sanitized TEXT NOT NULL,
    announcement_type VARCHAR(36) NOT NULL CHECK (announcement_type IN (
        'platform_update', 'maintenance', 'incident', 'security_alert',
        'marketplace_update', 'creator_announcement', 'club_announcement',
        'educational_update', 'event_promotion', 'policy_update', 'general'
    )),
    severity VARCHAR(16) NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'critical')),
    communication_class VARCHAR(20) NOT NULL DEFAULT 'product' CHECK (communication_class IN ('essential', 'product', 'marketing')),
    audience_rules JSONB NOT NULL DEFAULT '{"accountTypes":["personal","club","educator"]}'::jsonb,
    channels JSONB NOT NULL DEFAULT '["in_app_notification","official_feed"]'::jsonb,
    cta_label VARCHAR(64) NULL,
    cta_url VARCHAR(255) NULL,
    dismissible BOOLEAN NOT NULL DEFAULT true,
    priority INTEGER NOT NULL DEFAULT 0,
    status VARCHAR(24) NOT NULL DEFAULT 'draft' CHECK (status IN (
        'draft', 'scheduled', 'publishing', 'published',
        'partially_delivered', 'failed', 'expired', 'archived', 'canceled'
    )),
    current_revision INTEGER NOT NULL DEFAULT 1,
    approved_revision INTEGER NULL,
    estimated_recipients INTEGER NOT NULL DEFAULT 0,
    suppressed_recipients INTEGER NOT NULL DEFAULT 0,
    timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata',
    scheduled_for TIMESTAMPTZ NULL,
    published_at TIMESTAMPTZ NULL,
    expires_at TIMESTAMPTZ NULL,
    archived_at TIMESTAMPTZ NULL,
    canceled_at TIMESTAMPTZ NULL,
    locked_by VARCHAR(128) NULL,
    locked_at TIMESTAMPTZ NULL,
    created_by_admin_id UUID NOT NULL REFERENCES orbix_admin.admin_accounts(id) ON DELETE RESTRICT,
    approved_by_admin_id UUID NULL REFERENCES orbix_admin.admin_accounts(id) ON DELETE RESTRICT,
    is_demo BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_official_ann_four_eyes CHECK (approved_by_admin_id IS NULL OR approved_by_admin_id IS DISTINCT FROM created_by_admin_id)
);

CREATE INDEX IF NOT EXISTS idx_official_ann_status_sched ON orbix_comms.official_announcements (status, scheduled_for) WHERE status IN ('scheduled', 'publishing');
CREATE INDEX IF NOT EXISTS idx_official_ann_active ON orbix_comms.official_announcements (status, published_at DESC) WHERE status IN ('published', 'partially_delivered');

-- 3. Immutable Revision Snapshots
CREATE TABLE IF NOT EXISTS orbix_comms.official_announcement_revisions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    announcement_id UUID NOT NULL REFERENCES orbix_comms.official_announcements(id) ON DELETE CASCADE,
    revision_number INTEGER NOT NULL,
    title VARCHAR(200) NOT NULL,
    body_markdown TEXT NOT NULL,
    body_html_sanitized TEXT NOT NULL,
    audience_rules JSONB NOT NULL,
    channels JSONB NOT NULL,
    cta_label VARCHAR(64) NULL,
    cta_url VARCHAR(255) NULL,
    edited_by_admin_id UUID NOT NULL REFERENCES orbix_admin.admin_accounts(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (announcement_id, revision_number)
);

-- 4. Per-Recipient Per-Channel Durable Delivery Outbox & Deduplication
CREATE TABLE IF NOT EXISTS orbix_comms.official_announcement_deliveries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    announcement_id UUID NOT NULL REFERENCES orbix_comms.official_announcements(id) ON DELETE CASCADE,
    revision_number INTEGER NOT NULL,
    account_type VARCHAR(16) NOT NULL CHECK (account_type IN ('personal', 'club', 'educator')),
    account_id UUID NOT NULL,
    channel VARCHAR(24) NOT NULL CHECK (channel IN (
        'in_app_notification', 'official_feed', 'platform_banner', 'announcement_modal', 'email', 'push'
    )),
    status VARCHAR(24) NOT NULL DEFAULT 'queued' CHECK (status IN (
        'queued', 'attempted', 'accepted', 'delivered', 'failed', 'suppressed', 'canceled'
    )),
    provider_message_id VARCHAR(160) NULL,
    error_category VARCHAR(64) NULL,
    error_message VARCHAR(240) NULL,
    attempts SMALLINT NOT NULL DEFAULT 0,
    delivery_latency_ms INTEGER NULL,
    next_retry_at TIMESTAMPTZ NULL,
    delivered_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_official_delivery_dedupe UNIQUE (announcement_id, account_type, account_id, channel)
);

CREATE INDEX IF NOT EXISTS idx_official_deliv_account ON orbix_comms.official_announcement_deliveries (account_type, account_id, announcement_id);
CREATE INDEX IF NOT EXISTS idx_official_deliv_retry ON orbix_comms.official_announcement_deliveries (status, next_retry_at) WHERE status IN ('queued', 'failed');

-- 5. Privacy-Safe Deduplicated Recipient Engagement Events
CREATE TABLE IF NOT EXISTS orbix_comms.official_announcement_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    announcement_id UUID NOT NULL REFERENCES orbix_comms.official_announcements(id) ON DELETE CASCADE,
    account_type VARCHAR(16) NOT NULL CHECK (account_type IN ('personal', 'club', 'educator')),
    account_id UUID NOT NULL,
    channel VARCHAR(24) NOT NULL,
    event_type VARCHAR(16) NOT NULL CHECK (event_type IN ('impression', 'read', 'dismiss', 'cta_click')),
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_official_event_dedupe UNIQUE (announcement_id, account_type, account_id, event_type)
);

CREATE INDEX IF NOT EXISTS idx_official_events_ann ON orbix_comms.official_announcement_events (announcement_id, event_type, occurred_at DESC);

-- 6. Communication Consent & Frequency Preferences per Public Account Type
CREATE TABLE IF NOT EXISTS orbix_comms.account_communication_preferences (
    account_type VARCHAR(16) NOT NULL CHECK (account_type IN ('personal', 'club', 'educator')),
    account_id UUID NOT NULL,
    marketing_emails_enabled BOOLEAN NOT NULL DEFAULT true,
    product_updates_enabled BOOLEAN NOT NULL DEFAULT true,
    in_app_banners_enabled BOOLEAN NOT NULL DEFAULT true,
    max_weekly_marketing_notices INTEGER NOT NULL DEFAULT 3 CHECK (max_weekly_marketing_notices BETWEEN 0 AND 20),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (account_type, account_id)
);

ALTER TABLE orbix_comms.official_announcement_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE orbix_comms.official_announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE orbix_comms.official_announcement_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE orbix_comms.official_announcement_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE orbix_comms.official_announcement_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE orbix_comms.account_communication_preferences ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON ALL TABLES IN SCHEMA orbix_comms FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA orbix_comms FROM PUBLIC;

COMMIT;
