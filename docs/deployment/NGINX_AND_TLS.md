# Host Nginx Reverse Proxy & Let's Encrypt TLS Architecture

EC2 runs **native Ubuntu 26.04.1 LTS Host Nginx and Host Certbot**, eliminating Docker port `80`/`443` contention while still keeping 100% of Nginx configs version-controlled in [`infrastructure/nginx/`](../../infrastructure/nginx/).

During every deployment, [`deploy.sh`](../../infrastructure/scripts/deploy.sh) copies versioned Nginx files to `/etc/nginx/`, runs **`nginx -t`** *before* reloading, restores the previous `/etc/nginx/` snapshot if validation fails, and triggers zero-downtime `systemctl reload nginx`.

---

## 1. Upstream Loopback Routing & Buffering Rules

`infrastructure/nginx/nginx.conf` binds exclusively to Docker loopback publications:
- `upstream orbix_backend { server 127.0.0.1:3000; keepalive 32; }`
- `upstream orbix_web { server 127.0.0.1:4173; keepalive 16; }`

Critical location mappings preserved:
1. `location = /api/seo/page` -> `orbix_web` (`127.0.0.1:4173`, NOT backend API).
2. `location ^~ /api/club/workspace/files` -> `orbix_backend` (`client_max_body_size 110m`, `proxy_request_buffering off`, 180s timeouts).
3. `location ^~ /api/educators/workspace/notes` -> `orbix_backend` (`client_max_body_size 75m`, 180s timeouts for ClamAV + LibreOffice/Poppler rendering).
4. SSE streams (`/api/club/workspace/.*stream`, `/api/admin/live/stream`) -> `proxy_buffering off`, `proxy_cache off`, `3600s` read/send timeouts.
5. `location = /api/educators/marketplace/razorpay/webhook` -> `orbix_backend` (`1m` limit, 30s timeout).
6. Apex `theorbix.world` blocks `/admin*`, `/api/admin*`, `/internal/*`, `/metrics` with `404`.
7. Admin `admin.theorbix.world` allowlists ONLY `/admin*`, `/api/admin*`, `/assets/*`, `/logos/*`, static icons, sets `X-Robots-Tag: noindex, nofollow`, caps uploads at `2m`, and blocks `/api/events`, `/internal/*` with `404`.
8. Port `8080` internal status allows only `127.0.0.1`, `::1`, `172.28.0.0/24`, `172.29.0.0/24` (and UFW blocks `8080/tcp` externally).

---

## 2. TLS Issuance, Renewal & Preserving Existing Certificate

### Option A: Fresh Let's Encrypt SAN Issuance (All 3 Domains)
Once DNS `A` records for `theorbix.world`, `www.theorbix.world`, and `admin.theorbix.world` point to the EC2 Elastic IP:
```bash
sudo certbot certonly --webroot -w /var/www/certbot \
  --email ops@theorbix.world --agree-tos --no-eff-email \
  --cert-name theorbix.world \
  -d theorbix.world -d www.theorbix.world -d admin.theorbix.world
```
`bootstrap.sh` installs `/etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh` so Host Certbot's built-in systemd renewal timer runs `nginx -t && systemctl reload nginx` cleanly after every renewal.

### Option B: Preserving an Existing Valid SSL Certificate
If you archived `/etc/letsencrypt` before resetting EC2:
```bash
sudo tar -xzf orbix-existing-letsencrypt.tar.gz -C /
openssl x509 -in /etc/letsencrypt/live/theorbix.world/fullchain.pem -noout -ext subjectAltName -dates
```
- If `admin.theorbix.world` is already listed in `subjectAltName`, `install-production.sh` and `deploy.sh` detect `fullchain.pem` automatically and enable HTTPS live config immediately.
- If `admin.theorbix.world` is missing from SAN, expand cleanly via:
  ```bash
  sudo certbot certonly --webroot -w /var/www/certbot --expand \
    --cert-name theorbix.world -d theorbix.world -d www.theorbix.world -d admin.theorbix.world
  ```
