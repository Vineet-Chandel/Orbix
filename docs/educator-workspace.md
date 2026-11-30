# Educator workspace

Educator sign-in lands at `/educator`. Signup opens `/educator/status` with the verified primary platform from registration. The workspace has Overview, Notes, Roadmaps, Blogs, Analytics, Profile, and Settings. The existing deep link `/educator/status` opens Profile. The mobile dock groups Notes, Roadmaps, and Blogs under Content. The mobile navigation is outside the scrolling panel and uses Orbix’s toast clearance.

## Reused systems

Educator sessions and the ownership challenge remain separate from Personal and Club auth. The workspace uses the educator cookie and RTK Query. Personal Explore already uses server-side filters and sorting, a Redux request guard and a separate developer carousel inside profile inspection. The main catalog uses server offsets with a fixed ID tie-breaker. It requests 10, then up to 20 more per click. Legacy numbered pages remain available to the carousel and other callers. Offset pagination can shift as scores or account visibility change. The client deduplicates results and resets on filter changes.

The public blog collection is `/blogs`, with `/blog` as its alias. The AWS Launchpad workbook and its chapters retain their existing `/blog/:hoster/:blogName` URLs, SEO, and publication-level likes keyed by hoster and blog name. The collection uses a published-source list for the workbook. A future educator source should append verified published results without changing these keys or displaying empty filters.

Existing club event engagement uses unique likes, Redis counts, and distinct share semantics. Existing blog likes use an authenticated unique publication/user row. Existing media features use signed uploads and permission checks. Those systems remain the references for the future content phase.

## Privacy and analytics

Profiles are private by default. In Profile, an owner can edit their creator name, teaching category, and bio, preview the visitor page, and publish or make it private. Settings also offers a visibility toggle. Public discovery and SSR require a published profile, an active and email-verified account, and a creator name. A random UUID stays stable across visibility changes. Owners can choose one verified platform to show or leave all linked platforms private. A selection is tied to the verified account and can be saved in a private draft. Replacing the primary platform clears consent for the old record through the foreign key. A visible badge represents stored platform ownership proof as of the recorded date. Public data is allowlisted and excludes private account identifiers, email and session fields. Public profile copy-link and native share actions are not counted. The phase-one provider avatars were private previews. Public profiles use an illustration until there is explicit avatar publication.

Analytics measures recorded public profile visits. The browser reports an open only after loading a public profile for a signed-in viewer. The API counts only authenticated Personal accounts and suppresses repeats for the same viewer, profile and UTC day with a short-lived keyed Redis digest. PostgreSQL stores daily counts by educator, without viewer IDs. The most recent 7, 30 or 90 UTC dates include today. Totals are approximate during Redis or database interruptions. The same account may contribute on multiple days, so a range total is not a unique visitor count. Owner requests derive the educator ID from the session. Profile visit traffic does not imply content engagement or referral attribution.

Production SSR returns public profile title, description and canonical metadata only for eligible profiles. Public profile HTML and data are served with no-store, and unlisted profiles return 404 on the next request. Individual educator profiles are outside the generated sitemap in this phase.

## Migration

Apply educator migrations 073 through 078 in order. Coordinate the 076 migration with the new API deployment. Earlier API versions cannot create accounts under the new primary-platform constraint.

Apply migration 085 on databases with earlier educator workspace schemas. It ensures the public-profile and daily-visit tables exist and adds the platform selection column where needed. Existing profile names, biographies, and visibility settings are preserved. On databases missing that column, educators can select a verified account in Profile to share its link.

Apply [migration 086](../Backend/src/database/migrations/086_educator_profile_branding.sql) after 085 and before deploying the Creator Profile changes. It adds the banner reference and expands About you to 6,500 characters while preserving saved bios. The API uses the existing Cloudinary credentials to store authenticated banner images. The owner can preview the image before saving, and visitors can load it once the profile is public.

Migration 076 associates each active educator with their own verified claim. Existing accounts missing proof enter `verification_required` and can sign in to complete ownership verification. Existing suspended accounts retain their status. Successful replacements clear the previous public-link consent. Educators can enable sharing of their replacement in Profile.

Settings include creator details, email changes with codes to both addresses, password changes, optional email codes at sign-in, session management, and public-profile controls. Password and email changes rotate the current session and revoke other sessions. Replacement proof is bound to the session that started it and commits with the new claim in one transaction.

## Next content phase

| Area | Planned design |
| --- | --- |
| Common | Educator owner, type, stable public slug, title, excerpt, topic/category/tags, optional cover, and draft/published/unpublished/deleted state. Record creation and publication timestamps and check eligibility at each public read. |
| Notes | Private PDF object reference, MIME and byte metadata, size limits, file signature and malware checks where available, and authorized viewing or download. Count authorized download deliveries, independent of page views. |
| Roadmaps | Ordered milestones, steps and validated resource links. Reuse safe rich-text rendering, restrict embeds and enforce ownership on edits. |
| Blogs | On-platform editor, sanitized rendering and calculated reading time. Keep the legacy workbook namespace and use published-only entries for real latest, search, topic and most-liked queries. |
| Engagement | Reuse existing reaction buttons and share patterns when these have a real content consumer. Key reactions by content and Personal account, with idempotent like/unlike, atomic writes, rate limits and indexed counts. Track completed internal sends separately from copy/native share actions. An external share action is independent of a view or receipt. |
| Moderation | Gate removal and reporting on a supported moderation workflow. Enforce creator ownership and exclude suspended, unlisted, removed or unpublished items from discovery and storage access. |

Potential follow-ups include public avatar uploads, following educators, topic collections, and creator-to-learner events. Notes uploads, roadmap creation, blog writing, and their analytics remain Coming soon.


## Primary platform metadata

Migration 077 stores the last successful profile snapshot on the verified claim. The visible workspace checks every 30 seconds and on return to the tab or reconnect. The API reuses successful snapshots for two minutes. Refresh now requests a fresh provider read with a one-minute cooldown per verified account. The saved display name, handle, avatar and link are replaced only when the provider returns the verified external ID. Provider errors and mismatched IDs leave the previous snapshot intact. YouTube and Twitch can be refreshed after a rename by stable ID. Instagram Business Discovery resolves by username. If a rename makes the previous Instagram username stop resolving, verify the updated handle from Profile. Facebook Page refresh requires `EDUCATOR_FACEBOOK_PAGE_READ_TOKEN` with Graph permissions to read the linked Page.


Migration 078 lets a verified educator link additional accounts in Profile. Each link requires the same provider proof as registration, and each provider identity can have only one active claim across Orbix. The primary account appears first. Additional accounts can refresh independently and stay private unless chosen for display on the public profile. Replacing the primary account leaves other linked accounts in place. Legacy X links are hidden. Educators whose primary was verified through X can still sign in and select a supported replacement.
