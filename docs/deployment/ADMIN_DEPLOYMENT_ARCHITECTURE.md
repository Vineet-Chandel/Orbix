# Admin Panel Production Deployment & Security Architecture

## 1. Repository Architecture (`Frontend/src/admin/` + `Backend/src/Routes/admin/`)

Admin functionality lives directly inside the main repository (no fake top-level `Admin/` app):
- **UI**: `Frontend/src/admin/` (Auth, MFA enrollment/verify, Dashboard, Live Activity SSE, Analytics, Management workspaces, Phase 4 Finance/Support/Announcements/Reports) bundled inside `orbix-web`.
- **API**: `Backend/src/Routes/admin/` (`adminAuthRoutes.ts`, `adminPhase2Routes.ts`, `adminManagementRoutes.ts`, `emailMonitoringRoutes.ts`) running inside `orbix-backend`.
- **Database Isolation**: Dedicated PostgreSQL schemas `orbix_admin` and `orbix_analytics`.

---

## 2. Origin Isolation (`admin.theorbix.world` vs `theorbix.world`)

[`Backend/src/services/adminAuth/adminConfig.ts`](../../Backend/src/services/adminAuth/adminConfig.ts) uses host-locked cookies:
- `__Host-orbix_admin_session`
- `__Host-orbix_admin_challenge`
- `__Host-orbix_admin_csrf`

Because `__Host-` + `SameSite=Strict` + `Path=/` forbids sharing cookies across subdomains (`theorbix.world` <-> `admin.theorbix.world`), Host Nginx routes **both** `/admin*` SPA assets (`127.0.0.1:4173`) **and** `/api/admin/*` API calls (`127.0.0.1:3000`) on **`admin.theorbix.world`**, while returning **`404`** for `/admin*` and `/api/admin*` on `theorbix.world`.

---

## 3. Proxy IP Trust Chain With Host Nginx + Docker Loopback Ports

Inside [`Backend/src/services/adminAuth/adminRateLimitService.ts`](../../Backend/src/services/adminAuth/adminRateLimitService.ts), `resolveTrustedClientIp()` strips `::ffff:` and honors `X-Forwarded-For` **only** when `req.socket.remoteAddress` matches `ADMIN_TRUSTED_PROXIES`:
- Host Ubuntu Nginx listens publicly on `80`/`443` and proxies to `127.0.0.1:3000`.
- Inside Docker bridge `orbix-edge` (`172.28.0.0/24`), traffic enters the container via bridge gateway `172.28.0.1` (or `127.0.0.1`).
- `compose.production.yaml` sets **`ADMIN_TRUSTED_PROXIES=127.0.0.1,::1,172.28.0.1`**, ensuring accurate client IP enforcement in `orbix:admin_auth:rl:*` (fail-closed Redis limiter) without trusting internet-spoofed forwarding headers.

---

## 4. Break-Glass Admin CLI Operations on EC2

```bash
docker exec -it orbix-prod-backend npm run admin:list
docker exec -it orbix-prod-backend npm run admin:create
docker exec -it orbix-prod-backend npm run admin:reset-password
docker exec -it orbix-prod-backend npm run admin:reset-mfa
docker exec -it orbix-prod-backend npm run admin:revoke-sessions
docker exec -it orbix-prod-backend npm run admin:disable
docker exec -it orbix-prod-backend npm run admin:enable
```
