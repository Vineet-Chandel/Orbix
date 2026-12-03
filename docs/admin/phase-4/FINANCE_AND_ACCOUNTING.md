# Finance, Double-Entry Ledger & Razorpay Integration Policy

## Monetary Precision & Policy Snapshots

- All monetary computations execute exclusively in **integer INR paise** using `BigInt` half-to-even (banker's) rounding in [`shared/adminBusiness/pricing.ts`](file:///Users/vineetchandel/Developer/SAAS/Orbix/shared/adminBusiness/pricing.ts) (`mulBpsHalfEven`, `computeMonetarySnapshot`).
- Each marketplace purchase snapshots its active pricing policy (`pricing_policies`) at transaction time so future policy updates never rewrite historical balances or creator earnings.
- **Policy Honesty:** Until a commercial commission policy is explicitly ratified, the platform's default active policy is `unconfigured-v1` (`configured = false`), recording `0` platform commission instead of fabricating percentages.

## Razorpay Capability Verification

Orbix currently integrates directly with Razorpay REST API (`/v1/orders`, `/v1/payments/:id`, `/v1/orders/:id/payments`) using `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` in [`notePaymentProvider.ts`](file:///Users/vineetchandel/Developer/SAAS/Orbix/Backend/src/services/educators/notePaymentProvider.ts).

- **Razorpay Route / RazorpayX:** Not enabled or configured on the current Orbix account. The `Settlements` and `Disputes` views display verified read-only synced gateway data and never forge manual settlements or payout transfers.
- **Webhook Idempotency:** Razorpay webhooks deduplicate strictly using `x-razorpay-event-id` (with SHA-256 fallback) in `orbix_finance.payment_webhook_events`, logging `payment.failed` attempts and syncing captures into `financial_transactions` + balanced ledger entries.
- **Prohibited Anti-Patterns Enforced:** No generic "Mark as Paid" button, no direct balance editing, and no hard transaction deletion exist anywhere in the codebase.

## Double-Entry Immutable Ledger (`orbix_finance`)

Database triggers in [`111_admin_phase4_finance.sql`](file:///Users/vineetchandel/Developer/SAAS/Orbix/Backend/src/database/migrations/111_admin_phase4_finance.sql) enforce:
1. **Append-only immutability** on `ledger_journal_entries` and `ledger_postings` (`UPDATE` and `DELETE` raise exceptions).
2. **Deferrable balance constraint** ensuring `SUM(debits) = SUM(credits)` on every committed journal entry.
3. Reversals always insert offsetting negative/reversed journal entries linked via `reverses_entry_id`.

## Four-Eyes Refund Control & Operating Expenses

- Refund approval enforces PostgreSQL `CHECK (approved_by_admin_id IS DISTINCT FROM requested_by_admin_id)` plus backend service enforcement (`decideRefundCase`) and password + 6-digit TOTP MFA confirmation (`issueOperationProof`).
- Actual provider refund submission requires both peer approval, MFA proof (`submit_refund`), and `RAZORPAY_REFUNDS_ENABLED=true`.
- Infrastructure & operating expenses explicitly separate **`provider_invoice`**, **`approved_manual`**, and **`estimate`** records, support USD-to-INR conversion via recorded `exchange_rates`, and log billing revisions via append-only `expense_adjustments`.
