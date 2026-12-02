# Orbix Admin Panel — Observability, Operations & Verification Runbook

## 1. Ingestion, Streaming & Rollup Pipelines

| Component | Module | Cadence / Behavior |
| --- | --- | --- |
| HTTP & API Histograms | `apiTelemetryObserver.ts` -> `telemetryCollector.ts` -> `rollupWorker.ts` | Per-request non-blocking ring accumulation; flushed every 15s into `orbix_analytics.api_latency_histograms`; skips `/telemetry`, `/health`, `/admin/live`, `/admin/analytics`, `/admin/dashboard` event emission loops. |
| SQL Query Timing | `Backend/src/database/client.ts` -> `recordDbQueryTimingSample` | Records exact elapsed time around every `query()` invocation (`queriesLastMinute`, `avgQueryMs`, `p95QueryMs`). |
| Real-Time Live Stream | `liveStreamService.ts` + `analyticsEventService.ts` | Emits SSE events (`GET /api/admin/live/stream`) via local `EventEmitter` + Redis Stream `orbix:admin:live:events`. Supports numeric PostgreSQL `sequence_id` replay via `Last-Event-ID` or `?afterSequenceId=`, 15s heartbeats, max 50 global / 4 per-session streams, and automatic mid-stream session revocation (`session_expired`). |
| Incremental Event Rollups | `rollupWorker.ts` | Advances `hourly_event_rollup` and `daily_event_rollup` watermarks every 60s without re-scanning old sequences; dispatches `event_outbox` rows cleanly every 15s. |
| Dependency Health Probes | `dependencyHealthService.ts` | Probes PostgreSQL pool, Redis (`PING` + `INFO stats`/`memory`), `fs.statfs` disk, Resend/SMTP queue backlog, ClamAV TCP `zPING` (when `NOTES_CLAMD_HOST` set), BullMQ 5 queues, analytics watermarks, and config presence for Razorpay/SheerID/Cloudinary/OAuth/Twilio/Gemini every 60s. |
| Retention Pruning | `rollupWorker.ts` (`pruneExpiredRawTelemetry`) | Deletes raw `analytics_events`, `rum_vitals`, `api_latency_histograms`, and `dependency_health_snapshots` older than 90 days (plus processed outbox > 14 days), while retaining `rollup_hourly` and `rollup_daily`. |

## 2. Applying Migration `107`

Startup migrations execute automatically when `DB_MIGRATE_ON_STARTUP=true` (`Backend/src/database/run_migration.ts` runs migrations `>= 071` in order), or explicitly via your release migration step:

```bash
cd Backend && npm run migrate
```

## 3. Troubleshooting Checklist

- **Analytics watermarks show `error` or elevated `lag_seconds`:** Inspect `/admin/analytics/data-quality` -> confirm `orbix_analytics.*` tables exist (`107_admin_phase2_analytics_and_telemetry.sql` applied) and verify DB connectivity.
- **SSE feed disconnects repeatedly:** Check admin idle timeout (default `ADMIN_SESSION_IDLE_TIMEOUT_SECONDS=900` in Phase 1). Remember `/api/admin/live/*` uses `touchIdle: false`, so idle tabs naturally expire after 15 minutes until re-authenticated.
- **Integrations show `Not configured` or `Unknown`:** Expected whenever external credentials (`RAZORPAY_*`, `SHEERID_*`, `NOTES_CLAMD_HOST`, etc.) are absent or lack a safe non-destructive health endpoint.
