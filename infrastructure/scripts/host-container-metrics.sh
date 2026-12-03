#!/usr/bin/env bash
# Exports Docker container lifecycle metrics to Alloy's textfile directory (/var/lib/orbix/monitoring/textfile)
# without mounting /var/run/docker.sock inside any container.

set -euo pipefail

TEXTFILE_DIR="${ORBIX_TEXTFILE_DIR:-/var/lib/orbix/monitoring/textfile}"
OUT_FILE="${TEXTFILE_DIR}/orbix_containers.prom"
TMP_FILE="${TEXTFILE_DIR}/.orbix_containers.prom.$$"

mkdir -p "$TEXTFILE_DIR"
trap 'rm -f "$TMP_FILE"' EXIT

{
  echo "# HELP orbix_container_running Whether an Orbix container is currently running (1=yes, 0=no)"
  echo "# TYPE orbix_container_running gauge"
  echo "# HELP orbix_container_healthy Whether an Orbix container healthcheck reports healthy (1=yes, 0=no)"
  echo "# TYPE orbix_container_healthy gauge"
  echo "# HELP orbix_container_restarts_total Container restart count observed from Docker Engine"
  echo "# TYPE orbix_container_restarts_total gauge"
  echo "# HELP orbix_container_oom_killed Whether Docker recorded OOMKilled for the container (1=yes, 0=no)"
  echo "# TYPE orbix_container_oom_killed gauge"

  IDS="$(docker ps -a --filter 'name=^orbix-' --format '{{.ID}}' || true)"
  if [ -n "$IDS" ]; then
    # shellcheck disable=SC2086
    docker inspect $IDS | jq -r '.[] |
      (.Name | ltrimstr("/")) as $name |
      (if .State.Running then 1 else 0 end) as $running |
      (if (.State.Health.Status // "none") == "healthy" then 1 else 0 end) as $healthy |
      (.RestartCount // 0) as $restarts |
      (if .State.OOMKilled then 1 else 0 end) as $oom |
      "orbix_container_running{container=\"\($name)\"} \($running)",
      "orbix_container_healthy{container=\"\($name)\"} \($healthy)",
      "orbix_container_restarts_total{container=\"\($name)\"} \($restarts)",
      "orbix_container_oom_killed{container=\"\($name)\"} \($oom)"
    '
  fi

  ROOT_FREE_BYTES="$(df -B1 --output=avail / | tail -n 1 | tr -d ' ')"
  echo "# HELP orbix_host_root_avail_bytes Available bytes on root filesystem"
  echo "# TYPE orbix_host_root_avail_bytes gauge"
  echo "orbix_host_root_avail_bytes ${ROOT_FREE_BYTES:-0}"
} > "$TMP_FILE"

chmod 0644 "$TMP_FILE"
mv -f "$TMP_FILE" "$OUT_FILE"
