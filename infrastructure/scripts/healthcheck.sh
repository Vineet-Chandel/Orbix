#!/usr/bin/env bash
# End-to-End Runtime Health, Nginx Routing & Admin Security Boundary Verification

set -euo pipefail
set +x

ORBIX_ENV="production"
WAIT_SECONDS=60
ALLOW_CLAMAV_WARMING=false

while [ "$#" -gt 0 ]; do
  case "$1" in
    --env)                  ORBIX_ENV="${2:?}"; shift 2 ;;
    --wait-seconds)         WAIT_SECONDS="${2:?}"; shift 2 ;;
    --allow-clamav-warming) ALLOW_CLAMAV_WARMING=true; shift 1 ;;
    *) echo "ERROR: Unknown argument: $1" >&2; exit 1 ;;
  esac
done

PREFIX="orbix-$([ "$ORBIX_ENV" = "production" ] && echo "prod" || echo "staging")"
ENV_FILE="/etc/orbix/${ORBIX_ENV}.env"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "${SCRIPT_DIR}/database-tls.sh"
orbix_validate_database_ca "$ORBIX_ENV"

# 1. Verify Host Nginx service & configuration
if ! systemctl is-active --quiet nginx; then
  echo "  [FAIL] Host Nginx systemd service is not active." >&2
  exit 1
fi
nginx -t >/dev/null
echo "  [OK] Host Nginx active and syntax valid"

# 2. Wait for core application containers to report healthy
DEADLINE=$(( $(date +%s) + WAIT_SECONDS ))
CORE_CONTAINERS=("${PREFIX}-redis-cache" "${PREFIX}-redis-durable" "${PREFIX}-backend" "${PREFIX}-web")

echo "Waiting up to ${WAIT_SECONDS}s for core ${ORBIX_ENV} containers to become healthy..."
for CTR in "${CORE_CONTAINERS[@]}"; do
  while true; do
    STATE="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$CTR" 2>/dev/null || echo "missing")"
    if [ "$STATE" = "healthy" ] || [ "$STATE" = "running" ]; then
      echo "  [OK] ${CTR}: ${STATE}"
      break
    fi
    if [ "$(date +%s)" -ge "$DEADLINE" ]; then
      echo "  [FAIL] ${CTR} did not become healthy within ${WAIT_SECONDS}s (state=${STATE})." >&2
      docker logs --tail 40 "$CTR" >&2 || true
      exit 1
    fi
    sleep 3
  done
done

for CTR in "${PREFIX}-backend" "${PREFIX}-web"; do
  docker exec "$CTR" node --import tsx --input-type=module -e "$ORBIX_DB_TLS_PROBE"
done

# 3. Redis split verification (cache + durable)
for REDIS_CTR in "${PREFIX}-redis-cache" "${PREFIX}-redis-durable"; do
  PING_OUT="$(docker exec "$REDIS_CTR" redis-cli ping 2>/dev/null || true)"
  if [ "$PING_OUT" != "PONG" ]; then
    echo "  [FAIL] ${REDIS_CTR} ping failed (got '${PING_OUT}')." >&2
    exit 1
  fi
  echo "  [OK] ${REDIS_CTR} -> PONG"
done

# 4. ClamAV daemon probe
CLAM_STATE="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "${PREFIX}-clamav" 2>/dev/null || echo "missing")"
if [ "$CLAM_STATE" = "healthy" ]; then
  docker exec "${PREFIX}-clamav" clamdscan --infected --stream /etc/clamav/clamd.conf >/dev/null
  echo "  [OK] ${PREFIX}-clamav -> signature-backed scan passed"
elif [ "$ALLOW_CLAMAV_WARMING" = true ] && [ "$CLAM_STATE" = "starting" ]; then
  echo "  [WARN] ${PREFIX}-clamav warming signatures (status=starting); document uploads remain fail-closed until ready."
else
  echo "  [FAIL] ${PREFIX}-clamav status=${CLAM_STATE}." >&2
  exit 1
fi

# 5. Loopback checks for Backend API (:3000) and Web SSR (:4173)
curl -fsS http://127.0.0.1:3000/health | jq -e '.status == "healthy" or .status == "ok"' >/dev/null
echo "  [OK] 127.0.0.1:3000/health -> 200 OK"

curl -fsS http://127.0.0.1:4173/healthz >/dev/null
echo "  [OK] 127.0.0.1:4173/healthz -> 200 OK"

# 6. Metrics endpoint bearer authentication test
METRICS_TOKEN=""
if [ -f "$ENV_FILE" ]; then
  METRICS_TOKEN="$(awk -F= '$1=="METRICS_BEARER_TOKEN"{sub(/^[^=]*=/,""); print; exit}' "$ENV_FILE" || true)"
fi
if [ -n "$METRICS_TOKEN" ]; then
  UNAUTH_CODE="$(curl -sS -o /dev/null -w '%{http_code}' http://127.0.0.1:3000/internal/metrics || echo "000")"
  if [ "$UNAUTH_CODE" != "401" ]; then
    echo "  [FAIL] /internal/metrics without token returned ${UNAUTH_CODE} (expected 401)." >&2
    exit 1
  fi
  AUTH_CODE="$(curl -sS -o /dev/null -w '%{http_code}' -H "Authorization: Bearer ${METRICS_TOKEN}" http://127.0.0.1:3000/internal/metrics || echo "000")"
  if [ "$AUTH_CODE" != "200" ]; then
    echo "  [FAIL] /internal/metrics with token returned ${AUTH_CODE} (expected 200)." >&2
    exit 1
  fi
  echo "  [OK] /internal/metrics requires bearer auth (401 / 200)"
fi

# 7. Host Nginx HTTPS Edge Routing & Admin Isolation Tests
if [ "$ORBIX_ENV" = "production" ] && [ -s "/etc/letsencrypt/live/theorbix.world/fullchain.pem" ]; then
  curl_edge() {
    local host="$1"
    local path="$2"
    curl -sS -o /dev/null -w '%{http_code}' -k --resolve "${host}:443:127.0.0.1" "https://${host}${path}"
  }

  for SPEC in \
    "theorbix.world:/health:200" \
    "theorbix.world:/:200" \
    "theorbix.world:/about:200" \
    "theorbix.world:/robots.txt:200" \
    "theorbix.world:/sitemap.xml:200" \
    "theorbix.world:/api/seo/page?path=/events:200" \
    "theorbix.world:/admin/signin:404" \
    "theorbix.world:/api/admin/auth/csrf:404" \
    "theorbix.world:/internal/metrics:404" \
    "admin.theorbix.world:/admin/signin:200" \
    "admin.theorbix.world:/fonts/typography.css:200" \
    "admin.theorbix.world:/fonts/geist-latin-wght-normal.woff2:200" \
    "admin.theorbix.world:/api/admin/auth/csrf:200" \
    "admin.theorbix.world:/about:404" \
    "admin.theorbix.world:/api/events:404" \
    "admin.theorbix.world:/internal/metrics:404"
  do
    IFS=':' read -r HOST ROUTE EXPECTED <<< "$SPEC"
    ACTUAL="$(curl_edge "$HOST" "$ROUTE")"
    if [ "$ACTUAL" != "$EXPECTED" ]; then
      echo "  [FAIL] https://${HOST}${ROUTE} returned ${ACTUAL}, expected ${EXPECTED}." >&2
      exit 1
    fi
    echo "  [OK] https://${HOST}${ROUTE} -> ${ACTUAL}"
  done
elif [ "$ORBIX_ENV" = "staging" ] && [ -s "/etc/letsencrypt/live/staging.theorbix.world/fullchain.pem" ]; then
  for SPEC in \
    "staging.theorbix.world:/health" \
    "staging.theorbix.world:/about" \
    "staging.theorbix.world:/api/seo/page?path=/events" \
    "admin-staging.theorbix.world:/admin/signin"
  do
    IFS=':' read -r HOST ROUTE <<< "$SPEC"
    ACTUAL="$(curl -sS -o /dev/null -w '%{http_code}' -k --resolve "${HOST}:443:127.0.0.1" "https://${HOST}${ROUTE}")"
    if [ "$ACTUAL" != "200" ]; then
      echo "  [FAIL] https://${HOST}${ROUTE} returned ${ACTUAL}, expected 200." >&2
      exit 1
    fi
    echo "  [OK] https://${HOST}${ROUTE} -> ${ACTUAL}"
  done
else
  CODE="$(curl -sS -o /dev/null -w '%{http_code}' http://127.0.0.1/health || echo "000")"
  if [ "$CODE" != "200" ]; then
    echo "  [FAIL] HTTP bootstrap http://127.0.0.1/health returned ${CODE}." >&2
    exit 1
  fi
  echo "  [OK] HTTP bootstrap /health -> 200 (TLS cert not active yet)"
fi

echo "All Orbix ${ORBIX_ENV} health & security boundary checks passed."
