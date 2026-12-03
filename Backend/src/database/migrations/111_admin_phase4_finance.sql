BEGIN;

CREATE SCHEMA IF NOT EXISTS orbix_finance;
REVOKE ALL ON SCHEMA orbix_finance FROM PUBLIC;

DO $$
DECLARE
    api_role text;
BEGIN
    FOR api_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role') LOOP
        EXECUTE format('REVOKE ALL ON SCHEMA orbix_finance FROM %I', api_role);
    END LOOP;
END;
$$;

-- 1. Versioned Pricing & Commission Policies (never alters historical order snapshots)
CREATE TABLE IF NOT EXISTS orbix_finance.pricing_policies (
    version VARCHAR(48) PRIMARY KEY,
    name VARCHAR(160) NOT NULL,
    configured BOOLEAN NOT NULL DEFAULT false,
    listing_discount_bps INTEGER NOT NULL DEFAULT 0 CHECK (listing_discount_bps BETWEEN 0 AND 10000),
    platform_commission_bps INTEGER NOT NULL DEFAULT 0 CHECK (platform_commission_bps BETWEEN 0 AND 10000),
    processing_fee_bps INTEGER NOT NULL DEFAULT 0 CHECK (processing_fee_bps BETWEEN 0 AND 10000),
    tax_on_commission_bps INTEGER NOT NULL DEFAULT 0 CHECK (tax_on_commission_bps BETWEEN 0 AND 10000),
    fee_bearer VARCHAR(24) NOT NULL DEFAULT 'unconfigured'
        CHECK (fee_bearer IN ('creator', 'platform', 'split', 'unconfigured')),
    rounding_strategy VARCHAR(32) NOT NULL DEFAULT 'half_even_paise',
    currency CHAR(3) NOT NULL DEFAULT 'INR',
    effective_from TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    approved_by_admin_id UUID NULL REFERENCES orbix_admin.admin_accounts(id) ON DELETE RESTRICT,
    is_active BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO orbix_finance.pricing_policies (
    version, name, configured, listing_discount_bps, platform_commission_bps,
    processing_fee_bps, tax_on_commission_bps, fee_bearer, is_active
) VALUES (
    'unconfigured-v1',
    'No Platform Commission Configured (100% Captured Gross Held Pending Policy)',
    false, 0, 0, 0, 0, 'unconfigured', true
) ON CONFLICT (version) DO NOTHING;

-- 2. Durable Razorpay Webhook Event Log (Idempotent deduplication via x-razorpay-event-id / event digest)
CREATE TABLE IF NOT EXISTS orbix_finance.payment_webhook_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    provider VARCHAR(24) NOT NULL DEFAULT 'razorpay',
    provider_event_id VARCHAR(128) NOT NULL,
    event_type VARCHAR(80) NOT NULL,
    razorpay_order_id VARCHAR(80) NULL,
    razorpay_payment_id VARCHAR(80) NULL,
    razorpay_refund_id VARCHAR(80) NULL,
    signature_verified BOOLEAN NOT NULL DEFAULT false,
    payload_sha256 CHAR(64) NOT NULL,
    sanitized_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
    processing_status VARCHAR(32) NOT NULL DEFAULT 'received'
        CHECK (processing_status IN ('received', 'processed', 'ignored', 'failed', 'duplicate')),
    error_message VARCHAR(300) NULL,
    received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    processed_at TIMESTAMPTZ NULL,
    CONSTRAINT uq_webhook_provider_event UNIQUE (provider, provider_event_id)
);

CREATE INDEX IF NOT EXISTS idx_webhook_events_order ON orbix_finance.payment_webhook_events (razorpay_order_id) WHERE razorpay_order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_webhook_events_payment ON orbix_finance.payment_webhook_events (razorpay_payment_id) WHERE razorpay_payment_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_webhook_events_received ON orbix_finance.payment_webhook_events (received_at DESC);

-- 3. Authoritative Transaction-Time Financial Snapshots
CREATE TABLE IF NOT EXISTS orbix_finance.financial_transactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    transaction_ref VARCHAR(40) NOT NULL UNIQUE,
    transaction_type VARCHAR(32) NOT NULL
        CHECK (transaction_type IN ('note_purchase', 'folder_purchase', 'refund', 'settlement', 'adjustment', 'expense')),
    source_table VARCHAR(64) NOT NULL,
    source_id VARCHAR(140) NOT NULL,
    order_ref VARCHAR(80) NULL,
    provider VARCHAR(24) NOT NULL DEFAULT 'razorpay',
    provider_order_id VARCHAR(80) NULL,
    provider_payment_id VARCHAR(80) NULL,
    buyer_id UUID NULL,
    creator_id UUID NULL,
    product_type VARCHAR(24) NULL CHECK (product_type IS NULL OR product_type IN ('note', 'folder', 'other')),
    product_id UUID NULL,
    product_title VARCHAR(255) NULL,
    subject VARCHAR(120) NULL,
    payment_method VARCHAR(32) NOT NULL DEFAULT 'unknown'
        CHECK (payment_method IN ('upi', 'card', 'netbanking', 'wallet', 'emi', 'bank_transfer', 'unknown')),
    status VARCHAR(32) NOT NULL
        CHECK (status IN ('created', 'authorized', 'captured', 'failed', 'refunded', 'partially_refunded', 'disputed', 'settled')),
    reconciliation_status VARCHAR(36) NOT NULL DEFAULT 'unreconciled'
        CHECK (reconciliation_status IN ('reconciled', 'unreconciled', 'requires_investigation', 'pending_provider_confirmation', 'resolution_in_progress', 'resolved')),
    currency CHAR(3) NOT NULL DEFAULT 'INR',
    original_price_paise BIGINT NOT NULL DEFAULT 0 CHECK (original_price_paise >= 0),
    listing_price_paise BIGINT NOT NULL DEFAULT 0 CHECK (listing_price_paise >= 0),
    discount_paise BIGINT NOT NULL DEFAULT 0 CHECK (discount_paise >= 0),
    gross_amount_paise BIGINT NOT NULL DEFAULT 0 CHECK (gross_amount_paise >= 0),
    commission_bps INTEGER NOT NULL DEFAULT 0 CHECK (commission_bps BETWEEN 0 AND 10000),
    commission_paise BIGINT NOT NULL DEFAULT 0 CHECK (commission_paise >= 0),
    processing_fee_paise BIGINT NOT NULL DEFAULT 0 CHECK (processing_fee_paise >= 0),
    tax_paise BIGINT NOT NULL DEFAULT 0 CHECK (tax_paise >= 0),
    creator_earnings_paise BIGINT NOT NULL DEFAULT 0 CHECK (creator_earnings_paise >= 0),
    policy_version VARCHAR(48) NOT NULL DEFAULT 'unconfigured-v1',
    entitlement_state VARCHAR(32) NOT NULL DEFAULT 'pending'
        CHECK (entitlement_state IN ('pending', 'granted', 'missing', 'revoked', 'not_applicable')),
    failure_category VARCHAR(64) NULL,
    is_demo BOOLEAN NOT NULL DEFAULT false,
    authorized_at TIMESTAMPTZ NULL,
    captured_at TIMESTAMPTZ NULL,
    refunded_at TIMESTAMPTZ NULL,
    completed_at TIMESTAMPTZ NULL,
    last_reconciled_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_fin_txn_source UNIQUE (source_table, source_id)
);

CREATE INDEX IF NOT EXISTS idx_fin_txn_created ON orbix_finance.financial_transactions (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_fin_txn_status ON orbix_finance.financial_transactions (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_fin_txn_creator ON orbix_finance.financial_transactions (creator_id, created_at DESC) WHERE creator_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_fin_txn_buyer ON orbix_finance.financial_transactions (buyer_id, created_at DESC) WHERE buyer_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_fin_txn_order ON orbix_finance.financial_transactions (provider_order_id) WHERE provider_order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_fin_txn_reconcile ON orbix_finance.financial_transactions (reconciliation_status, updated_at DESC);

-- 4. Payment Attempt Logs
CREATE TABLE IF NOT EXISTS orbix_finance.payment_attempt_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    transaction_id UUID NULL REFERENCES orbix_finance.financial_transactions(id) ON DELETE CASCADE,
    provider_order_id VARCHAR(80) NOT NULL,
    provider_payment_id VARCHAR(80) NULL,
    attempt_number INTEGER NOT NULL DEFAULT 1,
    payment_method VARCHAR(32) NOT NULL DEFAULT 'unknown',
    status VARCHAR(32) NOT NULL CHECK (status IN ('initiated', 'authorized', 'captured', 'failed', 'timeout', 'signature_rejected')),
    sanitized_error_code VARCHAR(64) NULL,
    sanitized_error_reason VARCHAR(240) NULL,
    duration_ms INTEGER NULL,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payment_attempts_order ON orbix_finance.payment_attempt_logs (provider_order_id, occurred_at DESC);

-- 5. Balanced Double-Entry Financial Ledger (Append-Only & Immutable)
CREATE TABLE IF NOT EXISTS orbix_finance.ledger_accounts (
    code VARCHAR(48) PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    account_type VARCHAR(24) NOT NULL CHECK (account_type IN ('asset', 'liability', 'equity', 'revenue', 'expense')),
    normal_side VARCHAR(8) NOT NULL CHECK (normal_side IN ('debit', 'credit')),
    currency CHAR(3) NOT NULL DEFAULT 'INR',
    description TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO orbix_finance.ledger_accounts (code, name, account_type, normal_side, description) VALUES
    ('1010_GATEWAY_CLEARING', 'Razorpay Gateway Clearing', 'asset', 'debit', 'Captured customer payments held by payment gateway prior to bank settlement.'),
    ('1020_BANK_SETTLEMENT', 'Orbix Settled Bank Balance', 'asset', 'debit', 'Gateway settlements confirmed as settled to Orbix bank account.'),
    ('2010_CREATOR_PAYABLE', 'Creator Earnings Payable', 'liability', 'credit', 'Accrued creator proceeds owed to creators subject to policy and settlement.'),
    ('2020_REFUND_LIABILITY', 'Pending Refund Liability', 'liability', 'credit', 'Reserved obligations for approved or processing buyer refunds.'),
    ('2030_TAX_PAYABLE', 'Recorded Tax Liabilities', 'liability', 'credit', 'Recorded applicable taxes under ratified tax policy only.'),
    ('4010_PLATFORM_COMMISSION', 'Orbix Platform Commission Revenue', 'revenue', 'credit', 'Recognized marketplace commission earned by Orbix.'),
    ('4020_DISCOUNTS_CONTRA', 'Marketplace Promotional Discounts', 'revenue', 'debit', 'Authorized listing discounts reducing gross sales.'),
    ('5010_PROCESSING_FEES', 'Payment Processing Fees', 'expense', 'debit', 'Recorded payment gateway transaction and settlement fees.'),
    ('5020_OPERATING_EXPENSES', 'Platform Operating & Infrastructure Expenses', 'expense', 'debit', 'Recorded AWS, database, Cloudinary, email and vendor operating expenses.')
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS orbix_finance.ledger_journal_entries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    entry_number BIGSERIAL UNIQUE,
    idempotency_key VARCHAR(160) NOT NULL UNIQUE,
    event_type VARCHAR(64) NOT NULL,
    source_table VARCHAR(64) NOT NULL,
    source_id VARCHAR(140) NOT NULL,
    transaction_id UUID NULL REFERENCES orbix_finance.financial_transactions(id) ON DELETE RESTRICT,
    currency CHAR(3) NOT NULL DEFAULT 'INR',
    accounting_period VARCHAR(16) NOT NULL,
    posting_rule_version VARCHAR(32) NOT NULL DEFAULT 'ledger-v1',
    policy_version VARCHAR(48) NOT NULL DEFAULT 'unconfigured-v1',
    actor_type VARCHAR(24) NOT NULL DEFAULT 'system',
    actor_ref VARCHAR(80) NULL,
    correlation_id VARCHAR(128) NULL,
    reverses_entry_id UUID NULL REFERENCES orbix_finance.ledger_journal_entries(id) ON DELETE RESTRICT,
    description VARCHAR(300) NOT NULL,
    is_demo BOOLEAN NOT NULL DEFAULT false,
    posted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ledger_entries_period ON orbix_finance.ledger_journal_entries (accounting_period, posted_at DESC);
CREATE INDEX IF NOT EXISTS idx_ledger_entries_txn ON orbix_finance.ledger_journal_entries (transaction_id) WHERE transaction_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS orbix_finance.ledger_postings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    journal_entry_id UUID NOT NULL REFERENCES orbix_finance.ledger_journal_entries(id) ON DELETE RESTRICT,
    account_code VARCHAR(48) NOT NULL REFERENCES orbix_finance.ledger_accounts(code) ON DELETE RESTRICT,
    direction VARCHAR(8) NOT NULL CHECK (direction IN ('debit', 'credit')),
    amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
    currency CHAR(3) NOT NULL DEFAULT 'INR',
    creator_id UUID NULL,
    memo VARCHAR(240) NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ledger_postings_entry ON orbix_finance.ledger_postings (journal_entry_id);
CREATE INDEX IF NOT EXISTS idx_ledger_postings_account ON orbix_finance.ledger_postings (account_code, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ledger_postings_creator ON orbix_finance.ledger_postings (creator_id) WHERE creator_id IS NOT NULL;

-- Immutability Guard: Posted ledger entries and postings can NEVER be updated or deleted.
CREATE OR REPLACE FUNCTION orbix_finance.prevent_ledger_mutation()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'orbix_finance ledger records are append-only; % is prohibited. Use a reversing journal entry instead.', TG_OP;
END;
$$;

DROP TRIGGER IF EXISTS trg_ledger_entries_immutable ON orbix_finance.ledger_journal_entries;
CREATE TRIGGER trg_ledger_entries_immutable
    BEFORE UPDATE OR DELETE ON orbix_finance.ledger_journal_entries
    FOR EACH ROW EXECUTE FUNCTION orbix_finance.prevent_ledger_mutation();

DROP TRIGGER IF EXISTS trg_ledger_postings_immutable ON orbix_finance.ledger_postings;
CREATE TRIGGER trg_ledger_postings_immutable
    BEFORE UPDATE OR DELETE ON orbix_finance.ledger_postings
    FOR EACH ROW EXECUTE FUNCTION orbix_finance.prevent_ledger_mutation();

-- Deferred Double-Entry Balance Enforcement per journal entry
CREATE OR REPLACE FUNCTION orbix_finance.enforce_balanced_journal_entry()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
    v_entry_id UUID;
    v_debits BIGINT;
    v_credits BIGINT;
    v_count INTEGER;
    v_currency CHAR(3);
    v_mismatch_currency INTEGER;
BEGIN
    v_entry_id := COALESCE(NEW.journal_entry_id, OLD.journal_entry_id);
    SELECT currency INTO v_currency FROM orbix_finance.ledger_journal_entries WHERE id = v_entry_id;
    SELECT
        COUNT(*),
        COALESCE(SUM(CASE WHEN direction = 'debit' THEN amount_minor ELSE 0 END), 0),
        COALESCE(SUM(CASE WHEN direction = 'credit' THEN amount_minor ELSE 0 END), 0),
        COUNT(*) FILTER (WHERE currency <> v_currency)
    INTO v_count, v_debits, v_credits, v_mismatch_currency
    FROM orbix_finance.ledger_postings
    WHERE journal_entry_id = v_entry_id;

    IF v_count < 2 THEN
        RAISE EXCEPTION 'Journal entry % must contain at least 2 balanced postings', v_entry_id;
    END IF;
    IF v_mismatch_currency > 0 THEN
        RAISE EXCEPTION 'Journal entry % contains mixed currencies', v_entry_id;
    END IF;
    IF v_debits <> v_credits THEN
        RAISE EXCEPTION 'Journal entry % is unbalanced (debits=% credits=%)', v_entry_id, v_debits, v_credits;
    END IF;
    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_ledger_postings_balanced ON orbix_finance.ledger_postings;
CREATE CONSTRAINT TRIGGER trg_ledger_postings_balanced
    AFTER INSERT ON orbix_finance.ledger_postings
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION orbix_finance.enforce_balanced_journal_entry();

-- 6. Financial Reconciliation Cases
CREATE TABLE IF NOT EXISTS orbix_finance.reconciliation_cases (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    case_ref VARCHAR(36) NOT NULL UNIQUE,
    transaction_id UUID NULL REFERENCES orbix_finance.financial_transactions(id) ON DELETE SET NULL,
    provider_order_id VARCHAR(80) NULL,
    provider_payment_id VARCHAR(80) NULL,
    discrepancy_type VARCHAR(64) NOT NULL CHECK (discrepancy_type IN (
        'captured_without_order', 'paid_without_capture', 'amount_mismatch', 'currency_mismatch',
        'duplicate_allocation', 'missing_entitlement', 'duplicate_entitlement', 'creator_earnings_mismatch',
        'missing_refund_record', 'settlement_mismatch', 'missing_ledger_entry', 'failed_webhook', 'state_mismatch'
    )),
    severity VARCHAR(16) NOT NULL DEFAULT 'warning' CHECK (severity IN ('info', 'warning', 'critical')),
    status VARCHAR(36) NOT NULL DEFAULT 'unreconciled'
        CHECK (status IN ('unreconciled', 'requires_investigation', 'pending_provider_confirmation', 'resolution_in_progress', 'resolved', 'reconciled')),
    currency CHAR(3) NOT NULL DEFAULT 'INR',
    expected_amount_paise BIGINT NOT NULL DEFAULT 0,
    actual_amount_paise BIGINT NOT NULL DEFAULT 0,
    difference_paise BIGINT NOT NULL DEFAULT 0,
    provider_evidence JSONB NOT NULL DEFAULT '{}'::jsonb,
    recommended_steps TEXT NOT NULL,
    assigned_admin_id UUID NULL REFERENCES orbix_admin.admin_accounts(id) ON DELETE SET NULL,
    resolution_note TEXT NULL,
    is_demo BOOLEAN NOT NULL DEFAULT false,
    last_checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    resolved_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_recon_cases_status ON orbix_finance.reconciliation_cases (status, created_at DESC);

-- 7. Refund Cases & Four-Eyes Approval Records
CREATE TABLE IF NOT EXISTS orbix_finance.refund_cases (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    refund_ref VARCHAR(36) NOT NULL UNIQUE,
    transaction_id UUID NOT NULL REFERENCES orbix_finance.financial_transactions(id) ON DELETE RESTRICT,
    provider_payment_id VARCHAR(80) NULL,
    provider_refund_id VARCHAR(80) NULL UNIQUE,
    idempotency_key VARCHAR(128) NOT NULL UNIQUE,
    refund_type VARCHAR(16) NOT NULL CHECK (refund_type IN ('full', 'partial')),
    status VARCHAR(32) NOT NULL DEFAULT 'requested' CHECK (status IN (
        'requested', 'under_review', 'approved', 'rejected', 'submitted',
        'processing', 'succeeded', 'failed', 'requires_reconciliation'
    )),
    currency CHAR(3) NOT NULL DEFAULT 'INR',
    original_captured_paise BIGINT NOT NULL CHECK (original_captured_paise > 0),
    requested_amount_paise BIGINT NOT NULL CHECK (requested_amount_paise > 0),
    reason_category VARCHAR(48) NOT NULL,
    reason_detail TEXT NOT NULL,
    related_ticket_id UUID NULL,
    revoke_entitlement BOOLEAN NOT NULL DEFAULT true,
    creator_impact_paise BIGINT NOT NULL DEFAULT 0,
    fee_treatment VARCHAR(48) NOT NULL DEFAULT 'non_refundable_or_policy_pending',
    requested_by_admin_id UUID NOT NULL REFERENCES orbix_admin.admin_accounts(id) ON DELETE RESTRICT,
    approved_by_admin_id UUID NULL REFERENCES orbix_admin.admin_accounts(id) ON DELETE RESTRICT,
    rejected_by_admin_id UUID NULL REFERENCES orbix_admin.admin_accounts(id) ON DELETE RESTRICT,
    decision_note TEXT NULL,
    provider_status_detail VARCHAR(240) NULL,
    is_demo BOOLEAN NOT NULL DEFAULT false,
    requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    approved_at TIMESTAMPTZ NULL,
    submitted_at TIMESTAMPTZ NULL,
    completed_at TIMESTAMPTZ NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_refund_four_eyes CHECK (approved_by_admin_id IS NULL OR approved_by_admin_id IS DISTINCT FROM requested_by_admin_id),
    CONSTRAINT chk_refund_amount_cap CHECK (requested_amount_paise <= original_captured_paise)
);

CREATE INDEX IF NOT EXISTS idx_refund_cases_txn ON orbix_finance.refund_cases (transaction_id, status);
CREATE INDEX IF NOT EXISTS idx_refund_cases_status ON orbix_finance.refund_cases (status, requested_at DESC);

-- 8. Settlement Records & Payment Disputes (Read-only Gateway Visibility)
CREATE TABLE IF NOT EXISTS orbix_finance.settlement_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    settlement_ref VARCHAR(48) NOT NULL UNIQUE,
    kind VARCHAR(24) NOT NULL CHECK (kind IN ('gateway_settlement', 'creator_payout')),
    provider VARCHAR(24) NOT NULL DEFAULT 'razorpay',
    provider_settlement_id VARCHAR(80) NULL UNIQUE,
    creator_id UUID NULL,
    destination_masked VARCHAR(64) NULL,
    currency CHAR(3) NOT NULL DEFAULT 'INR',
    gross_amount_paise BIGINT NOT NULL CHECK (gross_amount_paise >= 0),
    fee_paise BIGINT NOT NULL DEFAULT 0 CHECK (fee_paise >= 0),
    tax_paise BIGINT NOT NULL DEFAULT 0 CHECK (tax_paise >= 0),
    net_settled_paise BIGINT NOT NULL CHECK (net_settled_paise >= 0),
    status VARCHAR(32) NOT NULL CHECK (status IN ('pending', 'processing', 'settled', 'failed', 'on_hold')),
    reconciliation_status VARCHAR(36) NOT NULL DEFAULT 'unreconciled',
    failure_reason VARCHAR(240) NULL,
    is_demo BOOLEAN NOT NULL DEFAULT false,
    expected_at TIMESTAMPTZ NULL,
    settled_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS orbix_finance.dispute_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    dispute_ref VARCHAR(48) NOT NULL UNIQUE,
    provider_dispute_id VARCHAR(80) NULL UNIQUE,
    transaction_id UUID NULL REFERENCES orbix_finance.financial_transactions(id) ON DELETE SET NULL,
    provider_payment_id VARCHAR(80) NULL,
    currency CHAR(3) NOT NULL DEFAULT 'INR',
    disputed_amount_paise BIGINT NOT NULL CHECK (disputed_amount_paise > 0),
    status VARCHAR(32) NOT NULL CHECK (status IN ('open', 'under_review', 'won', 'lost', 'closed')),
    reason_summary VARCHAR(240) NOT NULL,
    evidence_due_at TIMESTAMPTZ NULL,
    related_ticket_id UUID NULL,
    internal_notes TEXT NULL,
    is_demo BOOLEAN NOT NULL DEFAULT false,
    opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    resolved_at TIMESTAMPTZ NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. Operating Expenses, Adjustments & Documented Exchange Rates
CREATE TABLE IF NOT EXISTS orbix_finance.exchange_rates (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    from_currency CHAR(3) NOT NULL,
    to_currency CHAR(3) NOT NULL DEFAULT 'INR',
    rate_micros BIGINT NOT NULL CHECK (rate_micros > 0), -- 1.0 = 1_000_000
    rate_date DATE NOT NULL,
    source VARCHAR(120) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (from_currency, to_currency, rate_date, source)
);

CREATE TABLE IF NOT EXISTS orbix_finance.operating_expenses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    expense_ref VARCHAR(36) NOT NULL UNIQUE,
    category VARCHAR(32) NOT NULL CHECK (category IN (
        'aws_ec2', 'database', 'redis', 'cloudinary', 'external_api',
        'email_notifications', 'ai_services', 'domain_monitoring', 'operations_other'
    )),
    vendor VARCHAR(120) NOT NULL,
    invoice_ref VARCHAR(120) NOT NULL,
    source_type VARCHAR(24) NOT NULL CHECK (source_type IN ('provider_invoice', 'approved_manual', 'estimate')),
    original_currency CHAR(3) NOT NULL DEFAULT 'INR',
    original_amount_minor BIGINT NOT NULL CHECK (original_amount_minor > 0),
    exchange_rate_id UUID NULL REFERENCES orbix_finance.exchange_rates(id) ON DELETE RESTRICT,
    amount_inr_paise BIGINT NULL CHECK (amount_inr_paise IS NULL OR amount_inr_paise > 0),
    period_start DATE NOT NULL,
    period_end DATE NOT NULL,
    recurrence VARCHAR(24) NOT NULL DEFAULT 'one_time' CHECK (recurrence IN ('one_time', 'monthly', 'quarterly', 'annual')),
    payment_status VARCHAR(24) NOT NULL DEFAULT 'recorded' CHECK (payment_status IN ('draft', 'accrued', 'recorded', 'paid', 'voided')),
    notes VARCHAR(500) NULL,
    recorded_by_admin_id UUID NOT NULL REFERENCES orbix_admin.admin_accounts(id) ON DELETE RESTRICT,
    approved_by_admin_id UUID NULL REFERENCES orbix_admin.admin_accounts(id) ON DELETE RESTRICT,
    is_demo BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_expense_vendor_invoice UNIQUE (vendor, invoice_ref),
    CONSTRAINT chk_expense_period CHECK (period_end >= period_start)
);

CREATE TABLE IF NOT EXISTS orbix_finance.expense_adjustments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    expense_id UUID NOT NULL REFERENCES orbix_finance.operating_expenses(id) ON DELETE RESTRICT,
    delta_inr_paise BIGINT NOT NULL,
    reason VARCHAR(300) NOT NULL,
    adjusted_by_admin_id UUID NOT NULL REFERENCES orbix_admin.admin_accounts(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_operating_expenses_period ON orbix_finance.operating_expenses (period_start DESC, category);

ALTER TABLE orbix_finance.pricing_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE orbix_finance.payment_webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE orbix_finance.financial_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE orbix_finance.payment_attempt_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE orbix_finance.ledger_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE orbix_finance.ledger_journal_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE orbix_finance.ledger_postings ENABLE ROW LEVEL SECURITY;
ALTER TABLE orbix_finance.reconciliation_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE orbix_finance.refund_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE orbix_finance.settlement_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE orbix_finance.dispute_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE orbix_finance.exchange_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE orbix_finance.operating_expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE orbix_finance.expense_adjustments ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON ALL TABLES IN SCHEMA orbix_finance FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA orbix_finance FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA orbix_finance FROM PUBLIC;

COMMIT;
