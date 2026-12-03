#!/usr/bin/env bash
# Authenticates Docker Engine on EC2 to private GitHub Container Registry (ghcr.io)
# Reads the read-only GHCR PAT cleanly from /etc/orbix/ghcr.token (mode 0600, root-owned)
# without exposing tokens in shell history, environment variables, or process arguments.

set -euo pipefail
set +x

ENV_FILE="${1:-/etc/orbix/production.env}"
TOKEN_FILE="${GHCR_TOKEN_FILE:-/etc/orbix/ghcr.token}"

if [ ! -f "$TOKEN_FILE" ] || [ ! -s "$TOKEN_FILE" ]; then
  echo "ERROR: Missing read-only GHCR token file at ${TOKEN_FILE}." >&2
  echo "Create it with a fine-grained PAT having read:packages scope (chmod 0600 root:root)." >&2
  exit 1
fi

GHCR_USER="vineet-chandel"
if [ -f "$ENV_FILE" ]; then
  FOUND_USER="$(awk -F= '$1=="GHCR_USERNAME"{sub(/^[^=]*=/,""); print; exit}' "$ENV_FILE" || true)"
  if [ -n "$FOUND_USER" ]; then
    GHCR_USER="$FOUND_USER"
  fi
fi

docker login ghcr.io -u "$GHCR_USER" --password-stdin < "$TOKEN_FILE" >/dev/null
echo "Authenticated Docker Engine cleanly against ghcr.io (user=${GHCR_USER})."
