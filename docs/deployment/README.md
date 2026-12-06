# Orbix Greenfield Production Infrastructure & Deployment Architecture

> **Architecture Model**: Single-developer, simple, zero-cloud-vendor-lock-in Docker deployment running on **AWS EC2 (Ubuntu 26.04.1 LTS, AMD64)** as a pure Linux server — using **GitHub Actions**, **GitHub Container Registry (`ghcr.io/vineet-chandel/...`)**, **Restricted SSH (`orbix-deploy`)**, **Host Nginx + Host Certbot TLS**, **External Supabase PostgreSQL**, **Split Containerized Redis**, **ClamAV**, and **Grafana Alloy**.
>
> Zero AWS ECR, IAM deployment roles, OIDC, SSM, Secrets Manager, Parameter Store, or AWS CLI credentials are used or required.

---

## 1. Documentation Index

| Guide | Purpose |
| :--- | :--- |
| [ENVIRONMENT_VARIABLES.md](./ENVIRONMENT_VARIABLES.md) | Verified env vars, `/etc/orbix/` permissions, key rotation (`ADMIN_MFA_KEY_VERSION`), read-only `ghcr.token` procedure |
| [ADMIN_DEPLOYMENT_ARCHITECTURE.md](./ADMIN_DEPLOYMENT_ARCHITECTURE.md) | `admin.theorbix.world` boundary isolation, `__Host-` cookies, `ADMIN_TRUSTED_PROXIES`, RBAC, MFA, Admin CLI |
| [NGINX_AND_TLS.md](./NGINX_AND_TLS.md) | Host Nginx routing & buffering, fresh Host Certbot issuance, and preserving an existing TLS cert |
| [DATABASE_REDIS_STORAGE_AND_CLAMAV.md](./DATABASE_REDIS_STORAGE_AND_CLAMAV.md) | Supabase migrations (`001`–`114`), advisory locking, split Redis durability, storage audit, 3.7 GiB ClamAV tuning |
| [FRESH_EC2_INSTALLATION_AND_OPERATIONS.md](./FRESH_EC2_INSTALLATION_AND_OPERATIONS.md) | Exact owner commands for reset EC2 (`Ubuntu 26.04.1 LTS`), SSH key hardening, runner IP strategy, Day-2 ops & 20-failure matrix |
| [OBSERVABILITY_AND_GRAFANA.md](./OBSERVABILITY_AND_GRAFANA.md) | `/internal/metrics` endpoints, Grafana Alloy host+container scraping (no Docker socket), alerts, annotations |
| [INFRASTRUCTURE_HINGLISH_GUIDE.md](./INFRASTRUCTURE_HINGLISH_GUIDE.md) | Complete beginner-friendly Hinglish walkthrough of Docker, Compose, GHCR, SSH, Host Nginx, Redis & Rollback |

---

## 2. Production Topology on Reset EC2 (`Ubuntu 26.04.1 LTS`)

```
                       [ Internet Clients / Browsers ]
                      theorbix.world | www | admin.theorbix.world
                                        │
                               Ports 80 / 443 HTTPS
                       (Host UFW + AWS SG; SSH restricted)
                                        ▼
                      ┌───────────────────────────────────┐
                      │  Host Ubuntu Nginx + Certbot      │
                      │  /etc/nginx + /etc/letsencrypt    │
                      │  /var/log/orbix/nginx/            │
                      └───┬───────────────────────────┬───┘
             Public SSR,  │                           │ API, Auth, Admin API,
         /api/seo/page,   │ 127.0.0.1:4173            │ 127.0.0.1:3000  SSE, Webhooks,
         /admin* SPA      │ (loopback only)           │ (loopback only) 60-100 MB Uploads
                          ▼                           ▼
             ┌────────────────────┐      ┌──────────────────────────────────┐
             │ orbix-prod-web     │      │ orbix-prod-backend               │
             │ :4173 SSR + Dist   │      │ :3000 Modular Monolith API       │
             │ Backend/src/seo/   │      │ + 7 BullMQ / Outbox / Cleanup    │
             │ server.ts          │      │   Workers + Poppler/LibreOffice  │
             └────────┬───────────┘      └───────┬─────────┬──────────┬─────┘
                      │                          │         │          │
             ┌────────┼──────────────────────────┘         │          │
             │        │   ┌──── orbix-internal (no egress)─┼──────────┘
             │        │   ▼                                ▼          ▼
             │  ┌────────────────┐  ┌─────────────────┐  ┌─────────────────┐
             │  │ redis-cache    │  │ redis-durable   │  │ clamav (clamd)  │
             │  │ allkeys-lru    │  │ noeviction+AOF  │  │ Port 3310       │
             │  └────────────────┘  └─────────────────┘  └─────────────────┘
             ▼
    [ External Supabase PostgreSQL (TLS pooler) ]
    [ External Cloudinary / Razorpay / Resend / Google & GitHub OAuth ]
    [ Grafana Alloy (--profile monitoring) ──▶ Grafana Cloud OTLP / Prom ]
```

```mermaid
flowchart LR
  User["Browser / Client"] -->|"HTTPS 443"| Nginx["Host Nginx + Certbot\n(/etc/nginx, /etc/letsencrypt)"]
  Nginx -->|"127.0.0.1:4173\nSSR + /api/seo/page + /admin* + /assets/*"| Web["orbix-prod-web\n(ghcr.io/vineet-chandel/orbix-web)"]
  Nginx -->|"127.0.0.1:3000\n/api/* + /api/admin/* + SSE + Webhooks"| Backend["orbix-prod-backend\n(ghcr.io/vineet-chandel/orbix-backend)"]
  Web -->|"Read-only pool (max 4)"| Supabase[("External Supabase\nPostgreSQL")]
  Backend -->|"API pool (max 16)"| Supabase
  Backend --> RedisCache["orbix-prod-redis-cache\n(allkeys-lru)"]
  Backend --> RedisDur["orbix-prod-redis-durable\n(noeviction + AOF)"]
  Backend --> ClamAV["orbix-prod-clamav\n(:3310)"]
  Backend --> Ext["Cloudinary / Razorpay\nResend / OAuth"]
  Alloy["orbix-prod-alloy"] -->|"/internal/metrics (Bearer)"| Backend
  Alloy -->|"/internal/metrics (Bearer)"| Web
  Alloy -->|"host.docker.internal:8080/nginx_status"| Nginx
  Alloy -->|"OTLP / Remote Write"| Grafana["Grafana Cloud"]
```

### Container Registry & Image Decisions (`ghcr.io`)

Git remote owner is **`Vineet-Chandel`** (`https://github.com/Vineet-Chandel/Orbix.git`), so GHCR images are published under lowercase namespace **`ghcr.io/vineet-chandel/`**:

1. **`ghcr.io/vineet-chandel/orbix-backend`** (`Backend/Dockerfile`): Modular monolith hosting Express API, `/api/admin/*`, all 7 initialized BullMQ/outbox/cleanup workers, `CertificateQueueService` (`activeJobs` in-memory `Map`), Poppler (`pdftoppm`/`pdfinfo`) + LibreOffice headless conversion, and the `--profile migrate` entrypoint.
2. **`ghcr.io/vineet-chandel/orbix-web`** (`Frontend/Dockerfile`): Vite client SPA (`Frontend/dist/`, including `/admin*` UI) + SSR runtime (`Frontend/dist-server/` + `Backend/src/seo/server.ts`) + `/api/seo/page` + `/robots.txt` + `/sitemap.xml`.
3. **Why NOT `orbix-admin`, `orbix-worker`, or custom `orbix-scanner` images?**
   - `Frontend/src/admin/` compiles directly into `Frontend/dist`; `Backend/src/Routes/admin/` shares `Backend/` DB, Redis, and CSRF middleware.
   - `CertificateQueueService` uses in-process memory and `Backend/src/index.ts` already runs API + active workers cleanly; separating them adds ~200–400 MB idle RSS on a 3.7 GiB RAM host without architectural benefit.
   - ClamAV uses pinned upstream `clamav/clamav:1.4.7-debian13-slim` with `./infrastructure/clamav/clamd.conf` (or external host offload via `compose.scanner-external.yaml`).

---

## 3. Service Inventory & Resource Budget (`3.7 GiB` Physical RAM + `2 GiB` Swap + `~23 GB` Disk)

| Service / Host Process | Runtime / Image | Port Binding | Storage / Volumes | Network & Security Boundary | Typical RSS / Hard Limit |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Host Nginx & Certbot** | Ubuntu 26.04.1 LTS native (`www-data`) | Public `80`, `443`; Internal `8080` | `/etc/nginx`, `/etc/letsencrypt`, `/var/log/orbix/nginx` | Internet edge; `/internal/` & `/admin` blocked on apex `theorbix.world` | ~18–30 MB |
| **web** (`orbix-prod-web`) | `ghcr.io/vineet-chandel/orbix-web:sha-...` | `127.0.0.1:4173` ONLY | Read-only FS + `64M` `/tmp` tmpfs | `orbix-edge`, non-root `orbix:10001`, `cap_drop ALL`, `METRICS_BEARER_TOKEN` | ~120 MB / **384M** limit |
| **backend** (`orbix-prod-backend`) | `ghcr.io/vineet-chandel/orbix-backend:sha-...` | `127.0.0.1:3000` ONLY | Read-only FS + `256M` `/tmp` tmpfs | `orbix-edge` + `orbix-internal`, non-root `orbix:10001`, `ADMIN_TRUSTED_PROXIES=127.0.0.1,::1,172.28.0.1` | ~320–550 MB / **1152M** limit |
| **redis-cache** | `redis:7.4.12-alpine` | None (internal) | Volatile `64M` `/data` tmpfs | `orbix-internal` (`allkeys-lru`), password protected | ~35–140 MB / **192M** limit |
| **redis-durable** | `redis:7.4.12-alpine` | None (internal) | Persistent volume `orbix_redis_durable_data` (`appendonly yes`) | `orbix-internal` (`noeviction`), password protected | ~35–140 MB / **192M** limit |
| **clamav** | `clamav/clamav:1.4.7-debian13-slim` | None (internal) | Persistent volume `orbix_clamav_signatures` | `orbix-internal` (`ConcurrentDatabaseReload no`) | ~1100–1350 MB / **1664M** limit |
| **migrate** (`profile: migrate`) | `ghcr.io/vineet-chandel/orbix-backend:sha-...` | None | RO FS + `64M` `/tmp` tmpfs | One-time transactional lock before rollout; auto-removed | Ephemeral (~150 MB) |
| **alloy** (`profile: monitoring`) | `grafana/alloy:v1.22.0` | Internal OTLP + loopback 12345 | `orbix_alloy_data`, RO `/var/lib/orbix/monitoring/textfile`, `/proc`, `/sys`, `/` | No Docker socket mount; `DAC_READ_SEARCH`, RO FS | ~60–90 MB / **128M** limit |

Total steady-state memory footprint (`Ubuntu OS + Host Nginx + web + backend + 2x Redis + ClamAV`) is typically **~2.0–2.6 GiB**, fitting comfortably inside **3.7 GiB physical RAM** with **2 GiB swap** safety headroom. External ClamAV offload (`compose.scanner-external.yaml`) immediately reclaims ~1.3 GiB if peak LibreOffice workloads demand it.

---

## 4. Full Platform Coverage & Honest Codebase Audit Matrix

| Module | Implemented Entry Points / Scope | Deployment & Runtime Status |
| :--- | :--- | :--- |
| **Public Site + SEO/GEO/AEO** | `/`, `/explore`, `/events`, `/clubs`, `/creators`, `/certificates/verify/*`, `/about`, `/contact`, legal pages, `/robots.txt`, `/sitemap.xml`, `/sitemaps/*.xml`, `/api/seo/page` | Production-ready (`Backend/src/seo/server.ts` + `Frontend/src/seo/`). Fixed SSR `educatorApi` missing store bug in `entry-server.tsx`. |
| **Personal Accounts** | `/signin`, `/signup`, `/dashboard`, `/profile`, `/my-events`, `/connected-profiles`, `/leaderboard`, `/notifications`, `/marketplace/purchases`, Google/GitHub OAuth | Production-ready; sessions PostgreSQL-backed. |
| **Club Accounts & Certificates** | `/club/*`, `/api/club/workspace/files` (100 MB), SSE workspace stream, eligibility & certificate PDF+QR studio | Production-ready. **Verified Gap**: `workspaceNotificationWorker.ts` (`startWorkspaceWorkers`) & `workspaceRecognitionWorker.ts` exist in `Backend/src/workers/` but are not started in `Backend/src/index.ts`. |
| **Educator / Creator Marketplace** | `/educators/*`, `/marketplace/*`, 60 MB document uploads, ClamAV scan, LibreOffice + Poppler JPEG previews, pricing, orders, Razorpay webhooks | Core catalog & commerce ready. **Unfinished stubs**: `Creator Blogs` and `Creator Roadmaps` in Educator workspace explicitly display *"Coming soon"* (`Frontend/src/app/Educator/WorkspacePages.tsx`). The unused OCR package has been removed; historical OCR metadata is retained. |
| **Admin Console (`admin.theorbix.world`)** | `/admin/*` UI + `/api/admin/*` APIs + Phase 4 Admin Business/Finance/Support/Announcements/Reports migrations (`111`–`114`), MFA, RBAC, audit logs, live SSE, `/api/admin/email/*` | Strict origin isolation on `admin.theorbix.world`. **Lint Note**: `Frontend tsc -b --noEmit` & builds pass 0 errors; new `src/admin/adminBusinessApi.ts` & `src/admin/business/*` contain pre-existing ESLint rule violations (`@typescript-eslint/no-explicit-any`), so CI scopes ESLint cleanly without altering those files. |
| **Database Migrations (`001`–`114`)** | 117 SQL files total in `Backend/src/database/migrations/` | **Dry-run audit**: duplicate legacy prefixes (`020, 030, 031, 061`) and missing number `018` remain present historically; startup-managed migrations `071`+ apply sequentially under advisory locks cleanly. |
