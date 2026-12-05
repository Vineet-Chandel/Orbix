# Environment Variables, `/etc/orbix/` Storage & GHCR Token Rotation

All production runtime secrets live on the EC2 host exclusively inside **`/etc/orbix/`** (`chown root:root`, directory `0700`, files `0600`). They are **never** baked into Docker images or committed to Git.

Templates in repository:
- [`infrastructure/env/production.env.example`](../../infrastructure/env/production.env.example)
- [`infrastructure/env/staging.env.example`](../../infrastructure/env/staging.env.example)
- [`infrastructure/env/monitoring.env.example`](../../infrastructure/env/monitoring.env.example)
- [`infrastructure/env/ghcr.token.example`](../../infrastructure/env/ghcr.token.example)

---

## 1. Secret Storage Layout on EC2 (`/etc/orbix/`)

| File on EC2 | Permissions | Purpose |
| :--- | :--- | :--- |
| `/etc/orbix/production.env` | `root:root` `0600` | Production DB, Redis, Auth, Admin, Razorpay Live, Cloudinary, OAuth, Resend secrets. Passed via Compose `env_file`. |
| `/etc/orbix/ghcr.token` | `root:root` `0600` | Read-only GitHub PAT (`read:packages` scope ONLY) used by `ghcr-login.sh` before `docker compose pull`. |
| `/etc/orbix/monitoring.env` | `root:root` `0600` | Optional Grafana Cloud `METRICS_BEARER_TOKEN` + `GRAFANA_CLOUD_*` credentials enabling `orbix-prod-alloy`. |

---

## 2. Exact Verified Environment Variable Catalog

### A. Build-Time Public Frontend Variables (Non-Secret)
Passed only during `Frontend/Dockerfile` build (`orbix-web`):
- `VITE_API_BASE_URL=/api` (relative `/api` works seamlessly across `theorbix.world`, `www.theorbix.world`, and `admin.theorbix.world` same-origin Nginx proxies)
- `SITE_URL=https://theorbix.world`
- `SEO_INDEXING_ENABLED=true` (`false` in staging)

### B. Core Application & SSR (`orbix-backend` & `orbix-web`)
- `NODE_ENV=production`, `TARGET_ENV=production`, `APP_ENV=production`
- `PORT=3000` (backend loopback `127.0.0.1:3000`), `WEB_HOST=0.0.0.0`, `WEB_PORT=4173` (web loopback `127.0.0.1:4173`)
- `ALLOW_NON_LOCAL_DB=true`, `DB_MIGRATE_ON_STARTUP=false`, `DB_SCHEMA_SYNC_ON_STARTUP=false`, `SERVE_FRONTEND=false`
- `FRONTEND_URL=https://theorbix.world`, `SITE_URL=https://theorbix.world`, `APP_BASE_URL=https://theorbix.world`
- `CORS_ALLOWED_ORIGINS=https://theorbix.world,https://www.theorbix.world` *(checked by `Backend/src/middlewares/cors.middleware.ts`)*
- `COOKIE_DOMAIN=.theorbix.world` *(user cookies only — admin `__Host-` cookies intentionally omit Domain)*
- `SEO_ENFORCE_CANONICAL_HOST=true`, `SEO_CANONICAL_HOST=theorbix.world`, `SEO_INDEXING_ENABLED=true`

### C. External Supabase PostgreSQL & Pool Budget
- `DATABASE_URL`: `postgresql://postgres.<project-ref>:<url-encoded-password>@aws-0-eu-north-1.pooler.supabase.com:6543/postgres`
- `DB_SSL=true`, `DB_SSL_REJECT_UNAUTHORIZED=true`
- `DB_POOL_MAX=16` (Backend API) + `4` (`compose.production.yaml` sets `DB_POOL_MAX=4` for Web SSR) + `5` transient (`migrate`).

### D. Split Redis Credentials
- `REDIS_CACHE_PASSWORD`, `REDIS_DURABLE_PASSWORD` (`openssl rand -hex 24` each)
- `REDIS_CACHE_URL=redis://:<cache-pw>@redis-cache:6379`
- `REDIS_QUEUE_URL=redis://:<durable-pw>@redis-durable:6379`
- `REDIS_RATELIMIT_URL=redis://:<durable-pw>@redis-durable:6379`
- `REDIS_URL=redis://:<cache-pw>@redis-cache:6379` *(checked by `dependencyHealthService.ts` readiness flag)*

### E. User & Isolated Admin Cryptographic Keys
Generate each cleanly via `openssl rand -hex 32`:
- `JWT_SECRET`, `COOKIE_SECRET`, `CSRF_SECRET` *(checked via `requireServerSecret` -> minimum 32 chars, no placeholder words)*
- **`ADMIN_ALLOWED_ORIGIN`** *(singular!)* = `https://admin.theorbix.world`
- `ADMIN_TRUSTED_PROXIES=127.0.0.1,::1,172.28.0.1` *(loopback + `orbix-edge` Docker bridge gateway used by Host Nginx)*
- `ADMIN_PASSWORD_PEPPER` (64 hex chars)
- `ADMIN_CSRF_SECRET` (64 hex chars)
- `ADMIN_MFA_ENCRYPTION_KEY` (64 hex chars = 32 raw bytes, OR 44-char base64)
- `ADMIN_MFA_KEY_VERSION=1` and optional `ADMIN_MFA_PREVIOUS_ENCRYPTION_KEY` for zero-downtime key rotation
- `ORBIX_STAFF_EMAILS` (optional CSV controlling `requireOperationsAdmin` access to `/api/admin/email/*`)

### F. External Providers, Scanner & Monitoring
- `NOTES_CLAMD_HOST=clamav`, `NOTES_CLAMD_PORT=3310`, `NOTES_SCAN_FAIL_CLOSED=true`
- `RAZORPAY_KEY_ID` (`rzp_live_...` prod / `rzp_test_...` staging), `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`
- `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`
- `EMAIL_PROVIDER=resend`, `EMAIL_FROM`, `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`
- `GOOGLE_CLIENT_ID/SECRET/CALLBACK_URL`, `GITHUB_CLIENT_ID/SECRET/CALLBACK_URL`
- `METRICS_BEARER_TOKEN` (`openssl rand -hex 24`) + optional `GRAFANA_CLOUD_*`

---

## 3. Read-Only GHCR Authentication Token & Rotation Procedure

Production EC2 uses a **dedicated read-only Personal Access Token** stored solely in `/etc/orbix/ghcr.token` (`chmod 0600 root:root`). Never use a token with `write:packages`, `repo` admin, or workflow scopes on the EC2 server.

### Creating `/etc/orbix/ghcr.token`
1. In GitHub: **Settings -> Developer settings -> Personal access tokens -> Tokens (classic)** *(or Fine-grained PAT scoped to account/repository packages)* -> grant **ONLY `read:packages`**, expiration **90 days**.
2. On EC2 (as root):
   ```bash
   sudo install -d -m 0700 -o root -g root /etc/orbix
   sudo sh -c 'umask 077 && cat > /etc/orbix/ghcr.token'
   # Paste ONLY the token on one line, then Ctrl+D
   sudo chmod 0600 /etc/orbix/ghcr.token
   sudo /opt/orbix/runtime/infrastructure/scripts/ghcr-login.sh
   ```

### Zero-Downtime Rotation (Every <= 90 Days)
1. Generate new read-only `read:packages` PAT in GitHub (keep old PAT active briefly until verified).
2. Update `/etc/orbix/ghcr.token` atomically on EC2 (`chmod 0600`).
3. Verify immediately without touching running containers: `sudo /opt/orbix/runtime/infrastructure/scripts/ghcr-login.sh`.
4. Revoke old PAT in GitHub Settings.

---

## 4. Secret Rotation Impact Matrix

| Rotated Secret | User / Admin Impact | Required Action |
| :--- | :--- | :--- |
| **`JWT_SECRET` / `COOKIE_SECRET`** | Active end-user sessions re-authenticate. | Update `/etc/orbix/production.env` -> `docker compose ... up -d backend web`. |
| **`ADMIN_PASSWORD_PEPPER`** | Breaks verification of existing admin passwords. | Update env + immediately run `docker exec -it orbix-prod-backend npm run admin:reset-password` & `admin:revoke-sessions`. |
| **`ADMIN_MFA_ENCRYPTION_KEY`** | Zero-downtime rotation supported if `ADMIN_MFA_KEY_VERSION` increments! | Set `ADMIN_MFA_PREVIOUS_ENCRYPTION_KEY=<old>`, `ADMIN_MFA_ENCRYPTION_KEY=<new>`, bump `ADMIN_MFA_KEY_VERSION=2`. Without keeping previous key, run `admin:reset-mfa`. |
| **`REDIS_*_PASSWORD`** | Brief Redis reconnect. | Recreate `redis-cache`, `redis-durable`, `backend` together via `deploy.sh`. |

### PostgreSQL TLS trust (production and staging)

The API, Web SSR, migration runner and release preflight use the same verified
node-postgres TLS policy. In `/etc/orbix/production.env` set:

```dotenv
DB_SSL=true
DB_SSL_REJECT_UNAUTHORIZED=true
DB_SSL_CA_PATH=/etc/ssl/orbix/supabase-ca.crt
```

The production host must have the official CA downloaded from the Supabase
project's trusted connection settings at `/etc/orbix/supabase-ca.crt`. Keep it
root-owned and readable by container UID 10001 (mode 0644 is appropriate for a
public CA certificate). Compose mounts the file read-only, never creates a
missing bind source, and passes only the three TLS settings to Web SSR.
Do not put private keys in this file or embed it in an image.

Prefer a database URL without SSL query parameters. The resolver removes SSL
query parameters (including `sslmode`, `sslrootcert`, and `uselibpqcompat`)
before handing the URL to pg, retaining the explicit CA and hostname checks.
Production/staging refuse disabled verification, missing/unreadable/malformed
or expired CA bundles. Local loopback development does not require a CA.

Staging uses its own trusted CA at `/etc/orbix/staging-db-ca.crt`, mounted as
`/etc/ssl/orbix/staging-db-ca.crt`. Its independent hostname, database identity
and credentials remain mandatory. The staging PostgreSQL server certificate
must match its configured hostname; do not reuse the production CA merely to
make staging connect.
