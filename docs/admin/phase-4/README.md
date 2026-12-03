# ORBIX Admin Panel — Phase 4: Business Management & Operational Intelligence

Phase 4 adds complete business, financial, customer support, official broadcast, and executive reporting intelligence across all three Orbix public account types (**Personal**, **Club**, and **Creator / Educator**), while strictly preserving Phase 1–3 authentication isolation and metric honesty.

## Navigation & Workspaces (`/admin/*`)

Added under the **BUSINESS · Phase 4** section in [`AdminWorkspaceLayout.tsx`](file:///Users/vineetchandel/Developer/SAAS/Orbix/Frontend/src/admin/AdminWorkspaceLayout.tsx):

| Section | Frontend Route | Backend Prefix | Purpose |
| :--- | :--- | :--- | :--- |
| Finance & Transactions | `/admin/finance/*` | `/api/admin/finance/*` | Marketplace revenue, payments, double-entry ledger, four-eyes refunds, reconciliation, creator liabilities, operating costs |
| Customer Support | `/admin/support/*` | `/api/admin/support/*` | Unified helpdesk inbox, 15 Orbix categories, SLA tracking, isolated internal notes, incident correlation, KB & canned replies |
| Announcements | `/admin/announcements/*` | `/api/admin/announcements/*` | Official Orbix platform broadcasts, targeting all 3 public accounts, Markdown sanitization, outbox delivery diagnostics |
| Reports | `/admin/reports/*` | `/api/admin/reports/*` | 24 report templates, custom builder, async PDF/XLSX/CSV/JSON generation, private authenticated artifact downloads |

## Shared Contracts & Database Schemas

- Shared business contracts & integer-paise monetary policy calculator: [`shared/adminBusiness/contracts.ts`](file:///Users/vineetchandel/Developer/SAAS/Orbix/shared/adminBusiness/contracts.ts), [`shared/adminBusiness/pricing.ts`](file:///Users/vineetchandel/Developer/SAAS/Orbix/shared/adminBusiness/pricing.ts).
- Database schemas introduced under migrations `111`–`114` (all locked down with Row Level Security and `REVOKE ALL` from `anon`/`authenticated`/`service_role`):
  - `orbix_finance` (`111_admin_phase4_finance.sql`)
  - `orbix_support` + non-breaking extensions on `public.help_tickets` & `public.help_ticket_messages` (`112_admin_phase4_support.sql`)
  - `orbix_comms` (`113_admin_phase4_announcements.sql`)
  - `orbix_reports` (`114_admin_phase4_reports.sql`)

## Detailed Module Guides

- [Finance, Double-Entry Ledger & Razorpay Policy](./FINANCE_AND_ACCOUNTING.md)
- [Customer Support, SLA Clock & Public Help Desk](./SUPPORT_SLA_AND_SECURITY.md)
- [Official Announcements, Public Feeds & Business Reports](./ANNOUNCEMENTS_AND_REPORTS.md)
- [Phase 4 Requirement & Test Coverage Matrix](./COVERAGE.md)
