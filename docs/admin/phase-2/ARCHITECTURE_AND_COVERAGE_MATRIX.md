# Orbix Admin Panel — Phase 2 Architecture & Coverage Matrix

## 1. Security & Architectural Boundaries

Phase 2 builds an **isolated, read-only observability and business intelligence console** over `/admin/dashboard`, `/admin/live-activity`, `/admin/analytics`, and `/admin/analytics/:section`, backed by dedicated API routes mounted under `/api/admin/dashboard`, `/api/admin/live`, and `/api/admin/analytics`.

- **Authentication Inheritance:** Every Phase 2 API route enforces `applyAdminSecurityHeaders`, `createEnforceAdminHttpsMiddleware`, and `requireAdminAuthentication` from `Backend/src/middlewares/adminAuth.middleware.ts`. Public Personal, Club, and Creator sessions are always rejected (`401`).
- **Idle Timeout Separation:** Passive live telemetry endpoints (`/api/admin/live/summary`, `/api/admin/live/events`, `/api/admin/live/stream`) pass `{ touchIdle: false }` so background streaming or dashboards never extend the 15-minute idle session window. The SSE stream revalidates the admin session every 15 seconds and emits `event: session_expired` upon expiration or revocation.
- **Strictly Read-Only Boundary:** Phase 2 provides zero user suspension, club modification, refund, email replay, or host/SQL execution controls.
- **Dedicated Analytics Schema:** Migration `107_admin_phase2_analytics_and_telemetry.sql` provisions `orbix_analytics` (`analytics_events`, `event_outbox`, `rollup_hourly`, `rollup_daily`, `api_latency_histograms`, `rum_vitals`, `dependency_health_snapshots`, `analytics_watermarks`, `ingestion_quality_log`) with RLS enabled and `PUBLIC` / `anon` / `authenticated` / `service_role` revoked.

---

## 2. Orbix 24-Domain Coverage Matrix

| Domain Slug | Group | Authoritative Data Sources | Status |
| --- | --- | --- | --- |
| `overview` | Product & Growth | `public.users`, `educator_accounts`, `verified_clubs`, `club_events`, `educator_note_purchases`, `educator_note_folder_purchases`, `orbix_analytics.*` | `implemented_and_verified` |
| `acquisition` | Product & Growth | `public.users`, `educator_accounts`, `orbix_analytics.analytics_events` | `requires_historical_data` (signups live; UTM/RUM builds forward) |
| `users` | Product & Growth | `public.users`, `educator_accounts`, `user_sessions`, `user_privacy_preferences` | `implemented_and_verified` |
| `engagement` | Product & Growth | `user_sessions`, `user_links`, `club_event_registrations`, `resume_analyses`, `user_projects`, `orbix_analytics.rum_vitals` | `implemented_and_verified` |
| `retention` | Product & Growth | `public.users`, `user_sessions` (censors immature cohort cells as `null`) | `implemented_and_verified` |
| `personal` | Domain & Modules | `public.leaderboard_entries`, `public.users` (`Orbix Score v2.0.0`, 6 pillars, excludes `demoFixture`) | `implemented_and_verified` |
| `developer` | Domain & Modules | `public.user_links`, `public.user_github_installations` (16 adapters) | `implemented_and_verified` |
| `colleges` | Domain & Modules | `public.institutions`, `college_verifications`, `college_verification_events`, `institution_verification_requests` | `implemented_and_verified` |
| `clubs` | Domain & Modules | `verified_clubs`, `club_verification_requests`, `club_credibility_snapshots`, `club_announcements` | `implemented_and_verified` |
| `events` | Domain & Modules | `club_events`, `club_event_registrations`, `club_event_stages`, `club_event_stage_submissions`, `club_event_evaluations`, `club_event_likes`, `club_event_shares` | `implemented_and_verified` |
| `certificates` | Domain & Modules | `club_certificates`, `certificate_batches`, `certificate_templates`, `certificate_template_view_history` | `implemented_and_verified` |
| `resumes` | Domain & Modules | `resume_analyses`, `resume_profile_sync_reviews`, `resume_cleanup_queue` (7-dim engine `v3.0.0`) | `implemented_and_verified` |
| `creators` | Domain & Modules | `educator_accounts`, `educator_platform_accounts`, `verified_educator_platforms`, `educator_public_profiles`, `educator_profile_daily_visits` | `implemented_and_verified` |
| `marketplace` | Domain & Modules | `educator_notes`, `educator_note_folders`, `educator_note_likes`, `educator_note_folder_likes`, `educator_note_folder_shares` | `implemented_and_verified` |
| `finance` | Domain & Modules | `educator_note_purchases`, `educator_note_folder_purchases` (INR `price_paise`; commission/fees marked `not_applicable`) | `implemented_and_verified` |
| `frontend` | Technical & Ops | `orbix_analytics.rum_vitals`, `orbix_analytics.analytics_events` (`rum.web_vitals`, `rum.client_error`) | `requires_historical_data` |
| `api` | Technical & Ops | `orbix_analytics.api_latency_histograms`, `telemetryCollector.ts` | `implemented_and_verified` |
| `infrastructure` | Technical & Ops | Node.js OS/process runtime, `monitorEventLoopDelay`, `fs.statfs`, Redis `INFO` | `implemented_and_verified` |
| `database` | Technical & Ops | `pg.Pool` live counters, `pg_database_size`, `pg_stat_activity`, `pg_stat_user_tables`, `query()` latency | `implemented_and_verified` |
| `integrations` | Technical & Ops | Runtime probes + `orbix_analytics.dependency_health_snapshots` | `implemented_and_verified` |
| `security` | Technical & Ops | `account_security_events`, `account_restrictions`, `orbix_admin.admin_audit_logs`, `user_sessions` | `implemented_and_verified` |
| `notifications` | Technical & Ops | `user_notifications`, `workspace_notifications`, `help_tickets` | `implemented_and_verified` |
| `jobs` | Technical & Ops | BullMQ queues, `email_delivery_jobs`, `email_dead_letters`, `resume_cleanup_queue`, `orbix_analytics.event_outbox` | `implemented_and_verified` |
| `data-quality` | Technical & Ops | `orbix_analytics.analytics_watermarks`, `ingestion_quality_log`, `analytics_events` | `implemented_and_verified` |
