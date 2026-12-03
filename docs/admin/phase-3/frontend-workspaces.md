# Administration workspace coverage

Phase 3 pages use the existing `AdminProtectedRouteGuard`, `AdminWorkspaceLayout`, administrative cookie and CSRF client, filter and theme provider, and lazy ECharts renderer. Phase 2 keeps its own routes. The management API owns all records, available actions, review status and counts.

| Workspace | Directory and inspection focus | Existing foundation |
| --- | --- | --- |
| Users & Accounts | Typed account identifiers, identity, verification and activity | Admin identity guard and Phase 2 accounts metrics |
| Clubs | Club directory, pending verification and institutional records | Phase 2 workspace and club metrics |
| Events | Publication, registrations, attendance, certificates and reports | Phase 2 event metrics |
| Creators | Creator directory, connected platforms, verification, publishing and earnings | Phase 2 creator metrics |
| Marketplace | Listing or folder review, stored document checks, and order inspection | Phase 2 marketplace and financial metrics |
| Certificates | Credential registry, generation jobs and revocation history | Phase 2 certificate metrics |
| Leaderboards | Ranked developers, score evidence and recalculation | Phase 2 leaderboard metrics |
| Connected Profiles | Provider adoption, verification, synchronization and conflicts | Phase 2 platform metrics |

Directories use server-side filters and stable server pagination. A detail deep link identifies one record and its administrative actions. A command uses the current record version, reviews its declared effects, submits a reason and uses fresh authentication when required. Metric and detail coverage depends on the data and controls exposed by the corresponding protected API.
