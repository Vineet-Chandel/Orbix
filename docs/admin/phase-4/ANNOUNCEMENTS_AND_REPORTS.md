# Official Announcements & Business Intelligence Reports

## Official Announcements (`orbix_comms`)

- Strictly separate from `public.club_announcements`: only authenticated Orbix administrators can author or publish rows in `orbix_comms.official_announcements`. Club endpoints cannot read or write `orbix_comms`.
- Supports all **11 announcement types** (`platform_update`, `maintenance`, `incident`, `security_alert`, `marketplace_update`, `creator_announcement`, `club_announcement`, `educational_update`, `event_promotion`, `policy_update`, `general`).
- Audience targeting queries Personal, Club, and Creator accounts safely using strict allowlisted criteria while enforcing per-account opt-outs (`account_communication_preferences`) and weekly marketing caps. Essential advisories (`security_alert`, `incident`, `maintenance`, `policy_update`) remain surfaced for safety.
- Markdown inputs are rendered and sanitized server-side (`renderSanitizedAnnouncementHtml`, rejecting `<script>`, event handlers, and unsafe protocols like `javascript:` / `data:`) and sanitized again client-side using DOMPurify (`ALLOW_ARIA_ATTR: false`, `ALLOW_DATA_ATTR: false`, `KEEP_CONTENT: false`).
- Broad external email campaigns (`>= 100` recipients or all 3 public account types) enforce four-eyes peer approval (`approved_by_admin_id IS DISTINCT FROM created_by_admin_id`) plus MFA confirmation.
- Background dispatch (`officialAnnouncementWorker.ts`) claims due schedules safely (`FOR UPDATE SKIP LOCKED`), avoids sending expired stale broadcasts, and respects bounded retries (max 3 attempts). Archiving cancels remaining unsent queued items and discloses clearly that already dispatched emails cannot be recalled.

## Public Workspace Integration (`OfficialAnnouncementsHost`)

Mounted across:
- [`PersonalWorkspaceLayout.tsx`](file:///Users/vineetchandel/Developer/SAAS/Orbix/Frontend/src/app/Dashboard/PersonalWorkspaceLayout.tsx)
- [`ClubDashboardPage.tsx`](file:///Users/vineetchandel/Developer/SAAS/Orbix/Frontend/src/app/Club/ClubDashboardPage.tsx)
- [`EducatorWorkspace.tsx`](file:///Users/vineetchandel/Developer/SAAS/Orbix/Frontend/src/app/Educator/EducatorWorkspace.tsx)

Records deduplicated engagement events (`impression`, `read`, `dismiss`, `cta_click`) and allows users to update consent preferences via `/api/announcements/official/preferences`.

## Business Intelligence Reports (`orbix_reports`)

- Provides all **24 report catalog templates** (`REPORT_CATALOG`) plus custom 14-section builder, custom date bounds, and timezone comparison.
- Async queue processor ([`reportGenerationWorker.ts`](file:///Users/vineetchandel/Developer/SAAS/Orbix/Backend/src/workers/reportGenerationWorker.ts)) persists reproducible point-in-time snapshots (`snapshot_payload`, `data_watermark_at`, `metric_dictionary_version`, `completeness_summary`) and renders:
  - **Branded Multi-Page PDF** (`pdf-lib` with cover banner, executive notes, vector quantitative bar chart, tables, methodology appendix, and footer page numbering)
  - **Multi-Sheet XLSX** (`xlsx` workbook with `Cover`, per-domain sheets, `Methodology`, and strict `=`/`+`/`-`/`@` formula-injection neutralization)
  - **CSV** (formula-safe RFC 4180 export)
  - **Versioned JSON** (`schemaVersion: "orbix-report/v1"`)
- Generated files are written exclusively to non-public `Backend/storage/private_reports/` (gitignored), verified against stored SHA-256 hashes before download, and streamed strictly via authenticated `GET /api/admin/reports/jobs/:id/download`.
- Scheduled reports default to `status = 'paused'` and `email_delivery_enabled = false` (`in_console_only`) until explicitly enabled.
