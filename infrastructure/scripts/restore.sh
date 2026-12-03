#!/usr/bin/env bash
# Restores EC2-local durable state (Host /etc/letsencrypt certs, release pointers, Redis durable data)
# from a checksummed archive created by backup.sh.
#
# Usage:
#   sudo ./restore.sh --env production --archive /var/lib/orbix/backups/orbix-production-state-YYYYMMDDTHHMMSSZ.tar.gz

set -euo pipefail
set +x

ORBIX_ENV="production"
ARCHIVE=""
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RUNTIME_DIR="${ORBIX_RUNTIME_DIR:-/opt/orbix/runtime}"

while [ "$#" -gt 0 ]; do
  case "$1" in
    --env)     ORBIX_ENV="${2:?}"; shift 2 ;;
    --archive) ARCHIVE="${2:?}"; shift 2 ;;
    *) echo "ERROR: Unknown argument: $1" >&2; exit 1 ;;
  esac
done

: "${ARCHIVE:?--archive path is required}"
if [ ! -f "$ARCHIVE" ]; then
  echo "ERROR: Archive not found: ${ARCHIVE}" >&2
  exit 1
fi

if [ -f "${ARCHIVE}.sha256" ]; then
  (cd "$(dirname "$ARCHIVE")" && sha256sum -c "$(basename "$ARCHIVE").sha256")
fi

STAGE_DIR="$(mktemp -d)"
trap 'rm -rf "$STAGE_DIR"' EXIT
tar -C "$STAGE_DIR" -xzf "$ARCHIVE"

VOLUME_NAME="$([ "$ORBIX_ENV" = "production" ] && echo "orbix-production_orbix_redis_durable_data" || echo "orbix-staging_orbix_staging_redis_durable")"
ENV_FILE="/etc/orbix/${ORBIX_ENV}.env"
CURRENT_MANIFEST="/opt/orbix/releases/${ORBIX_ENV}-current.env"
COMPOSE_FILE="${RUNTIME_DIR}/compose.${ORBIX_ENV}.yaml"

COMPOSE_ARGS=(-f "$COMPOSE_FILE" --env-file "$ENV_FILE")
if [ -f "$CURRENT_MANIFEST" ]; then
  COMPOSE_ARGS+=(--env-file "$CURRENT_MANIFEST")
fi

if [ -f "$ENV_FILE" ] && [ -f "$CURRENT_MANIFEST" ]; then
  docker compose "${COMPOSE_ARGS[@]}" stop backend web redis-durable || true
fi

if [ -d "${STAGE_DIR}/letsencrypt" ]; then
  mkdir -p /etc/letsencrypt
  cp -a "${STAGE_DIR}/letsencrypt/." /etc/letsencrypt/
fi

if [ -d "${STAGE_DIR}/releases" ]; then
  mkdir -p /opt/orbix/releases
  cp -a "${STAGE_DIR}/releases/." /opt/orbix/releases/
fi

if [ -d "${STAGE_DIR}/redis-durable" ]; then
  docker volume create "$VOLUME_NAME" >/dev/null
  VOL_PATH="$(docker volume inspect --format '{{.Mountpoint}}' "$VOLUME_NAME")"
  rm -rf "${VOL_PATH:?}/"*
  cp -a "${STAGE_DIR}/redis-durable/." "${VOL_PATH}/"
fi

if [ -f "$ENV_FILE" ] && [ -f "$CURRENT_MANIFEST" ]; then
  docker compose "${COMPOSE_ARGS[@]}" up -d redis-durable backend web
  nginx -t && systemctl reload nginx || true
  "${SCRIPT_DIR}/healthcheck.sh" --env "$ORBIX_ENV" --wait-seconds 90 --allow-clamav-warming
fi

echo "EC2 durable state restored cleanly from ${ARCHIVE}."
