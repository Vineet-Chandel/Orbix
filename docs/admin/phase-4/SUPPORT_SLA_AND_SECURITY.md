# Customer Support, SLA Clock & Strict Note Isolation

## Unified Helpdesk Across All 3 Public Accounts

Customer Support ([`supportService.ts`](file:///Users/vineetchandel/Developer/SAAS/Orbix/Backend/src/services/adminBusiness/supportService.ts) & [`helpRoutes.ts`](file:///Users/vineetchandel/Developer/SAAS/Orbix/Backend/src/Routes/help/helpRoutes.ts)) unifies ticket submission and resolution across:

- **Personal Accounts** (`HelpCenterView` in Settings -> links `note_order`, `folder_order`, `certificate`)
- **Club Accounts** (`HelpCenterView` embedded inside `ClubSettingDetailView` -> links `club`, `event`, `certificate`)
- **Creator / Educator Accounts** (`HelpCenterView` with `X-Orbix-Educator: 1` -> links creator financial transactions)

## Canonical Ticket Categories & Lifecycle

All 15 Orbix public support categories are validated on backend intake (`account_auth`, `personal_profile`, `student_verification`, `connected_profiles`, `orbix_score`, `leaderboards`, `clubs`, `events`, `certificates`, `creator_workspace`, `marketplace`, `payments_refunds`, `bug_report`, `feature_request`, `security_privacy`) alongside 3 legacy migration-007 compatibility aliases.

Lifecycle transitions obey `ALLOWED_SUPPORT_TRANSITIONS`:
- Resolved / closed tickets cannot be silently modified without explicit transition to `reopened` (authenticated ticket owners may reopen anytime via `/api/help/tickets/:id/reopen` and rate via `/api/help/tickets/:id/feedback`).
- Optimistic concurrency (`version` column + `FOR UPDATE`) prevents race conditions when claiming, reassigning, or resolving tickets.

## SLA Snapshot & Pause Rules

- At ticket creation, active `orbix_support.sla_policies` are **snapshotted into `sla_policy_snapshot`**, and `first_response_due_at` / `resolution_due_at` are calculated via [`addSlaMinutes`](file:///Users/vineetchandel/Developer/SAAS/Orbix/Backend/src/services/adminBusiness/businessShared.ts) in **Mon–Sat 09:00–19:00 `Asia/Kolkata`** business hours (or `elapsed` mode when configured).
- Moving a ticket into `waiting_on_user` automatically pauses the SLA clock (`sla_paused_at`); customer replies or status transitions out of `waiting_on_user` shift deadlines forward by exact paused seconds (`sla_paused_seconds`).

## Strict Security Boundary: Public vs Internal Notes

- Customer-facing replies live in `public.help_ticket_messages` (`sender_type = 'support'`).
- Administrator internal investigation notes live exclusively in `orbix_support.ticket_internal_notes`.
- Public endpoints (`GET /api/help/tickets`, `GET /api/help/tickets/:id`) project explicit non-sensitive columns (`SELECT *` removed) and are verified by automated security tests (`adminBusinessSecurity.test.ts`) never to expose internal notes.
