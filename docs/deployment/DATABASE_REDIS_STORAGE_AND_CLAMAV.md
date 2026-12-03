# External Database, Split Redis, Filesystem Storage & ClamAV Guide

## 1. External Supabase PostgreSQL & Controlled Migrations

1. **External & Preserved**: Supabase PostgreSQL stays external; erasing the EC2 root volume touches **zero** database records.
2. **Startup DDL Disabled**: Both `orbix-backend` and `orbix-web` run with `DB_MIGRATE_ON_STARTUP=false` and `DB_SCHEMA_SYNC_ON_STARTUP=false`.
3. **One-Time `--profile migrate` Runner**:
   - Executes `node --import tsx src/database/run_migration.ts --startup --target=production --confirm` with transactional `pg_advisory_xact_lock`.
   - Repository dry-run verified 117 SQL files (`001`–`114`, noting legacy duplicate prefixes `020, 030, 031, 061` and missing `018`, with startup-managed sequence `071`–`114`). Never rename already-applied migration filenames.
4. **Connection Pool Budget**: `16` (`backend`) + `4` (`web`) + `5` (transient `migrate`) = max ~20 steady-state / 25 transient connections.
5. **Expand / Contract Rollback Safety**: `rollback.sh` reverts containers ONLY and never runs destructive SQL down-migrations. Keep schema changes additive (`ADD COLUMN ... NULL`, `CREATE TABLE IF NOT EXISTS`) across release `N-1` and `N`.

---

## 2. Split Redis & Empty Cold-Start Behavior

| Service | Policy & Persistence | Contents |
| :--- | :--- | :--- |
| **`redis-cache`** (`192M` cap, `--maxmemory 128mb`) | `allkeys-lru`, ephemeral tmpfs (`no save`) | Public read-through caches (`/explore`, public profiles/events). |
| **`redis-durable`** (`192M` cap, `--maxmemory 128mb`) | `noeviction` + `appendonly yes` (`orbix_redis_durable_data` volume) | BullMQ queues (`orbix-email-*`, `workspace-*`), OAuth states, fail-closed admin rate limiters (`orbix:admin_auth:rl:*`). |

**Cold-Start Impact on Reset EC2 (Empty Redis)**:
- User sessions & Admin sessions stay valid (stored in Supabase PostgreSQL).
- Unsent email jobs re-queue automatically via `emailOutboxDispatcher` polling PostgreSQL.
- Rate-limiter sliding windows start at zero; `FormBackgroundQueue` ephemeral list keys clear only transient jobs from prior host memory.

---

## 3. Storage Audit & Container Read-Only Filesystems

- **Cloudinary**: Avatars, resumes, verification uploads, club logos/banners, workspace files (up to 100 MB), announcements, certificate uploads.
- **Supabase PostgreSQL `bytea`**: Educator note sources (up to 60 MB) & rendered JPEG previews.
- **`tmpfs /tmp`**: Temporary LibreOffice (`soffice`) & Poppler (`pdftoppm`/`pdfinfo`) conversions (`Backend/src/services/educators/notePreview.ts`), cleaned inside `finally`. Certificates render in RAM (`pdf-lib` + `qrcode`). Both `backend` and `web` use **`read_only: true`** container root filesystems.

---

## 4. ClamAV Memory Profile & External Scanner Offload (`3.7 GiB` RAM Host)

- [`infrastructure/clamav/clamd.conf`](../../infrastructure/clamav/clamd.conf) enforces **`ConcurrentDatabaseReload no`**, eliminating ~2.6 GB reload spikes and holding ClamAV typically near 1.1–1.35 GB RSS under a `1664M` hard cap + `2 GiB` host swap.
- Because `clamav` is isolated inside `orbix-internal` (`internal: true`, zero internet egress), refresh virus definitions on schedule from the host via:
  ```bash
  docker run --rm -v orbix-production_orbix_clamav_signatures:/var/lib/clamav \
    clamav/clamav:1.4.7-debian13-slim freshclam
  docker kill --signal=USR2 orbix-prod-clamav
  ```
- To reclaim ~1.3 GiB RAM later without altering code, point `EXTERNAL_CLAMD_HOST` to an off-box scanner and launch with [`compose.scanner-external.yaml`](../../compose.scanner-external.yaml).
