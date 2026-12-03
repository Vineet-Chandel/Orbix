#!/usr/bin/env bash
# Operator Diagnostic Status Overview for Orbix EC2 Host

set -euo pipefail

ORBIX_ENV="${1:-production}"

echo "=== Host Resources ==="
uptime
free -h
echo ""
df -h / /opt/orbix /var/lib/orbix /var/log/orbix 2>/dev/null || df -h /
echo ""

echo "=== Active Release (${ORBIX_ENV}) ==="
if [ -f "/opt/orbix/releases/${ORBIX_ENV}-current.env" ]; then
  grep -E '^(RELEASE_SHA|GHCR_OWNER|BACKEND_IMAGE_REF|WEB_IMAGE_REF)=' "/opt/orbix/releases/${ORBIX_ENV}-current.env" || true
else
  echo "No current release manifest recorded."
fi
echo ""

echo "=== Host Nginx Status ==="
systemctl is-active nginx || true
nginx -t 2>&1 || true
echo ""

echo "=== Containers ==="
docker ps -a --filter 'name=^orbix-' --format 'table {{.Names}}\t{{.Image}}\t{{.Status}}'
echo ""

echo "=== Container Memory & CPU ==="
RUNNING_IDS="$(docker ps -q --filter 'name=^orbix-' || true)"
if [ -n "$RUNNING_IDS" ]; then
  # shellcheck disable=SC2086
  docker stats --no-stream --format 'table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.MemPerc}}\t{{.PIDs}}' $RUNNING_IDS
fi
echo ""

echo "=== TLS Certificate Status ==="
CERT="/etc/letsencrypt/live/theorbix.world/fullchain.pem"
if [ -f "$CERT" ]; then
  openssl x509 -in "$CERT" -noout -subject -dates
else
  echo "TLS certificate not present at ${CERT}"
fi
