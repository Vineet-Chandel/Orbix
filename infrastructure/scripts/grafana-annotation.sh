#!/usr/bin/env bash
# Posts Deployment or Rollback Marker Annotations to Grafana Cloud (optional)

set -euo pipefail
set +x

ORBIX_ENV="production"
TITLE="Orbix Event"
TEXT=""
TAGS="orbix"

while [ "$#" -gt 0 ]; do
  case "$1" in
    --env)   ORBIX_ENV="${2:?}"; shift 2 ;;
    --title) TITLE="${2:?}"; shift 2 ;;
    --text)  TEXT="${2:?}"; shift 2 ;;
    --tags)  TAGS="${2:?}"; shift 2 ;;
    *) shift 1 ;;
  esac
done

MON_ENV="/etc/orbix/monitoring.env"
if [ ! -f "$MON_ENV" ]; then
  exit 0
fi

GRAFANA_URL="$(awk -F= '$1=="GRAFANA_CLOUD_URL"{sub(/^[^=]*=/,""); print; exit}' "$MON_ENV" || true)"
GRAFANA_TOKEN="$(awk -F= '$1=="GRAFANA_CLOUD_API_TOKEN"{sub(/^[^=]*=/,""); print; exit}' "$MON_ENV" || true)"

if [ -z "$GRAFANA_URL" ] || [ -z "$GRAFANA_TOKEN" ]; then
  exit 0
fi

PAYLOAD="$(jq -nc \
  --arg text "${TITLE}: ${TEXT}" \
  --arg tags "$TAGS" \
  '{text: $text, tags: ($tags | split(","))}')"

curl -fsS -m 5 -X POST \
  -H "Authorization: Bearer ${GRAFANA_TOKEN}" \
  -H "Content-Type: application/json" \
  -d "$PAYLOAD" \
  "${GRAFANA_URL%/}/api/annotations" >/dev/null || echo "WARN: Grafana annotation failed (non-fatal)." >&2
