#!/usr/bin/env bash
# Atomic Release Deployment Script for Orbix (SSH CD or Manual Operator Run)
# Enforces flock lock, logs to /var/log/orbix/deploy.log, validates /etc/orbix/<env>.env,
# extracts incoming versioned runtime bundle, logs in to ghcr.io, pulls pinned digests,
# runs controlled DB migration BEFORE replacing app containers, validates Host Nginx syntax
# BEFORE reloading, runs healthcheck.sh, and auto-rolls back app containers on failure.
#
# Usage:
#   sudo ./deploy.sh --env production --release-sha <sha> --backend-ref production-sha-<short>@sha256:<digest> --web-ref production-sha-<short>@sha256:<digest> [--runtime-bundle /path/bundle.tgz] [--skip-migrate]

set -euo pipefail
set +x

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RUNTIME_DIR="${ORBIX_RUNTIME_DIR:-/opt/orbix/runtime}"
MIN_FREE_DISK_MB=3072

ORBIX_ENV=""
RELEASE_SHA=""
BACKEND_REF=""
WEB_REF=""
GHCR_OWNER="${GHCR_OWNER:-vineet-chandel}"
RUNTIME_BUNDLE=""
BUNDLE_APPLIED=false
SKIP_MIGRATE=false
DEPLOY_REASON="cd-release"

while [ "$#" -gt 0 ]; do
  case "$1" in
    --env)            ORBIX_ENV="${2:?}"; shift 2 ;;
    --release-sha)    RELEASE_SHA="${2:?}"; shift 2 ;;
    --backend-ref)    BACKEND_REF="${2:?}"; shift 2 ;;
    --web-ref)        WEB_REF="${2:?}"; shift 2 ;;
    --ghcr-owner)     GHCR_OWNER="${2:?}"; shift 2 ;;
    --runtime-bundle) RUNTIME_BUNDLE="${2:?}"; shift 2 ;;
    --bundle-applied) BUNDLE_APPLIED=true; shift 1 ;;
    --skip-migrate)   SKIP_MIGRATE=true; shift 1 ;;
    --reason)         DEPLOY_REASON="${2:?}"; shift 2 ;;
    *) echo "ERROR: Unknown argument: $1" >&2; exit 1 ;;
  esac
done

if [ "$(id -u)" -ne 0 ]; then
  echo "ERROR: deploy.sh must run as root (use sudo)." >&2
  exit 1
fi
if [ "$ORBIX_ENV" != "production" ] && [ "$ORBIX_ENV" != "staging" ]; then
  echo "ERROR: --env must be 'production' or 'staging'." >&2
  exit 1
fi
: "${RELEASE_SHA:?--release-sha is required}"
: "${BACKEND_REF:?--backend-ref is required}"
: "${WEB_REF:?--web-ref is required}"
source "${SCRIPT_DIR}/release-refs.sh"
orbix_validate_release_refs "$ORBIX_ENV" "$RELEASE_SHA" "$BACKEND_REF" "$WEB_REF"
[[ "$GHCR_OWNER" =~ ^[a-z0-9][a-z0-9-]*$ ]] || { echo "ERROR: Invalid GHCR owner." >&2; exit 1; }

# Both target workflows share the host runtime bundle and Nginx paths.
if [ "$BUNDLE_APPLIED" = false ]; then
  mkdir -p /var/lock
  exec 9>/var/lock/orbix-deploy.lock
  if ! flock -n 9; then
    echo "ERROR: Another Orbix deployment or rollback is currently active." >&2
    exit 1
  fi
fi

# 0. Apply incoming versioned runtime bundle BEFORE running deploy logic,
# staging and validating in a separate tree before publishing the versioned runtime.
if [ -n "$RUNTIME_BUNDLE" ] && [ "$BUNDLE_APPLIED" = false ]; then
  if [ ! -f "$RUNTIME_BUNDLE" ]; then
    echo "ERROR: Runtime bundle not found: ${RUNTIME_BUNDLE}" >&2
    exit 1
  fi
  python3 "${SCRIPT_DIR}/runtime-bundle.py" "$RUNTIME_BUNDLE" "$RUNTIME_DIR" "$ORBIX_ENV" "$RELEASE_SHA" >/dev/null
  if [ -f "${RUNTIME_DIR}/infrastructure/scripts/orbix-ssh-dispatch.sh" ]; then
    install -m 0755 -o root -g root "${RUNTIME_DIR}/infrastructure/scripts/orbix-ssh-dispatch.sh" /usr/local/bin/orbix-ssh-dispatch
  fi
  rm -f "$RUNTIME_BUNDLE"
  exec "${RUNTIME_DIR}/infrastructure/scripts/deploy.sh" \
    --env "$ORBIX_ENV" \
    --release-sha "$RELEASE_SHA" \
    --backend-ref "$BACKEND_REF" \
    --web-ref "$WEB_REF" \
    --ghcr-owner "$GHCR_OWNER" \
    --reason "$DEPLOY_REASON" \
    --bundle-applied \
    $([ "$SKIP_MIGRATE" = true ] && echo "--skip-migrate" || true)
fi

mkdir -p /var/lock /opt/orbix/releases /var/log/orbix
LOG_FILE="/var/log/orbix/deploy.log"
exec > >(tee -a "$LOG_FILE") 2>&1

echo "======================================================================"
echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] Starting Orbix ${ORBIX_ENV} deploy sha=${RELEASE_SHA}"

# 2. Validate /etc/orbix secrets file & fail-closed staging/production boundaries (never echo values)
ENV_FILE="/etc/orbix/${ORBIX_ENV}.env"
MON_ENV_FILE="/etc/orbix/monitoring.env"
if [ ! -s "$ENV_FILE" ]; then
  echo "ERROR: Missing ${ENV_FILE}. Provision secrets under /etc/orbix first." >&2
  exit 1
fi
chmod 0600 "$ENV_FILE"
chown root:root "$ENV_FILE"

get_val() {
  local key="$1"
  awk -F= -v k="$key" '$1 == k { sub(/^[^=]*=/, ""); print; exit }' "$ENV_FILE"
}

REQUIRED_KEYS=(
  JWT_SECRET
  COOKIE_SECRET
  CSRF_SECRET
  ADMIN_ALLOWED_ORIGIN
  ADMIN_PASSWORD_PEPPER
  ADMIN_MFA_ENCRYPTION_KEY
  REDIS_CACHE_PASSWORD
  REDIS_DURABLE_PASSWORD
  FRONTEND_URL
  SITE_URL
  METRICS_BEARER_TOKEN
)
if [ "$ORBIX_ENV" = "staging" ]; then
  REQUIRED_KEYS+=(STAGING_DATABASE_URL EXPECTED_STAGING_DB_IDENTITY)
fi
for KEY in "${REQUIRED_KEYS[@]}"; do
  if [ -z "$(get_val "$KEY")" ]; then
    echo "ERROR: Required configuration key '${KEY}' missing or empty in ${ENV_FILE}." >&2
    exit 1
  fi
done

source "${SCRIPT_DIR}/release-runtime.sh"
DB_URL="$(orbix_release_database_url "$ENV_FILE" "$ORBIX_ENV")"
CANONICAL_HOST="$(orbix_release_canonical "$ENV_FILE" "$ORBIX_ENV")"
STAGING_ID="$(get_val EXPECTED_STAGING_DB_IDENTITY)"
ADMIN_ORIGIN="$(get_val ADMIN_ALLOWED_ORIGIN)"
FRONTEND_URL_VAL="$(get_val FRONTEND_URL)"
RAZORPAY_KEY="$(get_val RAZORPAY_KEY_ID)"

if [ "$ORBIX_ENV" = "staging" ]; then
  if echo "${DB_URL}${STAGING_ID}" | grep -q 'bhixamqnpcbstfwvmmog'; then
    echo "FATAL: Staging database config references production Supabase project! Aborting." >&2
    exit 1
  fi
  if echo "$RAZORPAY_KEY" | grep -q '^rzp_live_'; then
    echo "FATAL: Staging RAZORPAY_KEY_ID uses a LIVE key! Aborting." >&2
    exit 1
  fi
  if echo "$FRONTEND_URL_VAL" | grep -qE '^https://(www\.)?theorbix\.world(/|$)'; then
    echo "FATAL: Staging FRONTEND_URL points to production domain! Aborting." >&2
    exit 1
  fi
else
  if ! echo "$ADMIN_ORIGIN" | grep -q 'https://admin.theorbix.world'; then
    echo "FATAL: Production ADMIN_ALLOWED_ORIGIN must include https://admin.theorbix.world." >&2
    exit 1
  fi
fi

source "${SCRIPT_DIR}/database-tls.sh"
orbix_validate_database_ca "$ORBIX_ENV"

# 3. Free disk check before pulling layers (23 GB host storage protection)
FREE_DISK_MB="$(df -Pm /var/lib/docker 2>/dev/null | awk 'NR==2 {print $4}' || df -Pm / | awk 'NR==2 {print $4}')"
if [ "${FREE_DISK_MB:-0}" -lt "$MIN_FREE_DISK_MB" ]; then
  echo "WARN: Free disk (${FREE_DISK_MB} MB) below ${MIN_FREE_DISK_MB} MB; pruning stale unused images..."
  "${RUNTIME_DIR}/infrastructure/scripts/cleanup.sh" --env "$ORBIX_ENV" || true
  FREE_DISK_MB="$(df -Pm /var/lib/docker 2>/dev/null | awk 'NR==2 {print $4}' || df -Pm / | awk 'NR==2 {print $4}')"
  if [ "${FREE_DISK_MB:-0}" -lt "$MIN_FREE_DISK_MB" ]; then
    echo "ERROR: Insufficient free disk (${FREE_DISK_MB} MB < ${MIN_FREE_DISK_MB} MB). Aborting deploy." >&2
    exit 1
  fi
fi

COMPOSE_FILE="${RUNTIME_DIR}/compose.${ORBIX_ENV}.yaml"
CURRENT_MANIFEST="/opt/orbix/releases/${ORBIX_ENV}-current.env"
PREVIOUS_MANIFEST="/opt/orbix/releases/${ORBIX_ENV}-previous.env"
CANDIDATE_MANIFEST="/opt/orbix/releases/${ORBIX_ENV}-candidate.env"
HISTORY_LOG="/var/log/orbix/release-history.log"

RUNTIME_SNAPSHOT=""
if [ -d "${RUNTIME_DIR%/}-releases/${ORBIX_ENV}-${RELEASE_SHA}" ]; then
  RUNTIME_SNAPSHOT="${RUNTIME_DIR%/}-releases/${ORBIX_ENV}-${RELEASE_SHA}"
fi
umask 077
cat > "$CANDIDATE_MANIFEST" <<EOF
RELEASE_SHA=${RELEASE_SHA}
RELEASE_ENV=${ORBIX_ENV}
RELEASE_RUNTIME_SNAPSHOT=${RUNTIME_SNAPSHOT}
SEO_ENFORCE_CANONICAL_HOST=${CANONICAL_HOST}
GHCR_REGISTRY=ghcr.io
GHCR_OWNER=${GHCR_OWNER}
GHCR_BACKEND_IMAGE=orbix-backend
GHCR_WEB_IMAGE=orbix-web
BACKEND_IMAGE_REF=${BACKEND_REF}
WEB_IMAGE_REF=${WEB_REF}
ORBIX_PROD_ENV_FILE=/etc/orbix/production.env
ORBIX_STAGING_ENV_FILE=/etc/orbix/staging.env
ORBIX_MONITORING_ENV_FILE=${MON_ENV_FILE}
ORBIX_TEXTFILE_DIR=/var/lib/orbix/monitoring/textfile
EOF

COMPOSE_FILE="$(orbix_release_compose "$RUNTIME_DIR" "$CANDIDATE_MANIFEST" "$ORBIX_ENV" "$RELEASE_SHA")"
COMPOSE_CMD=(
  env -u SEO_ENFORCE_CANONICAL_HOST -u SUPABASE_DB_URL -u DATABASE_URL -u STAGING_DATABASE_URL -u WEB_DATABASE_URL -u BACKEND_IMAGE_REF -u WEB_IMAGE_REF -u GHCR_REGISTRY -u GHCR_OWNER -u GHCR_BACKEND_IMAGE -u GHCR_WEB_IMAGE docker compose
  --project-directory "$RUNTIME_DIR"
  -f "$COMPOSE_FILE"
  --env-file "$ENV_FILE"
  --env-file "$CANDIDATE_MANIFEST"
)

# 4. Validate Compose config & pre-pull immutable GHCR images before interrupting running containers
"${COMPOSE_CMD[@]}" config -q
"${RUNTIME_DIR}/infrastructure/scripts/ghcr-login.sh" "$ENV_FILE"
"${COMPOSE_CMD[@]}" pull backend web
orbix_probe_candidate_database_tls

# 5. Fail before migration or app replacement if Redis or signature-backed scanning is not ready.
"${COMPOSE_CMD[@]}" up -d --wait --wait-timeout 660 redis-cache redis-durable clamav

# 6. Run controlled DB migration BEFORE replacing backend/web
if [ "$SKIP_MIGRATE" = false ]; then
  echo "Running one-time migration container..."
  if ! "${COMPOSE_CMD[@]}" --profile migrate run --rm migrate; then
    echo "ERROR: Migration failed. Aborting deploy before replacing backend/web containers." >&2
    exit 1
  fi
fi

# 7. Recreate application containers
"${COMPOSE_CMD[@]}" up -d --no-deps --remove-orphans backend web

if [ "$ORBIX_ENV" = "production" ] && [ -s "$MON_ENV_FILE" ] && grep -q '^GRAFANA_CLOUD_API_TOKEN=.' "$MON_ENV_FILE"; then
  "${COMPOSE_CMD[@]}" --profile monitoring pull alloy || true
  "${COMPOSE_CMD[@]}" --profile monitoring up -d alloy
fi

# 8. Sync versioned Nginx configuration & validate BEFORE reloading Host Nginx
NGINX_BACKUP_DIR="$(mktemp -d)"
trap 'rm -rf "$NGINX_BACKUP_DIR"' EXIT
cp -a /etc/nginx/nginx.conf "${NGINX_BACKUP_DIR}/nginx.conf" 2>/dev/null || true
cp -a /etc/nginx/snippets "${NGINX_BACKUP_DIR}/snippets" 2>/dev/null || true
cp -a /etc/nginx/conf.d "${NGINX_BACKUP_DIR}/conf.d" 2>/dev/null || true

install -d -m 0755 /etc/nginx/snippets /etc/nginx/conf.d /var/www/certbot /var/log/orbix/nginx
chown www-data:adm /var/log/orbix/nginx
cp -f "${RUNTIME_DIR}/infrastructure/nginx/nginx.conf" /etc/nginx/nginx.conf
cp -f "${RUNTIME_DIR}/infrastructure/nginx/snippets/"*.conf /etc/nginx/snippets/
rm -f /etc/nginx/sites-enabled/default /etc/nginx/conf.d/*.conf

if [ "$ORBIX_ENV" = "production" ]; then
  if [ -s "/etc/letsencrypt/live/theorbix.world/fullchain.pem" ] && [ -s "/etc/letsencrypt/live/theorbix.world/privkey.pem" ]; then
    cp -f "${RUNTIME_DIR}/infrastructure/nginx/conf.d/live/"*.conf /etc/nginx/conf.d/
  else
    cp -f "${RUNTIME_DIR}/infrastructure/nginx/conf.d/bootstrap/default.conf" /etc/nginx/conf.d/default.conf
  fi
else
  if [ -s "/etc/letsencrypt/live/staging.theorbix.world/fullchain.pem" ] && [ -s "/etc/letsencrypt/live/staging.theorbix.world/privkey.pem" ]; then
    cp -f "${RUNTIME_DIR}/infrastructure/nginx/conf.d/staging.conf" /etc/nginx/conf.d/default.conf
  else
    cp -f "${RUNTIME_DIR}/infrastructure/nginx/conf.d/bootstrap/default.conf" /etc/nginx/conf.d/default.conf
  fi
fi

if ! nginx -t; then
  echo "ERROR: Invalid Nginx configuration detected; restoring previous /etc/nginx configuration!" >&2
  [ -f "${NGINX_BACKUP_DIR}/nginx.conf" ] && cp -f "${NGINX_BACKUP_DIR}/nginx.conf" /etc/nginx/nginx.conf
  [ -d "${NGINX_BACKUP_DIR}/snippets" ] && cp -af "${NGINX_BACKUP_DIR}/snippets/." /etc/nginx/snippets/
  [ -d "${NGINX_BACKUP_DIR}/conf.d" ] && { rm -f /etc/nginx/conf.d/*.conf; cp -af "${NGINX_BACKUP_DIR}/conf.d/." /etc/nginx/conf.d/; }
  exit 1
fi
systemctl reload nginx

# 9. Post-deploy health & security verification with automatic app rollback on failure
if ! "${RUNTIME_DIR}/infrastructure/scripts/healthcheck.sh" --env "$ORBIX_ENV" --wait-seconds 90; then
  echo "ERROR: Health verification failed for ${RELEASE_SHA}. Triggering automatic app container rollback..." >&2
  if [ -f "$CURRENT_MANIFEST" ]; then
    "${RUNTIME_DIR}/infrastructure/scripts/rollback.sh" --env "$ORBIX_ENV" --restore-current --already-locked --reason "auto-rollback-after-${RELEASE_SHA}" || true
  fi
  exit 1
fi

# 10. Finalize release records & optional Grafana deployment marker
if [ -f "$CURRENT_MANIFEST" ]; then
  cp -f "$CURRENT_MANIFEST" "$PREVIOUS_MANIFEST"
fi
install -m 0600 "$CANDIDATE_MANIFEST" "/opt/orbix/releases/${ORBIX_ENV}-${RELEASE_SHA}.env"
mv -f "$CANDIDATE_MANIFEST" "$CURRENT_MANIFEST"
printf '%s | deploy | env=%s | sha=%s | backend=%s | web=%s | reason=%s\n' \
  "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$ORBIX_ENV" "$RELEASE_SHA" "$BACKEND_REF" "$WEB_REF" "$DEPLOY_REASON" \
  >> "$HISTORY_LOG"

"${RUNTIME_DIR}/infrastructure/scripts/grafana-annotation.sh" \
  --env "$ORBIX_ENV" \
  --title "Orbix Deploy (${ORBIX_ENV})" \
  --text "sha=${RELEASE_SHA} backend=${BACKEND_REF} web=${WEB_REF}" \
  --tags "orbix,deploy,${ORBIX_ENV}" || true

echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] Orbix ${ORBIX_ENV} deploy SUCCEEDED (${RELEASE_SHA})."
