#!/usr/bin/env bash
# First-Time Production Installation on Fresh Ubuntu 26.04.1 LTS EC2
# Prerequisites:
#   1. /etc/orbix/production.env (chmod 0600 root:root)
#   2. /etc/orbix/ghcr.token (chmod 0600 root:root; read:packages PAT for ghcr.io)
#   3. sudo bash /opt/orbix/runtime/infrastructure/scripts/bootstrap.sh [--deploy-pubkey "..."]
#   4. DNS A records for theorbix.world, www.theorbix.world, admin.theorbix.world -> EC2 IP (for --issue-cert)
#
# Usage:
#   sudo /opt/orbix/runtime/infrastructure/scripts/install-production.sh \
#     --release-sha <short-sha> \
#     --backend-ref sha-<short>@sha256:<digest> \
#     --web-ref sha-<short>@sha256:<digest> \
#     [--issue-cert --certbot-email ops@theorbix.world] \
#     [--skip-migrate]

set -euo pipefail
set +x

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RUNTIME_DIR="${ORBIX_RUNTIME_DIR:-$(cd "${SCRIPT_DIR}/../.." && pwd)}"

RELEASE_SHA=""
BACKEND_REF=""
WEB_REF=""
ISSUE_CERT=false
CERTBOT_EMAIL=""
SKIP_MIGRATE=false
GHCR_OWNER="${GHCR_OWNER:-vineet-chandel}"

while [ "$#" -gt 0 ]; do
  case "$1" in
    --release-sha)   RELEASE_SHA="${2:?}"; shift 2 ;;
    --backend-ref)   BACKEND_REF="${2:?}"; shift 2 ;;
    --web-ref)       WEB_REF="${2:?}"; shift 2 ;;
    --ghcr-owner)    GHCR_OWNER="${2:?}"; shift 2 ;;
    --issue-cert)    ISSUE_CERT=true; shift 1 ;;
    --certbot-email) CERTBOT_EMAIL="${2:?}"; shift 2 ;;
    --skip-migrate)  SKIP_MIGRATE=true; shift 1 ;;
    *) echo "ERROR: Unknown option: $1" >&2; exit 1 ;;
  esac
done

: "${RELEASE_SHA:?--release-sha is required}"
: "${BACKEND_REF:?--backend-ref is required}"
: "${WEB_REF:?--web-ref is required}"

if [ "$(id -u)" -ne 0 ]; then
  echo "ERROR: install-production.sh must run as root." >&2
  exit 1
fi

ENV_FILE="${ORBIX_PROD_ENV_FILE:-/etc/orbix/production.env}"
MON_ENV_FILE="${ORBIX_MONITORING_ENV_FILE:-/etc/orbix/monitoring.env}"
if [ ! -s "$ENV_FILE" ]; then
  echo "ERROR: Missing production secrets file ${ENV_FILE}." >&2
  exit 1
fi
chmod 0600 "$ENV_FILE"

if [ "$ISSUE_CERT" = true ] && [ -z "$CERTBOT_EMAIL" ]; then
  echo "ERROR: --certbot-email is required when --issue-cert is set." >&2
  exit 1
fi

echo "=== Step 1/6: Authenticating with GitHub Container Registry (ghcr.io) ==="
"${SCRIPT_DIR}/ghcr-login.sh" "$ENV_FILE"

echo "=== Step 2/6: Writing release manifest & pulling pinned GHCR images ==="
mkdir -p /opt/orbix/releases /var/log/orbix/nginx
ACTIVE_RELEASE_ENV="/opt/orbix/releases/production-active.env"
umask 077
cat > "$ACTIVE_RELEASE_ENV" <<EOF
RELEASE_SHA=${RELEASE_SHA}
GHCR_REGISTRY=ghcr.io
GHCR_OWNER=${GHCR_OWNER}
GHCR_BACKEND_IMAGE=orbix-backend
GHCR_WEB_IMAGE=orbix-web
BACKEND_IMAGE_REF=${BACKEND_REF}
WEB_IMAGE_REF=${WEB_REF}
ORBIX_PROD_ENV_FILE=${ENV_FILE}
ORBIX_MONITORING_ENV_FILE=${MON_ENV_FILE}
ORBIX_TEXTFILE_DIR=/var/lib/orbix/monitoring/textfile
EOF

COMPOSE_CMD=(
  docker compose
  -f "${RUNTIME_DIR}/compose.production.yaml"
  --env-file "$ENV_FILE"
  --env-file "$ACTIVE_RELEASE_ENV"
)

"${COMPOSE_CMD[@]}" config -q
"${COMPOSE_CMD[@]}" pull backend web redis-cache redis-durable clamav

echo "=== Step 3/6: Seeding ClamAV signatures (if empty), starting Redis & ClamAV + DB migration ==="
if ! docker run --rm --entrypoint sh -v orbix-production_orbix_clamav_signatures:/var/lib/clamav clamav/clamav:1.4.7-debian13-slim -c 'test -s /var/lib/clamav/main.cvd'; then
  echo "Downloading initial ClamAV malware signature database into persistent volume..."
  docker run --rm -v orbix-production_orbix_clamav_signatures:/var/lib/clamav clamav/clamav:1.4.7-debian13-slim freshclam || \
    echo "WARN: Initial freshclam download failed; retry before enabling educator uploads."
fi
"${COMPOSE_CMD[@]}" up -d redis-cache redis-durable clamav

if [ "$SKIP_MIGRATE" = false ]; then
  "${COMPOSE_CMD[@]}" --profile migrate run --rm migrate
else
  echo "Skipping database migration runner (--skip-migrate)."
fi

echo "=== Step 4/6: Starting Backend API (:3000 loopback) & Web SSR (:4173 loopback) ==="
"${COMPOSE_CMD[@]}" up -d backend web

echo "=== Step 5/6: Configuring Host Nginx & TLS (Let's Encrypt) ==="
install -d -m 0755 /etc/nginx/snippets /etc/nginx/conf.d /var/www/certbot
cp -f "${RUNTIME_DIR}/infrastructure/nginx/nginx.conf" /etc/nginx/nginx.conf
cp -f "${RUNTIME_DIR}/infrastructure/nginx/snippets/"*.conf /etc/nginx/snippets/
rm -f /etc/nginx/sites-enabled/default /etc/nginx/conf.d/*.conf

CERT_PATH="/etc/letsencrypt/live/theorbix.world/fullchain.pem"
KEY_PATH="/etc/letsencrypt/live/theorbix.world/privkey.pem"

if [ -s "$CERT_PATH" ] && [ -s "$KEY_PATH" ]; then
  cp -f "${RUNTIME_DIR}/infrastructure/nginx/conf.d/live/"*.conf /etc/nginx/conf.d/
  nginx -t
  systemctl enable --now nginx
  systemctl reload nginx
else
  cp -f "${RUNTIME_DIR}/infrastructure/nginx/conf.d/bootstrap/default.conf" /etc/nginx/conf.d/default.conf
  nginx -t
  systemctl enable --now nginx
  systemctl reload nginx

  if [ "$ISSUE_CERT" = true ]; then
    echo "Issuing SAN TLS certificate via Host Certbot for theorbix.world, www.theorbix.world, admin.theorbix.world..."
    certbot certonly \
      --webroot -w /var/www/certbot \
      --email "$CERTBOT_EMAIL" \
      --agree-tos --no-eff-email \
      --cert-name theorbix.world \
      -d theorbix.world -d www.theorbix.world -d admin.theorbix.world

    rm -f /etc/nginx/conf.d/*.conf
    cp -f "${RUNTIME_DIR}/infrastructure/nginx/conf.d/live/"*.conf /etc/nginx/conf.d/
    nginx -t
    systemctl reload nginx
  else
    echo ""
    echo "WARN: Nginx started in HTTP-only bootstrap mode because ${CERT_PATH} does not exist yet."
    echo "When ready to issue HTTPS TLS certificate, run:"
    echo "  sudo certbot certonly --webroot -w /var/www/certbot --email <ops@theorbix.world> --agree-tos --no-eff-email --cert-name theorbix.world -d theorbix.world -d www.theorbix.world -d admin.theorbix.world"
    echo "Then run deploy.sh to switch Host Nginx automatically to HTTPS live config."
  fi
fi

# Start Grafana Alloy observability only if monitoring.env holds Grafana Cloud credentials
if [ -s "$MON_ENV_FILE" ] && grep -q '^GRAFANA_CLOUD_API_TOKEN=.' "$MON_ENV_FILE"; then
  "${COMPOSE_CMD[@]}" --profile monitoring pull alloy || true
  "${COMPOSE_CMD[@]}" --profile monitoring up -d alloy
fi

echo "=== Step 6/6: Recording release state & verifying end-to-end health ==="
cp -f "$ACTIVE_RELEASE_ENV" /opt/orbix/releases/production-current.env
printf '%s | install | sha=%s | backend=%s | web=%s\n' \
  "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$RELEASE_SHA" "$BACKEND_REF" "$WEB_REF" \
  >> /var/log/orbix/release-history.log

"${SCRIPT_DIR}/healthcheck.sh" --env production --wait-seconds 90 --allow-clamav-warming

echo "=== Production Installation Complete ==="
