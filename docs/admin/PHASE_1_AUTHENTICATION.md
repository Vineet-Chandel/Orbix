# Orbix Administration Console — Phase 1: Secure Administrator Identity, Authentication & Onboarding

## 1. Overview & Strict Phase 1 Scope

Phase 1 establishes an isolated, production-oriented administrative authentication and onboarding security boundary for Orbix (`https://orbix.world/admin/signin` and `/admin`).

Only foundational identity, credential verification, mandatory TOTP MFA, first-login onboarding, independent session management, CLI operator tooling, audit logging, and a minimal protected landing page (`/admin`) are implemented in Phase 1. No analytics, user/club/creator management, role hierarchies, or business admin modules are included.

---

## 2. Privilege Model & Complete Identity Isolation

- **Single equal privilege:** Every active, verified administrator account in `orbix_admin.admin_accounts` possesses equal supreme administrative privilege. There is no role hierarchy, no Super Admin vs Normal Admin tier, no `roles` table, and no permission-mapping table.
- **No public identity linkage:** Administrative identities are completely separate from Orbix Personal, Club, and Creator accounts (`public.users`, clubs, educators).
  - An administrator may use the exact same email address as a Personal, Club, or Creator account; credentials, password hashes, MFA enrollment, sessions, cookies, and authentication middleware remain strictly isolated.
  - Public middleware (`authenticate` in `Backend/src/middlewares/auth.middleware.ts`) ignores admin cookies; admin middleware (`requireAdminAuthentication` in `Backend/src/middlewares/adminAuth.middleware.ts`) ignores public `Authorization: Bearer` headers and public cookies (`token`, `refreshToken`).
  - Public email allowlists (`ORBIX_STAFF_EMAILS`, `ORBIX_REVIEWER_EMAILS`) and `users.staff_role` never grant access to `/api/admin/auth/*` or `requireAdminAuthentication` endpoints.
- **Database isolation disclosure:** All Phase 1 tables live in a dedicated PostgreSQL schema (`orbix_admin`) created by `Backend/src/database/migrations/106_admin_identity_and_onboarding.sql`, with zero foreign keys referencing `public.*` tables and `REVOKE ALL` from `PUBLIC` (and `anon`, `authenticated` where defined). Because Orbix currently connects via one PostgreSQL database instance, this represents **logical and privilege isolation within a shared PostgreSQL cluster**, not separate physical database hardware.

---

## 3. Database Architecture (`106_admin_identity_and_onboarding.sql`)

| Table | Purpose | Key Guarantees |
| --- | --- | --- |
| `orbix_admin.admin_accounts` | Administrator credentials and activation state | UUID PK; unique case-insensitive `normalized_email` & `normalized_username` (preserving Gmail dots & `+` aliases); `must_change_password`; `credentials_invalidated_at`; `disabled_at`. |
| `orbix_admin.admin_sessions` | Server-side opaque session records | SHA-256 `token_hash` (256-bit CSPRNG token never stored raw); `last_activity_at` (15m idle); `expires_at` (8h absolute); `revoked_at` & `revocation_reason`. |
| `orbix_admin.admin_mfa` | Mandatory TOTP secret & replay protection | AES-256-GCM ciphertext (`encrypted_secret`, `key_version`); `is_enrolled`; atomic monotonic `last_accepted_step` prevents TOTP code replay. |
| `orbix_admin.admin_mfa_recovery_codes` | Single-use backup recovery codes | 10 Argon2id-hashed random codes per enrollment batch; consumed atomically (`used_at`) inside transaction (`FOR UPDATE`). |
| `orbix_admin.admin_auth_challenges` | Short-lived onboarding/MFA challenges | 5-minute TTL; single-purpose (`password_change_required`, `mfa_enroll_required`, `mfa_verify_required`, `mfa_reenroll_required`, `recovery_ack_required`); atomically consumed. |
| `orbix_admin.admin_audit_logs` | Security event ledger | Append-only DB trigger (`BEFORE UPDATE OR DELETE` raises exception); sanitized JSONB metadata stripped of secrets/tokens/codes. |

**Audit log retention policy:** `orbix_admin.admin_audit_logs` is append-only and never auto-pruned by Phase 1 workers (retain for at least 365 days in active storage / exported cold archive per compliance requirements). Session/challenge cleanup (`adminSessionCleanupWorker.ts`) prunes only expired/revoked `admin_sessions` older than 24 hours and consumed/expired `admin_auth_challenges` older than 1 hour.

---

## 4. Cryptography, Password Policy & MFA Lifecycle

- **Password hashing:** Argon2id via `argon2` (`memoryCost: 65536` KiB / 64 MiB, `timeCost: 3`, `parallelism: 1`, automatic unique CSPRNG salt), automatic parameter rehash on sign-in, and dummy Argon2id verification on nonexistent/disabled accounts to minimize timing enumeration.
- **Password policy:** Minimum 15 characters, supports passphrases up to 256 characters with spaces and Unicode without truncation, offline weak/compromised passphrase rejection (zero external calls).
- **TOTP MFA (`otpauth` + `qrcode`):**
  - 160-bit CSPRNG secret (`RFC 6238`), 6-digit SHA1 codes, 30s period, narrow `±1` step validation window.
  - Encrypted at rest with **AES-256-GCM** bound via AAD to `orbix-admin-mfa:v<keyVersion>:<adminId>`.
  - **Key rotation:** Increment `ADMIN_MFA_KEY_VERSION` (e.g., `2`), supply the new 32-byte key in `ADMIN_MFA_ENCRYPTION_KEY`, and set `ADMIN_MFA_PREVIOUS_ENCRYPTION_KEY` (or `ADMIN_MFA_ENCRYPTION_KEYS_JSON`). Legacy secrets decrypt under their stored `key_version` and transparently re-encrypt to the current version upon verification.
  - **Mandatory onboarding sequence:** CLI provision -> `/admin/signin` -> `change-initial-password` -> `mfa/setup` (QR + manual key) -> `mfa/confirm` -> one-time display of 10 recovery codes -> explicit `mfa/acknowledge-recovery` confirmation -> `admin_sessions` issued -> `/admin`.
  - **Recovery:** Using a one-time recovery code (`POST /api/admin/auth/mfa/recovery`) atomically consumes the code, clears MFA enrollment, invalidates sessions, and mandates fresh authenticator re-enrollment before access resumes.

---

## 5. Session Lifecycle, Cookies, CSRF & Rate Limiting

- **Production cookies (when `NODE_ENV=production`):**
  - `__Host-orbix_admin_session` (`HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/`, no `Domain`)
  - `__Host-orbix_admin_challenge` (`HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/`, no `Domain`)
  - `__Host-orbix_admin_csrf` (`HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/`, no `Domain`)
  - Outside production (`NODE_ENV !== production`), explicit dev-only cookie names (`orbix_admin_session`, `orbix_admin_challenge`, `orbix_admin_csrf`) omit `Secure` for HTTP localhost development only.
- **Timeouts:**
  - Authentication challenge lifetime: `300s` (5 minutes).
  - Idle session timeout: `900s` (15 minutes). **`GET /api/admin/auth/session` does not update `last_activity_at`**, preventing polling/heartbeat requests from extending idle sessions indefinitely.
  - Absolute session lifetime: `28800s` (8 hours).
- **CSRF & Origin validation:** Every state-changing `/api/admin/auth/*` request requires:
  1. Validated HTTPS origin matching `ADMIN_ALLOWED_ORIGIN` (plus `Sec-Fetch-Site !== cross-site`).
  2. `Content-Type: application/json`.
  3. Timing-safe match between `HttpOnly` CSRF cookie and `X-Admin-CSRF-Token` header verified against `ADMIN_CSRF_SECRET` / HKDF key.
- **Distributed Rate Limiting:** Dedicated Redis prefix `orbix:admin_auth:rl:*` enforcing IP, normalized identifier (with progressive cooldown), challenge, account, MFA/recovery, and global traffic bounds. `resolveTrustedClientIp` ignores spoofable `X-Forwarded-For` headers unless originating from trusted proxy hops. **Fail-closed in production:** when Redis is unavailable in production (`NODE_ENV=production`), admin auth returns `503` instead of falling back to local memory.

---

## 6. API Endpoints & Frontend Routes

### Backend Namespace (`/api/admin/auth`, mounted in `Backend/src/index.ts`)
- `GET  /api/admin/auth/csrf` — Issues HMAC-signed CSRF token and sets HttpOnly CSRF cookie.
- `GET  /api/admin/auth/session` — Read-only session/pending-challenge status check (`touchIdle: false`).
- `POST /api/admin/auth/signin` — Verifies email/username + Argon2id password; issues restricted challenge only.
- `POST /api/admin/auth/change-initial-password` — First-login password rotation; advances challenge to MFA setup.
- `POST /api/admin/auth/mfa/setup` — Generates/displays QR code and manual TOTP key during unconfirmed enrollment.
- `POST /api/admin/auth/mfa/confirm` — Verifies TOTP enrollment code and returns 10 recovery codes once.
- `POST /api/admin/auth/mfa/acknowledge-recovery` — Requires explicit checkbox confirmation before creating the first full admin session.
- `POST /api/admin/auth/mfa/verify` — Verifies TOTP with atomic replay protection; rotates into fresh session.
- `POST /api/admin/auth/mfa/recovery` — Consumes single-use recovery code; revokes sessions and forces MFA re-enrollment.
- `POST /api/admin/auth/signout` — Protected logout (`requireAdminAuthentication`); revokes server session and clears admin cookies only.
- Any undeclared path under `/api/admin/*` denies by default via `requireAdminAuthentication`.

### Frontend Routes (`Frontend/src/App.tsx` + `shared/seo/appRoutes.ts`)
- `/admin/signin` — Minimal dark Administration Console sign-in UI (no signup, social login, or password-reset links).
- `/admin/onboarding/change-password` — Guarded initial password rotation page.
- `/admin/onboarding/setup-mfa` — Guarded QR setup + one-time recovery code acknowledgement page.
- `/admin/verify` — Guarded TOTP verification / recovery code entry page.
- `/admin` — Protected minimal Administration Console landing page (Orbix branding, administrator identity, session summary, sign-out button; BFCache `pageshow` revalidation).

All `/admin*` HTML & API routes emit `X-Robots-Tag: noindex, nofollow`, `X-Frame-Options: DENY`, `Content-Security-Policy: frame-ancestors 'none'...`, `Cache-Control: no-store...`, `Referrer-Policy: no-referrer`, and `Cross-Origin-Opener-Policy: same-origin`.

---

## 7. Environment Variables & Secret Generation

Generate 32-byte cryptographically random keys outside Git:

```bash
openssl rand -hex 32
```

Required production variables in `Backend/.env` (see `Backend/.env.example`):

- `ADMIN_MFA_ENCRYPTION_KEY`: **Mandatory in production.** 64-char hex or 32-byte base64 AES-256-GCM key.
- `ADMIN_ALLOWED_ORIGIN`: **Mandatory in production.** HTTPS origin allowlist (e.g., `https://orbix.world` or `https://orbix.world,https://www.orbix.world`).
- `ADMIN_MFA_KEY_VERSION`: Active key version integer (default `1`).
- `ADMIN_MFA_PREVIOUS_ENCRYPTION_KEY` / `ADMIN_MFA_ENCRYPTION_KEYS_JSON`: Optional prior decryption keys for zero-downtime key rotation.
- `ADMIN_CSRF_SECRET`: Optional dedicated 32+ char CSRF signing secret (otherwise domain-separated via HKDF from `ADMIN_MFA_ENCRYPTION_KEY`).
- `ADMIN_SESSION_IDLE_TIMEOUT_SECONDS`: Default `900` (15m).
- `ADMIN_SESSION_ABSOLUTE_TIMEOUT_SECONDS`: Default `28800` (8h).
- `ADMIN_AUTH_CHALLENGE_TTL_SECONDS`: Default `300` (5m).
- `ADMIN_AUTH_MAX_ATTEMPTS`: Default `5`.
- `ADMIN_AUTH_RATE_LIMIT_WINDOW_SECONDS`: Default `900` (15m).
- `ADMIN_MFA_MAX_ATTEMPTS`: Default `5`.
- `ADMIN_TRUSTED_PROXIES`: Optional comma-separated reverse-proxy IPs when operating multi-hop proxies.

Backend startup (`Backend/src/index.ts`) calls `validateAdminProductionConfig()` in `NODE_ENV=production` and aborts cleanly if `ADMIN_MFA_ENCRYPTION_KEY` or `ADMIN_ALLOWED_ORIGIN` is missing or weak.

---

## 8. Operator CLI Commands (Provisioning, Recovery & Deactivation)

All CLI commands prohibit plaintext password flags (`--password`, `-p`, etc.) and prompt securely with masked terminal input (`•`).

Run from `Backend/`:

```bash
# Provision a new administrator (sets is_active=true, must_change_password=true)
npm run admin:create

# List administrator accounts and onboarding status (no hashes/secrets printed)
npm run admin:list

# Controlled password reset (revokes active sessions & forces rotation on next login)
npm run admin:reset-password -- --identifier admin@orbix.world

# Controlled MFA reset (revokes active sessions & forces authenticator re-enrollment)
npm run admin:reset-mfa -- --identifier admin@orbix.world

# Deactivate / reactivate administrator account
npm run admin:disable -- --identifier admin@orbix.world
npm run admin:enable -- --identifier admin@orbix.world

# Revoke active sessions (single admin or all administrators)
npm run admin:revoke-sessions -- --identifier admin@orbix.world
npm run admin:revoke-sessions -- --all
```

### Executing via PM2 or Docker in Production
- **Bare-metal / PM2 host (SSH into deployment directory):**
  ```bash
  cd /path/to/Orbix/Backend && NODE_ENV=production npm run admin:create
  ```
- **Docker container (`backend` service):**
  ```bash
  docker compose exec -it backend npm run admin:create
  ```
  Always pass `-it` so the terminal TTY raw-mode password mask stays active without echoing keystrokes.

---

## 9. Production Deployment, Reverse Proxy & Optional Network Hardening

1. **Apply migration:** Ensure `Backend/src/database/migrations/106_admin_identity_and_onboarding.sql` runs via release/startup migration (`npm --prefix Backend run migrate:institutions` or `DB_MIGRATE_ON_STARTUP=true`).
2. **Build Frontend + SSR bundle & Backend:**
   ```bash
   npm --prefix Frontend run build
   ```
3. **Nginx / Reverse Proxy Requirements:**
   - Terminate TLS at the edge (`https://orbix.world`) and forward `X-Forwarded-Proto: https` and `X-Forwarded-For` alongside `Host`.
   - Proxy `/api/*` directly to the Node backend (`127.0.0.1:3000`).
   - Route SPA navigation paths (`/admin`, `/admin/signin`, `/admin/onboarding/*`, `/admin/verify`) either to Express when `SERVE_FRONTEND=true` (recommended so response headers set `X-Frame-Options: DENY`, `X-Robots-Tag: noindex, nofollow`, `Cache-Control: no-store`, and CSP `frame-ancestors 'none'`) or ensure Nginx `try_files $uri /index.html` applies equivalent security headers on `/admin*` locations so direct refresh on `/admin/signin` and `/admin` succeeds cleanly.
   - Keep PostgreSQL (`5432`) and Redis (`6379`) strictly bound to private VPC/loopback interfaces.
4. **Optional Network-Level Restrictions (Operational Recommendation):**
   - When operating with 4–5 fixed administrators, you can layer VPN/WireGuard egress IPs, Nginx `allow <vpn-cidr>; deny all;` on `/admin*` and `/api/admin/auth/*`, or an Identity-Aware Proxy (e.g., Cloudflare Access / Tailscale Serve) in front of Nginx. Do not enable IP blocking without verifying operator recovery IPs first.

---

## 10. Verification Commands & Rollback Considerations

- **Run Admin security suite:** `cd Backend && npm run test:admin`
- **Run Frontend admin UI tests:** `cd Frontend && TSX_TSCONFIG_PATH=tsconfig.app.json node --import ../Backend/node_modules/tsx/dist/loader.mjs --test src/admin/AdminAuthFlows.test.tsx`
- **Run Frontend build & typecheck:** `npm --prefix Frontend run build`
- **Rollback considerations:**
  - Application rollback: revert router mount `/admin/auth` in `Backend/src/index.ts` and `/admin*` routes in `Frontend/src/App.tsx`; public Orbix authentication (`Personal`, `Club`, `Creator`) has zero code/schema coupling and continues uninterrupted.
  - Database rollback: `106_admin_identity_and_onboarding.sql` is purely additive (`orbix_admin` schema only); leave archived audit logs intact or back up `orbix_admin` before any destructive `DROP SCHEMA`.
