# Observability, Prometheus Metrics & Grafana Cloud Guide

Orbix pairs zero-socket host metrics + Host Nginx stats + authenticated internal `/internal/metrics` endpoints via **Grafana Alloy (`grafana/alloy:v1.22.0`, `128M` RAM cap)** configured in [`infrastructure/monitoring/alloy/config.alloy`](../../infrastructure/monitoring/alloy/config.alloy).

---

## 1. Scrape Topology

1. **Application Metrics (`Authorization: Bearer <METRICS_BEARER_TOKEN>`)**:
   - `http://backend:3000/internal/metrics` ([`prometheusMetrics.ts`](../../Backend/src/services/observability/prometheusMetrics.ts))
   - `http://web:4173/internal/metrics` ([`webMetrics.ts`](../../Backend/src/services/observability/webMetrics.ts))
   - Host Nginx blocks `/internal/` and `/metrics` externally with **`404`**. Direct unauthenticated internal queries return **`401`**.
2. **Host Nginx Metrics**:
   - `http://host.docker.internal:8080/nginx_status` (`extra_hosts: ["host.docker.internal:host-gateway"]` in `compose.production.yaml`), allowlisted exclusively to `127.0.0.1`, `::1`, `172.28.0.0/24`, `172.29.0.0/24` (and `8080/tcp` denied by UFW).
3. **Container Lifecycle Metrics Without Docker Socket Mount**:
   - Systemd timer `orbix-container-metrics.timer` runs [`host-container-metrics.sh`](../../infrastructure/scripts/host-container-metrics.sh) every 30s and exports `/var/lib/orbix/monitoring/textfile/orbix_containers.prom` (`orbix_container_running`, `orbix_container_healthy`, `orbix_container_restarts_total`, `orbix_container_oom_killed`, `orbix_host_root_avail_bytes`), mounted `:ro` inside Alloy.

---

## 2. Metrics, Alerting & Deploy Annotations

- Exported metrics cover Node runtime (RSS, V8 heap, event loop lag P99), HTTP RED & quantiles, SSR failure totals (`orbix_ssr_failures_total`), DB pool utilization & slow queries (>=500ms), Redis hit rate/memory, ClamAV latency & up status, BullMQ queue states, pending/DLQ email counts, and 24h failure/security counters (`email_delivery_failures`, `upload_failures`, `payment_webhook_failures`, `auth_failures`, `admin_security_events`, `external_provider_failures`).
- Import alert rules from [`infrastructure/monitoring/prometheus-alerts.yml`](../../infrastructure/monitoring/prometheus-alerts.yml).
- `deploy.sh` & `rollback.sh` invoke [`grafana-annotation.sh`](../../infrastructure/scripts/grafana-annotation.sh) (reading `/etc/orbix/monitoring.env` when populated) so deployments appear directly on Grafana dashboards.
