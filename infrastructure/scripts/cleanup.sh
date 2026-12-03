#!/usr/bin/env bash
# Safe Disk Cleanup for 23 GB Host Storage
# Removes dangling Docker layers, stopped one-off containers, and stale GHCR tags
# while preserving images referenced by running containers + current/previous manifests.

set -euo pipefail

ORBIX_ENV="production"
while [ "$#" -gt 0 ]; do
  case "$1" in
    --env) ORBIX_ENV="${2:?}"; shift 2 ;;
    *) echo "ERROR: Unknown argument: $1" >&2; exit 1 ;;
  esac
done

echo "Disk usage BEFORE cleanup:"
df -h /

docker container prune -f --filter "until=1h"
docker builder prune -f --filter "until=24h"
docker image prune -f --filter "until=24h"

KEEP_IDS_FILE="$(mktemp)"
trap 'rm -f "$KEEP_IDS_FILE"' EXIT

docker ps -a --format '{{.Image}}' > "$KEEP_IDS_FILE"
for MANIFEST in "/opt/orbix/releases/${ORBIX_ENV}-current.env" "/opt/orbix/releases/${ORBIX_ENV}-previous.env"; do
  if [ -f "$MANIFEST" ]; then
    REG="$(awk -F= '$1=="GHCR_REGISTRY"{print $2}' "$MANIFEST")"
    OWNER="$(awk -F= '$1=="GHCR_OWNER"{print $2}' "$MANIFEST")"
    BREPO="$(awk -F= '$1=="GHCR_BACKEND_IMAGE"{print $2}' "$MANIFEST")"
    WREPO="$(awk -F= '$1=="GHCR_WEB_IMAGE"{print $2}' "$MANIFEST")"
    BREF="$(awk -F= '$1=="BACKEND_IMAGE_REF"{print $2}' "$MANIFEST")"
    WREF="$(awk -F= '$1=="WEB_IMAGE_REF"{print $2}' "$MANIFEST")"
    [ -n "$BREF" ] && echo "${REG:-ghcr.io}/${OWNER:-vineet-chandel}/${BREPO:-orbix-backend}:${BREF%%@*}" >> "$KEEP_IDS_FILE"
    [ -n "$WREF" ] && echo "${REG:-ghcr.io}/${OWNER:-vineet-chandel}/${WREPO:-orbix-web}:${WREF%%@*}" >> "$KEEP_IDS_FILE"
  fi
done

docker images --format '{{.Repository}}:{{.Tag}}' | grep -E 'orbix-(backend|web)' | while read -r IMG; do
  if ! grep -qxF "$IMG" "$KEEP_IDS_FILE"; then
    docker rmi "$IMG" >/dev/null 2>&1 || true
  fi
done

echo "Disk usage AFTER cleanup:"
df -h /
