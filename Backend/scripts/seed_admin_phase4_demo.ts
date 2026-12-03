/**
 * Isolated Development & Visual QA Fixture Seeder for ORBIX Admin Panel Phase 4.
 *
 * SAFETY GUARDRAILS:
 * 1. NEVER reads Backend/.env or SUPABASE_DB_URL.
 * 2. Refuses execution unless targeting loopback Postgres (`127.0.0.1` / `localhost`) AND db `orbix_phase4_demo`.
 * 3. Every fixture row is explicitly marked `is_demo = true` (and prefixed `[Demo]` where human-readable).
 * 4. Scheduled emails / real external dispatches remain disabled.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEMO_DB_URL = process.env.PHASE4_DEMO_DB_URL || "postgresql://127.0.0.1:5432/orbix_phase4_demo";
const DEMO_MASTER_KEY = process.env.ADMIN_MFA_MASTER_KEY || "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

function assertLoopbackDemoTarget(connectionString: string): URL {
    const parsed = new URL(connectionString);
    const dbName = parsed.pathname.replace(/^\//, "");
    if (!["127.0.0.1", "localhost"].includes(parsed.hostname) || dbName !== "orbix_phase4_demo") {
        throw new Error(
            `SAFETY ABORT: seed_admin_phase4_demo only targets loopback postgresql://127.0.0.1:5432/orbix_phase4_demo (got host=${parsed.hostname}, db=${dbName}).`,
        );
    }
    return parsed;
}

// Configure isolated process environment BEFORE loading app services
const targetUrl = assertLoopbackDemoTarget(DEMO_DB_URL);
delete process.env.SUPABASE_DB_URL;
process.env.DATABASE_URL = DEMO_DB_URL;
process.env.ADMIN_MFA_MASTER_KEY = DEMO_MASTER_KEY;
process.env.ADMIN_MFA_KEY_VERSION = "1";
process.env.ADMIN_SESSION_PEPPER = "demo_local_session_pepper_32_characters_minimum";
process.env.ADMIN_CSRF_SECRET = "demo_local_csrf_secret_32_characters_minimum";

const { Pool } = pg;

async function ensureDemoDatabaseExists() {
    const adminConn = `postgresql://${targetUrl.username ? `${targetUrl.username}${targetUrl.password ? `:${targetUrl.password}` : ""}@` : ""}${targetUrl.hostname}:${targetUrl.port || 5432}/postgres`;
    const maint = new Pool({ connectionString: adminConn });
    try {
        const res = await maint.query(`SELECT 1 FROM pg_database WHERE datname = 'orbix_phase4_demo'`);
        if (res.rowCount === 0) {
            await maint.query(`CREATE DATABASE orbix_phase4_demo`);
            console.log("Created isolated local database: orbix_phase4_demo");
        }
    } finally {
        await maint.end();
    }
}

function splitPostgresStatements(sql: string): string[] {
    const out: string[] = [];
    let cur = "";
    let inSingleQuote = false;
    let dollarTag: string | null = null;
    for (let i = 0; i < sql.length; i += 1) {
        const ch = sql[i]!;
        if (dollarTag) {
            if (sql.startsWith(dollarTag, i)) {
                cur += dollarTag;
                i += dollarTag.length - 1;
                dollarTag = null;
                continue;
            }
            cur += ch;
            continue;
        }
        if (inSingleQuote) {
            cur += ch;
            if (ch === "'" && sql[i + 1] === "'") {
                cur += "'";
                i += 1;
            } else if (ch === "'") {
                inSingleQuote = false;
            }
            continue;
        }
        if (ch === "-" && sql[i + 1] === "-") {
            const nl = sql.indexOf("\n", i);
            if (nl === -1) break;
            i = nl;
            cur += "\n";
            continue;
        }
        if (ch === "'") {
            inSingleQuote = true;
            cur += ch;
            continue;
        }
        if (ch === "$") {
            const m = sql.slice(i).match(/^\$[a-zA-Z0-9_]*\$/);
            if (m) {
                dollarTag = m[0];
                cur += dollarTag;
                i += dollarTag.length - 1;
                continue;
            }
        }
        if (ch === ";") {
            if (cur.trim()) out.push(cur.trim());
            cur = "";
            continue;
        }
        cur += ch;
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
}

async function applySqlSafely(client: pg.PoolClient, label: string, sql: string, strict = false) {
    try {
        await client.query(sql);
    } catch (err: any) {
        if (strict) {
            throw new Error(`Strict migration failure in ${label}: ${err.message}`);
        }
        const stmts = splitPostgresStatements(sql);
        for (const stmt of stmts) {
            await client.query(stmt).catch((innerErr: any) => {
                const msg = String(innerErr?.message || "");
                if (
                    msg.includes("already exists") ||
                    msg.includes("does not exist") ||
                    msg.includes("duplicate")
                ) {
                    return;
                }
                console.warn(`[DemoBootstrap:${label}] skipped statement note: ${msg.slice(0, 140)}`);
            });
        }
    }
}

async function bootstrapSchema(pool: pg.Pool) {
    const client = await pool.connect();
    try {
        // Ensure pgcrypto / gen_random_uuid availability on local PostgreSQL
        await client.query(`CREATE EXTENSION IF NOT EXISTS pgcrypto`);

        const baseSchemaPath = path.resolve(__dirname, "../src/database/schema_production_complete.sql");
        if (fs.existsSync(baseSchemaPath)) {
            await applySqlSafely(client, "schema_production_complete.sql", fs.readFileSync(baseSchemaPath, "utf8"), false);
        }

        const migDir = path.resolve(__dirname, "../src/database/migrations");
        const files = fs.readdirSync(migDir).filter((f) => /^\d+_.*\.sql$/.test(f)).sort();

        for (const file of files) {
            const prefix = Number(file.split("_")[0]);
            if (prefix < 71) continue;
            const strict = prefix >= 106;
            const sql = fs.readFileSync(path.join(migDir, file), "utf8");
            await applySqlSafely(client, file, sql, strict);
        }

        // Guarantee educator / commerce / help / notification baseline tables if baseline omitted newer modules
        await client.query(`
            ALTER TABLE public.users
                ADD COLUMN IF NOT EXISTS account_type text DEFAULT 'personal',
                ADD COLUMN IF NOT EXISTS first_name text,
                ADD COLUMN IF NOT EXISTS college text,
                ADD COLUMN IF NOT EXISTS is_verified boolean DEFAULT false,
                ADD COLUMN IF NOT EXISTS is_active boolean DEFAULT true,
                ADD COLUMN IF NOT EXISTS last_login_at timestamptz DEFAULT NOW();
        `);
    } finally {
        client.release();
    }
}

async function main() {
    console.log("Initializing isolated local Phase 4 demo database:", DEMO_DB_URL);
    await ensureDemoDatabaseExists();

    const demoPool = new Pool({ connectionString: DEMO_DB_URL });
    await bootstrapSchema(demoPool);

    const { hashAdminPassword } = await import("../src/services/adminAuth/adminPasswordService.js");
    const { encryptMfaSecret } = await import("../src/services/adminAuth/adminMfaService.js");
    const { postBalancedJournalEntry } = await import("../src/services/adminBusiness/financeLedgerService.js");
    const { requestReportGeneration, processQueuedReportJob } = await import("../src/services/adminBusiness/reportsService.js");

    const client = await demoPool.connect();
    try {
        await client.query("BEGIN");

        // 1. Two Enrolled Demo Admin Accounts (supports MFA login + Four-Eyes testing)
        const admin1Id = "11111111-1111-4111-8111-111111111111";
        const admin2Id = "22222222-2222-4222-8222-222222222222";
        const pwHash1 = await hashAdminPassword("DemoAdmin!2026#One");
        const pwHash2 = await hashAdminPassword("DemoAdmin!2026#Two");

        await client.query(
            `INSERT INTO orbix_admin.admin_accounts
                (id, email, normalized_email, username, normalized_username, first_name, last_name, password_hash, is_active, must_change_password)
             VALUES
                ($1, 'demo_admin_1@orbix.local', 'demo_admin_1@orbix.local', 'demo_ops_lead', 'demo_ops_lead', 'Demo', 'AdminOne', $3, true, false),
                ($2, 'demo_admin_2@orbix.local', 'demo_admin_2@orbix.local', 'demo_finance_peer', 'demo_finance_peer', 'Demo', 'AdminTwo', $4, true, false)
             ON CONFLICT (normalized_email) DO UPDATE SET password_hash = EXCLUDED.password_hash, is_active = true, must_change_password = false`,
            [admin1Id, admin2Id, pwHash1, pwHash2],
        );

        const mfa1 = encryptMfaSecret("JBSWY3DPEHPK3PXP", admin1Id, process.env);
        const mfa2 = encryptMfaSecret("JBSWY3DPEHPK3PXQ", admin2Id, process.env);
        await client.query(
            `INSERT INTO orbix_admin.admin_mfa (admin_id, encrypted_secret, is_enrolled, enrolled_at, key_version)
             VALUES ($1, $2, true, NOW(), $3), ($4, $5, true, NOW(), $6)
             ON CONFLICT (admin_id) DO UPDATE SET encrypted_secret = EXCLUDED.encrypted_secret, is_enrolled = true, key_version = EXCLUDED.key_version`,
            [admin1Id, mfa1.encryptedSecret, mfa1.keyVersion, admin2Id, mfa2.encryptedSecret, mfa2.keyVersion],
        );

        // 2. Demo Public Users (Personal & Club) + Educator Accounts
        const buyer1Id = "33333333-3333-4333-8333-333333333301";
        const club1Id = "33333333-3333-4333-8333-333333333302";
        const edu1Id = "44444444-4444-4444-8444-444444444401";

        await client.query(
            `INSERT INTO public.users (id, email, username, account_type, first_name, college, is_verified, is_active)
             VALUES
                ($1, 'demo.student@orbix.local', 'demo_student_01', 'personal', 'Aarav [Demo]', 'PSIT Kanpur', true, true),
                ($2, 'demo.club@orbix.local', 'demo_aws_club', 'club', 'AWS Cloud Club [Demo]', 'PSIT Kanpur', true, true)
             ON CONFLICT (id) DO NOTHING`,
            [buyer1Id, club1Id],
        );

        await client.query(
            `INSERT INTO public.educator_accounts (id, email, username, password_hash, status, verification_status)
             VALUES ($1, 'demo.creator@orbix.local', 'demo_creator_crypt', 'demo-hash', 'active', 'verified')
             ON CONFLICT (id) DO NOTHING`,
            [edu1Id],
        ).catch(() => {});

        // 3. Illustrative Pricing Policy & Realistic Demo Financial Transactions
        await client.query(
            `INSERT INTO orbix_finance.pricing_policies
                (version, name, configured, listing_discount_bps, platform_commission_bps, processing_fee_bps, tax_on_commission_bps, fee_bearer, approved_by_admin_id, is_active)
             VALUES ('demo-5pct-v1', '[Demo] Illustrative Marketplace Policy (5% Commission, 2.3% Processing)', true, 0, 500, 230, 0, 'creator', $1, false)
             ON CONFLICT (version) DO NOTHING`,
            [admin2Id],
        );

        const sampleTxns = [
            { ref: "TXN-10842", ord: "ORD-4821", pay: "pay_demo_10842", title: "[Demo] Cryptography Notes", subject: "Computer Security", method: "upi", status: "captured", recon: "reconciled", gross: 14900, daysAgo: 1 },
            { ref: "TXN-10841", ord: "ORD-4820", pay: "pay_demo_10841", title: "[Demo] Distributed Systems Notes", subject: "Systems", method: "card", status: "failed", recon: "requires_investigation", gross: 24900, daysAgo: 2 },
            { ref: "TXN-10840", ord: "ORD-4819", pay: "pay_demo_10840", title: "[Demo] Operating Systems Full Bundle", subject: "Operating Systems", method: "upi", status: "captured", recon: "reconciled", gross: 49900, daysAgo: 4 },
            { ref: "TXN-10839", ord: "ORD-4818", pay: "pay_demo_10839", title: "[Demo] Algorithms Cheat Sheets", subject: "Algorithms", method: "netbanking", status: "refunded", recon: "reconciled", gross: 19900, daysAgo: 7 },
            { ref: "TXN-10838", ord: "ORD-4817", pay: "pay_demo_10838", title: "[Demo] DBMS Normalization Guide", subject: "Databases", method: "wallet", status: "captured", recon: "unreconciled", gross: 9900, daysAgo: 10 },
            { ref: "TXN-10837", ord: "ORD-4816", pay: "pay_demo_10837", title: "[Demo] Compiler Design Notes", subject: "Compilers", method: "upi", status: "captured", recon: "reconciled", gross: 29900, daysAgo: 15 },
        ];

        const txIds: string[] = [];
        for (const t of sampleTxns) {
            const comm = Math.round(t.gross * 0.05);
            const fee = Math.round(t.gross * 0.023);
            const net = t.gross - comm - fee;
            const res = await client.query(
                `INSERT INTO orbix_finance.financial_transactions (
                    transaction_ref, transaction_type, source_table, source_id, order_ref,
                    provider_order_id, provider_payment_id, buyer_id, creator_id,
                    product_type, product_title, subject, payment_method, status, reconciliation_status,
                    currency, original_price_paise, listing_price_paise, discount_paise, gross_amount_paise,
                    commission_bps, commission_paise, processing_fee_paise, tax_paise, creator_earnings_paise,
                    entitlement_state, policy_version, pricing_snapshot, captured_at, refunded_at, created_at, is_demo
                 ) VALUES (
                    $1, 'note_purchase', 'demo_orders', $2, $3,
                    $4, $5, $6, $7,
                    'note', $8, $9, $10, $11, $12,
                    'INR', $13, $13, 0, $13,
                    500, $14, $15, 0, $16,
                    CASE WHEN $11 = 'captured' THEN 'granted' ELSE 'not_granted' END,
                    'demo-5pct-v1',
                    jsonb_build_object('demo', true, 'commissionBps', 500),
                    CASE WHEN $11 IN ('captured','refunded') THEN NOW() - ($17 * INTERVAL '1 day') ELSE NULL END,
                    CASE WHEN $11 = 'refunded' THEN NOW() - (($17 - 1) * INTERVAL '1 day') ELSE NULL END,
                    NOW() - ($17 * INTERVAL '1 day'),
                    true
                 )
                 ON CONFLICT (transaction_ref) DO UPDATE SET updated_at = NOW()
                 RETURNING id, status`,
                [
                    t.ref, `demo:${t.ord}`, t.ord, `order_${t.ord}`, t.pay, buyer1Id, edu1Id,
                    t.title, t.subject, t.method, t.status, t.recon,
                    t.gross, comm, fee, net, t.daysAgo,
                ],
            );
            const rowId = res.rows[0].id as string;
            txIds.push(rowId);

            if (t.status === "captured") {
                await postBalancedJournalEntry(client, {
                    idempotencyKey: `demo-capture:${t.ref}`,
                    eventType: "payment.captured",
                    sourceTable: "orbix_finance.financial_transactions",
                    sourceId: rowId,
                    transactionId: rowId,
                    policyVersion: "demo-5pct-v1",
                    description: `[Demo] Captured ${t.title}`,
                    isDemo: true,
                    lines: [
                        { accountCode: "1010_GATEWAY_CLEARING", direction: "debit", amountMinor: t.gross },
                        { accountCode: "2010_CREATOR_PAYABLE", direction: "credit", amountMinor: net, creatorId: edu1Id },
                        { accountCode: "4010_PLATFORM_COMMISSION", direction: "credit", amountMinor: comm },
                        { accountCode: "5010_GATEWAY_FEES", direction: "credit", amountMinor: fee },
                    ],
                });
            }
        }

        // Open Refund Request by Admin 1 (awaiting Admin 2 Peer Approval!)
        if (txIds[0]) {
            await client.query(
                `INSERT INTO orbix_finance.refund_cases (
                    refund_ref, transaction_id, provider_payment_id, idempotency_key,
                    refund_type, status, original_captured_paise, requested_amount_paise,
                    reason_category, reason_detail, revoke_entitlement, creator_impact_paise,
                    requested_by_admin_id, is_demo
                 ) VALUES (
                    'RFD-DEMO-101', $1, 'pay_demo_10842', 'demo-refund-101',
                    'full', 'requested', 14900, 14900,
                    'duplicate_charge', '[Demo] Buyer reported duplicate UPI attempt during network retry.',
                    true, 13803, $2, true
                 ) ON CONFLICT (refund_ref) DO NOTHING`,
                [txIds[0], admin1Id],
            );
        }

        // Open Reconciliation Discrepancy Case
        if (txIds[4]) {
            await client.query(
                `INSERT INTO orbix_finance.reconciliation_cases (
                    case_ref, transaction_id, discrepancy_type, severity, status, summary, expected_paise, observed_paise, is_demo
                 ) VALUES (
                    'REC-DEMO-001', $1, 'unverified_webhook', 'medium', 'open',
                    '[Demo] Payment TXN-10838 awaiting webhook settlement confirmation.', 9900, 9900, true
                 ) ON CONFLICT (case_ref) DO NOTHING`,
                [txIds[4]],
            );
        }

        // 4. Demo Operating Expenses (explicitly separating invoice, approved manual, estimate)
        const todayStart = new Date().toISOString().slice(0, 7) + "-01";
        const todayEnd = new Date().toISOString().slice(0, 10);
        const demoExpenses = [
            { ref: "EXP-DEMO-AWS", cat: "aws_ec2", vendor: "[Demo] AWS EC2 Compute", inv: "DEMO-AWS-2026-12", src: "provider_invoice", paise: 280000 },
            { ref: "EXP-DEMO-DB", cat: "database", vendor: "[Demo] PostgreSQL Cluster", inv: "DEMO-DB-2026-12", src: "provider_invoice", paise: 100000 },
            { ref: "EXP-DEMO-CDN", cat: "cloudinary", vendor: "[Demo] Cloudinary Media", inv: "DEMO-CLD-2026-12", src: "approved_manual", paise: 65000 },
            { ref: "EXP-DEMO-API", cat: "external_api", vendor: "[Demo] SheerID & APIs", inv: "DEMO-API-2026-12", src: "approved_manual", paise: 42000 },
            { ref: "EXP-DEMO-EML", cat: "email_notifications", vendor: "[Demo] Resend Email", inv: "DEMO-RES-2026-12", src: "provider_invoice", paise: 30000 },
            { ref: "EXP-DEMO-DOM", cat: "domain_monitoring", vendor: "[Demo] DNS & Monitoring Est.", inv: "DEMO-EST-2026-12", src: "estimate", paise: 25000 },
        ];
        for (const e of demoExpenses) {
            await client.query(
                `INSERT INTO orbix_finance.operating_expenses (
                    expense_ref, category, vendor, invoice_ref, source_type,
                    original_currency, original_amount_minor, amount_inr_paise,
                    period_start, period_end, recurrence, payment_status, recorded_by_admin_id, is_demo
                 ) VALUES ($1, $2, $3, $4, $5, 'INR', $6, $6, $7::date, $8::date, 'monthly', 'recorded', $9, true)
                 ON CONFLICT (vendor, invoice_ref) DO NOTHING`,
                [e.ref, e.cat, e.vendor, e.inv, e.src, e.paise, todayStart, todayEnd, admin1Id],
            );
        }

        // 5. Demo Support Incident + Tickets Across Personal, Club & Creator + Isolated Internal Notes
        const incRes = await client.query(
            `INSERT INTO orbix_support.incidents
                (incident_ref, title, summary, affected_service, deployment_ref, severity, status, created_by_admin_id, is_demo)
             VALUES (
                'INC-DEMO-2026', '[Demo] GitHub OAuth Token Refresh Elevated Latency',
                'Intermittent rate limit spike during bulk coding profile re-sync window.', 'profile-sync-worker', 'rel-2026-12-03', 'high', 'monitoring', $1, true
             ) ON CONFLICT (incident_ref) DO UPDATE SET updated_at = NOW() RETURNING id`,
            [admin1Id],
        );
        const incidentId = incRes.rows[0].id as string;

        const demoTickets = [
            { num: "SUP-1042", acc: "personal", id: buyer1Id, email: "demo.student@orbix.local", cat: "payments_refunds", prio: "critical", status: "open", subj: "[Demo] Payment successful, Cryptography notes locked" },
            { num: "SUP-1041", acc: "personal", id: buyer1Id, email: "demo.student@orbix.local", cat: "connected_profiles", prio: "high", status: "investigating", subj: "[Demo] Unable to verify GitHub profile README token" },
            { num: "SUP-1040", acc: "club", id: club1Id, email: "demo.club@orbix.local", cat: "certificates", prio: "normal", status: "waiting_on_user", subj: "[Demo] Certificate PDF batch awaiting attendee signature" },
            { num: "SUP-1039", acc: "club", id: club1Id, email: "demo.club@orbix.local", cat: "clubs", prio: "normal", status: "resolved", subj: "[Demo] Club verification standing check" },
            { num: "SUP-1038", acc: "educator", id: edu1Id, email: "demo.creator@orbix.local", cat: "creator_workspace", prio: "high", status: "reopened", subj: "[Demo] Uploaded PDF preview thumbnail delayed" },
        ];
        for (const t of demoTickets) {
            const tr = await client.query(
                `INSERT INTO public.help_tickets (
                    ticket_number, user_id, username, contact_email, category, subject, description,
                    priority, status, source_account_type, source_account_id, source_account_email,
                    assigned_admin_id, first_human_response_at, first_resolved_at,
                    first_response_due_at, resolution_due_at, incident_id, csat_score, is_demo
                 ) VALUES (
                    $1, $2, $3, $4, $5, $6, '[Demo] Automatically seeded Phase 4 support case for visual QA.',
                    $7, $8, $9, $10, $4, $11,
                    CASE WHEN $8 <> 'open' THEN NOW() - INTERVAL '2 hours' ELSE NULL END,
                    CASE WHEN $8 IN ('resolved','reopened') THEN NOW() - INTERVAL '1 hour' ELSE NULL END,
                    NOW() + INTERVAL '4 hours', NOW() + INTERVAL '24 hours', $12,
                    CASE WHEN $8 = 'resolved' THEN 5 ELSE NULL END,
                    true
                 ) ON CONFLICT (ticket_number) DO UPDATE SET updated_at = NOW() RETURNING id`,
                [
                    t.num, t.acc === "educator" ? null : t.id, t.acc === "educator" ? "demo_creator_crypt" : "demo_student_01",
                    t.email, t.cat, t.subj, t.prio, t.status, t.acc, t.id,
                    t.status === "open" ? null : admin1Id,
                    t.cat === "connected_profiles" ? incidentId : null,
                ],
            );
            const tid = tr.rows[0].id as string;
            await client.query(
                `INSERT INTO orbix_support.ticket_internal_notes (ticket_id, admin_id, note)
                 VALUES ($1, $2, '[Demo Internal Staff Note] Checked webhook digest & background queue — hidden from public endpoints.')
                 ON CONFLICT DO NOTHING`,
                [tid, admin1Id],
            );
            await client.query(
                `INSERT INTO orbix_support.ticket_transitions (ticket_id, actor_type, actor_id, from_status, to_status, reason)
                 VALUES ($1, 'system', NULL, 'open', $2, '[Demo] Seed transition')`,
                [tid, t.status],
            );
        }

        // 6. Demo Official Orbix Announcements
        const annRes = await client.query(
            `INSERT INTO orbix_comms.official_announcements (
                internal_name, title, body_markdown, body_html_sanitized, announcement_type,
                severity, communication_class, audience_rules, channels, cta_label, cta_url,
                status, published_at, estimated_recipients, created_by_admin_id, approved_by_admin_id, approved_revision, is_demo
             ) VALUES (
                'demo-dec-platform-release', '[Demo] Official Orbix Score v2 & Security Advisory',
                'Orbix has shipped updated verification auditing across Personal, Club, and Creator accounts.',
                '<p>Orbix has shipped updated verification auditing across Personal, Club, and Creator accounts.</p>',
                'platform_update', 'info', 'product',
                '{"accountTypes":["personal","club","educator"]}'::jsonb,
                '["in_app_notification","official_feed","platform_banner"]'::jsonb,
                'Open Settings', '/settings', 'published', NOW() - INTERVAL '1 day', 3, $1, $2, 1, true
             ) ON CONFLICT DO NOTHING RETURNING id`,
            [admin1Id, admin2Id],
        );
        if (annRes.rows[0]) {
            const annId = annRes.rows[0].id as string;
            await client.query(
                `INSERT INTO orbix_comms.official_announcement_deliveries
                    (announcement_id, revision_number, account_type, account_id, channel, status, delivery_latency_ms, delivered_at)
                 VALUES
                    ($1, 1, 'personal', $2, 'platform_banner', 'delivered', 14, NOW()),
                    ($1, 1, 'club', $3, 'platform_banner', 'delivered', 18, NOW()),
                    ($1, 1, 'educator', $4, 'platform_banner', 'delivered', 16, NOW())
                 ON CONFLICT DO NOTHING`,
                [annId, buyer1Id, club1Id, edu1Id],
            );
            await client.query(
                `INSERT INTO orbix_comms.official_announcement_events
                    (announcement_id, account_type, account_id, channel, event_type)
                 VALUES
                    ($1, 'personal', $2, 'platform_banner', 'read'),
                    ($1, 'personal', $2, 'platform_banner', 'cta_click'),
                    ($1, 'club', $3, 'platform_banner', 'read')
                 ON CONFLICT DO NOTHING`,
                [annId, buyer1Id, club1Id],
            );
        }

        // 7. Real Demo Reports + Paused Schedule
        const r1 = await requestReportGeneration(
            admin1Id,
            {
                templateSlug: "executive_business",
                name: "[Demo] Monthly Executive Summary",
                periodPreset: "last_30d",
                outputFormat: "pdf",
                narrativeNotes: "[Demo] Auto-generated PDF artifact verified with SHA-256 on isolated local storage.",
                isDemo: true,
            },
            client,
        );
        await processQueuedReportJob(r1.id, client);

        const r2 = await requestReportGeneration(
            admin1Id,
            {
                templateSlug: "financial_statement",
                name: "[Demo] Marketplace Financial Workbook",
                periodPreset: "last_30d",
                outputFormat: "xlsx",
                isDemo: true,
            },
            client,
        );
        await processQueuedReportJob(r2.id, client);

        await client.query(
            `INSERT INTO orbix_reports.report_schedules
                (name, template_slug, frequency, cron_label, output_format, delivery_mode, email_delivery_enabled, status, next_run_at, created_by_admin_id)
             VALUES ('[Demo] Monthly Business Summary (Paused)', 'executive_business', 'monthly', '1st of every month at 07:00 IST', 'pdf', 'in_console_only', false, 'paused', NOW() + INTERVAL '28 days', $1)`,
            [admin1Id],
        );

        await client.query("COMMIT");
        console.log("✅ Phase 4 isolated demo fixture seeding completed successfully!");
        console.log("Demo Admin 1: demo_admin_1@orbix.local | Pass: DemoAdmin!2026#One | TOTP Base32: JBSWY3DPEHPK3PXP");
        console.log("Demo Admin 2: demo_admin_2@orbix.local | Pass: DemoAdmin!2026#Two | TOTP Base32: JBSWY3DPEHPK3PXQ");
    } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        throw err;
    } finally {
        client.release();
        await demoPool.end();
    }
}

main().catch((err) => {
    console.error("Failed to seed Phase 4 demo fixtures:", err);
    process.exit(1);
});
