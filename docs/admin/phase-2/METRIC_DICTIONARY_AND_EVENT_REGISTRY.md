# Orbix Admin Panel — Metric Dictionary & Event Registry

Source of truth files:
- Contracts & formatting: `shared/adminAnalytics/contracts.ts`
- Metric Dictionary (`v2.0.0`): `shared/adminAnalytics/metricRegistry.ts`
- Canonical Event Taxonomy & PII rules: `shared/adminAnalytics/eventTaxonomy.ts`

## 1. Calculation & Honesty Standards

1. **Zero-Denominator Delta Protection (`computePeriodDelta`):**
   - If `previous === 0` and `current === 0`: displays `0.0%` (`zeroBaseline: true`).
   - If `previous === 0` and `current > 0`: displays `"New from 0"` (`percentDelta: null`) instead of fabricated infinite or `100%` spikes.
   - If historical comparison is unavailable (`previous === null`): displays `"No baseline"` or `"Live"`.
2. **Cohort Maturity Censoring:**
   - Weekly retention cells whose `(cohortWeek + (offset + 1) * 7 days) > now` return `null` and render blank rather than falsely displaying `0%`.
3. **Currency Integrity:**
   - Marketplace pricing and captures are stored in integer `price_paise` and formatted cleanly into INR (`formatPaiseToInr`). No platform take rate or Razorpay deduction is synthesized because commission tables do not exist in schema.
4. **Online Users Definition:**
   - `MAX(DISTINCT active non-revoked user_sessions with last_active_at >= NOW() - 5 minutes, DISTINCT anonymized client_rum visitors in trailing 2 minutes)`, excluding admin polling and `/health`.
5. **Spreadsheet Export Safety:**
   - CSV cells neutralize Excel/Sheets formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`) via `escapeCsvCell()`, and every CSV/JSON export is recorded in `orbix_admin.admin_audit_logs` as `admin.analytics.exported`.

---

## 2. Telemetry Security & PII Sanitization

- **Public Client RUM (`POST /api/telemetry/events` & `/vitals`):**
  - Strictly constrained to `ALLOWED_CLIENT_RUM_EVENTS`: `rum.page.viewed`, `rum.web_vitals`, `rum.client_error`.
  - Any spoofed business/payment/auth event (`payment.razorpay.captured`, `auth.user.signup`, etc.) is rejected and counted in `orbix_analytics.ingestion_quality_log`.
  - `/admin` and `/admin/*` paths are excluded client-side (`Frontend/src/telemetry/publicRumClient.ts`) and rejected server-side (`admin_route_excluded`).
  - Route paths normalize UUIDs, hex tokens, email patterns, and query strings out before storage.
- **Metadata Allowlisting (`sanitizeAnalyticsMetadata`):**
  - Strips any key matching `PROHIBITED_METADATA_KEY_REGEX` (`email`, `phone`, `password`, `secret`, `token`, `jwt`, `otp`, `cookie`, `authorization`, `csrf`, `address`, `roll_number`, `ip_address`, `answers`, etc.) and scrubs embedded email patterns before insertion.
