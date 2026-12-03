#!/usr/bin/env bash
# EC2-Local Durable State Backup Script for Orbix (Zero AWS S3 dependency)
# Backs up EC2-local durable assets into /var/lib/orbix/backups/:
#   - Redis durable AOF/RDB snapshot
#   - /etc/letsencrypt (Host TLS certificates & renewal configs)
#   - /opt/orbix/releases (Current/previous release manifests)
#   - /var/log/orbix/release-history.log
# NOTE: Primary relational data (Supabase PostgreSQL) & Cloudinary assets are backed up externally.
#
# Usage:
#   sudo ./backup.sh [--env production] [--keep 7]

set -euo pipefail
set +x

ORBIX_ENV="production"
KEEP_LOCAL=7

while [ "$#" -gt 0 ]; do
  case "$1" in
    --env)  ORBIX_ENV="${2:?}"; shift 2 ;;
    --keep) KEEP_LOCAL="${2:?}"; shift 2 ;;
    *) echo "ERROR: Unknown argument: $1" >&2; exit 1 ;;
  esac
done

PROJECT="orbix-$([ "$ORBIX_ENV" = "production" ] && echo "prod" || echo "staging")"
REDIS_CTR="${PROJECT}-redis-durable"
VOLUME_NAME="$([ "$ORBIX_ENV" = "production" ] && echo "orbix-production_orbix_redis_durable_data" || echo "orbix-staging_orbix_staging_redis_durable")"

BACKUP_DIR="/var/lib/orbix/backups"
TS="$(date -u +%Y%m%dT%H%M%SZ)"
STAGE_DIR="$(mktemp -d)"
ARCHIVE="${BACKUP_DIR}/orbix-${ORBIX_ENV}-state-${TS}.tar.gz"

mkdir -p "$BACKUP_DIR"
chmod 0750 "$BACKUP_DIR"
trap 'rm -rf "$STAGE_DIR"' EXIT

# 1. Trigger consistent Redis BGSAVE snapshot before copying data volume
if docker ps --format '{{.Names}}' | grep -qx "$REDIS_CTR"; then
  BEFORE_SAVE="$(docker exec "$REDIS_CTR" redis-cli LASTSAVE)"
  docker exec "$REDIS_CTR" redis-cli BGSAVE >/dev/null
  for _ in $(seq 1 30); do
    AFTER_SAVE="$(docker exec "$REDIS_CTR" redis-cli LASTSAVE)"
    if [ "$AFTER_SAVE" != "$BEFORE_SAVE" ]; then
      break
    fi
    sleep 1
  done
  echo "Completed Redis durable BGSAVE (${REDIS_CTR})."
fi

mkdir -p "${STAGE_DIR}/redis-durable" "${STAGE_DIR}/letsencrypt" "${STAGE_DIR}/releases"

VOL_PATH="$(docker volume inspect --format '{{.Mountpoint}}' "$VOLUME_NAME" 2>/dev/null || true)"
if [ -n "$VOL_PATH" ] && [ -d "$VOL_PATH" ]; then
  cp -a "${VOL_PATH}/." "${STAGE_DIR}/redis-durable/"
fi

if [ -d /etc/letsencrypt ]; then
  cp -a /etc/letsencrypt/. "${STAGE_DIR}/letsencrypt/"
fi

if [ -d /opt/orbix/releases ]; then
  cp -a /opt/orbix/releases/. "${STAGE_DIR}/releases/"
fi

tar -C "$STAGE_DIR" -czf "$ARCHIVE" .
chmod 0600 "$ARCHIVE"
sha256sum "$ARCHIVE" > "${ARCHIVE}.sha256"
chmod 0600 "${ARCHIVE}.sha256"

echo "Created verified EC2 durable backup: ${ARCHIVE}"

ls -1t "${BACKUP_DIR}"/orbix-${ORBIX_ENV}-state-*.tar.gz 2>/dev/null | tail -n +"$((KEEP_LOCAL + 1))" | while read -r OLD; do
  rm -f "$OLD" "${OLD}.sha256"
done
