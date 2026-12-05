#!/usr/bin/env bash
# Safe Application Container Rollback Script for Orbix (GHCR + Host Nginx)
# Reverts backend & web containers cleanly to previous immutable GHCR release/digest.
# Never auto-downgrades PostgreSQL schema (Orbix enforces backward-compatible additive SQL).

set -euo pipefail
set +x

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RUNTIME_DIR="${ORBIX_RUNTIME_DIR:-/opt/orbix/runtime}"

ORBIX_ENV="production"
TARGET_SHA=""
ROLLBACK_REASON="manual-rollback"
ALREADY_LOCKED=false
RESTORE_CURRENT=false

while [ "$#" -gt 0 ]; do
  case "$1" in
    --env)            ORBIX_ENV="${2:?}"; shift 2 ;;
    --to-sha)         TARGET_SHA="${2:?}"; shift 2 ;;
    --reason)         ROLLBACK_REASON="${2:?}"; shift 2 ;;
    --restore-current)    RESTORE_CURRENT=true; shift 1 ;;
    --already-locked) ALREADY_LOCKED=true; shift 1 ;;
    *) echo "ERROR: Unknown argument: $1" >&2; exit 1 ;;
  esac
done

if [ "$(id -u)" -ne 0 ]; then
  echo "ERROR: rollback.sh must run as root." >&2
  exit 1
fi
if [ "$ORBIX_ENV" != "production" ] && [ "$ORBIX_ENV" != "staging" ]; then
  echo "ERROR: --env must be 'production' or 'staging'." >&2
  exit 1
fi

if [ "$ALREADY_LOCKED" = false ]; then
  mkdir -p /var/lock
  exec 9>/var/lock/orbix-deploy.lock
  if ! flock -n 9; then
    echo "ERROR: Deployment lock currently held." >&2
    exit 1
  fi
fi

mkdir -p /var/log/orbix
exec > >(tee -a /var/log/orbix/rollback.log) 2>&1

ENV_FILE="/etc/orbix/${ORBIX_ENV}.env"
COMPOSE_FILE="${RUNTIME_DIR}/compose.${ORBIX_ENV}.yaml"
CURRENT_MANIFEST="/opt/orbix/releases/${ORBIX_ENV}-current.env"
PREVIOUS_MANIFEST="/opt/orbix/releases/${ORBIX_ENV}-previous.env"
HISTORY_LOG="/var/log/orbix/release-history.log"
TARGET_MANIFEST="$(mktemp)"
trap 'rm -f "$TARGET_MANIFEST"' EXIT

source "${SCRIPT_DIR}/release-refs.sh"
source "${SCRIPT_DIR}/release-runtime.sh"
if [ "$RESTORE_CURRENT" = true ]; then
  [ -z "$TARGET_SHA" ] || { echo 'ERROR: Cannot combine --restore-current and --to-sha.' >&2; exit 1; }
  cp -f "$CURRENT_MANIFEST" "$TARGET_MANIFEST"
elif [ -n "$TARGET_SHA" ]; then
  [[ "$TARGET_SHA" =~ ^[0-9a-f]{12,40}$ ]] || { echo "ERROR: Invalid rollback SHA." >&2; exit 1; }
  # Never synthesize a historical manifest by copying today's release configuration.
  MANIFEST="$(orbix_select_release_manifest /opt/orbix/releases "$ORBIX_ENV" "$TARGET_SHA")"
  cp -f "$MANIFEST" "$TARGET_MANIFEST"
else
  if [ ! -f "$PREVIOUS_MANIFEST" ]; then
    echo "ERROR: No previous manifest exists at ${PREVIOUS_MANIFEST}." >&2
    exit 1
  fi
  cp -f "$PREVIOUS_MANIFEST" "$TARGET_MANIFEST"
fi

ROLLBACK_SHA="$(awk -F= '$1=="RELEASE_SHA"{print $2; exit}' "$TARGET_MANIFEST")"
B_REF="$(awk -F= '$1=="BACKEND_IMAGE_REF"{print $2; exit}' "$TARGET_MANIFEST")"
W_REF="$(awk -F= '$1=="WEB_IMAGE_REF"{print $2; exit}' "$TARGET_MANIFEST")"

MANIFEST_ENV="$(awk -F= '$1=="RELEASE_ENV"{print $2; exit}' "$TARGET_MANIFEST")"
if [ "$MANIFEST_ENV" != "$ORBIX_ENV" ]; then
  echo "ERROR: Rollback manifest is missing a matching RELEASE_ENV." >&2
  exit 1
fi
orbix_validate_release_refs "$ORBIX_ENV" "$ROLLBACK_SHA" "$B_REF" "$W_REF"

echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] Rolling back ${ORBIX_ENV} to sha=${ROLLBACK_SHA} (backend=${B_REF}, web=${W_REF})..."

COMPOSE_FILE="$(orbix_release_compose "$RUNTIME_DIR" "$TARGET_MANIFEST" "$ORBIX_ENV" "$ROLLBACK_SHA")"
# Legacy manifests predate trusted-admin canonical host enforcement. Disable the
# public redirect only; Nginx admin isolation and TLS remain mandatory.
CANONICAL_HOST="$(orbix_release_canonical "$TARGET_MANIFEST" "$ORBIX_ENV")"
if ! grep -q "^SEO_ENFORCE_CANONICAL_HOST=" "$TARGET_MANIFEST"; then
  printf "\nSEO_ENFORCE_CANONICAL_HOST=%s\n" "$CANONICAL_HOST" >> "$TARGET_MANIFEST"
fi
orbix_release_database_url "$ENV_FILE" "$ORBIX_ENV" >/dev/null
source "${SCRIPT_DIR}/database-tls.sh"
orbix_validate_database_ca "$ORBIX_ENV"
"${SCRIPT_DIR}/ghcr-login.sh" "$ENV_FILE" || true

COMPOSE_CMD=(
  env -u SEO_ENFORCE_CANONICAL_HOST -u SUPABASE_DB_URL -u DATABASE_URL -u STAGING_DATABASE_URL -u WEB_DATABASE_URL -u BACKEND_IMAGE_REF -u WEB_IMAGE_REF -u GHCR_REGISTRY -u GHCR_OWNER -u GHCR_BACKEND_IMAGE -u GHCR_WEB_IMAGE docker compose
  --project-directory "$RUNTIME_DIR"
  -f "$COMPOSE_FILE"
  --env-file "$ENV_FILE"
  --env-file "$TARGET_MANIFEST"
)

"${COMPOSE_CMD[@]}" config -q
"${COMPOSE_CMD[@]}" pull backend web
orbix_probe_candidate_database_tls
"${COMPOSE_CMD[@]}" up -d --no-deps --remove-orphans backend web

"${SCRIPT_DIR}/healthcheck.sh" --env "$ORBIX_ENV" --wait-seconds 90

if [ "$RESTORE_CURRENT" = false ]; then
  if [ -f "$CURRENT_MANIFEST" ]; then
    cp -f "$CURRENT_MANIFEST" "$PREVIOUS_MANIFEST"
  fi
  install -m 0600 "$TARGET_MANIFEST" "$CURRENT_MANIFEST"
fi

printf '%s | rollback | env=%s | sha=%s | backend=%s | web=%s | reason=%s\n' \
  "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$ORBIX_ENV" "$ROLLBACK_SHA" "$B_REF" "$W_REF" "$ROLLBACK_REASON" \
  >> "$HISTORY_LOG"

"${SCRIPT_DIR}/grafana-annotation.sh" \
  --env "$ORBIX_ENV" \
  --title "Orbix Rollback (${ORBIX_ENV})" \
  --text "Reverted to sha=${ROLLBACK_SHA} (${ROLLBACK_REASON})" \
  --tags "orbix,rollback,${ORBIX_ENV}" || true

echo "Rollback completed cleanly. NOTE: Additive DB migrations were NOT downgraded."
