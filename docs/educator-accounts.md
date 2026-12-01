# Orbix Partner accounts

Personal and Partner are the top-level choices on the existing signup and sign-in pages. Partners choose Club / Community or Educator / Creator. Existing `?tab=club` links continue to work, including links with a referral, college prefill, or return destination. The respective Club or Educator introduction opens before its registration form. Sign-in and account recovery open their forms directly.

## Existing architecture

| Area | Existing implementation |
| --- | --- |
| Personal authentication | The auth routes and signup validator handle passwords, college affiliation, email codes, recovery, and OAuth. Personal identity lives in `users`. Redux and the profile endpoint populate the frontend session. |
| Club authentication | Club credentials also use `users` with a club account type. Club registration uses a representative contact email code, then records an application in `club_verification_requests`. Club portal access and status routing depend on the application and `verified_clubs`. Protected club endpoints use the existing account-type guard. |
| Existing verification | The personal connected-platform UI uses platform-specific lookups, profile or stat previews, and a separate ownership confirmation flow. Most adapters check a public profile field with a time-limited code. GitHub uses a distinct OAuth linking flow. The existing YouTube and Instagram social-link entries are link presentation, not proof providers. |
| Sessions and switching | Existing personal and club JWTs, refresh cookies, session revocation, account switching, and guards assume the current types. Educators use an independent opaque, database-backed session cookie so educator credentials cannot enter those routes. The same normalized email may be used once per educator account and independently by existing account types. Educator recovery searches only the educator namespace. |

## Educator permissions and storage

New educators enter account details, verify their email by OTP, and prove ownership of one primary account before registering. Signup offers exactly YouTube, Instagram, Facebook Page, and Twitch. The browser keeps the password in form memory, and the backend hashes it at final submission. A separate HttpOnly signup cookie binds both proofs to a 30-minute attempt. It cannot authenticate to educator routes. Final registration atomically creates the account, platform claim, and session; a conflicting claim rolls back the entire registration. Signing in, recovery, legacy educator links/claims, and club and personal accounts retain their existing behavior.

The ownership badge means Orbix observed the expected code on the bound account or confirmed eligible management access through Facebook authorization. It is not Orbix approval or endorsement. Educators can replace their primary account in Profile & Verification using the registration ownership flow, including Facebook Page authorization.
Migration [073_educator_accounts.sql](../Backend/src/database/migrations/073_educator_accounts.sql) adds:

| Table | Role |
| --- | --- |
| `educator_accounts` | Normalized unique email, bcrypt password hash, creator identity, email verification and consent timestamps, and active/suspended lifecycle |
| `educator_email_challenges` | Purpose-bound, HMAC-protected signup and recovery codes with ten-minute expiry and five attempts |
| `educator_sessions` | Seven-day cookie sessions with only token digests in PostgreSQL |
| `educator_platform_accounts` | One primary link per educator; replacing/removing the link invalidates its challenges and claim |
| `educator_ownership_challenges` | One active challenge per primary link, hashed code, stable provider ID, 15-minute expiry and five checks |
| `verified_educator_platforms` | Verified platform ID, canonical URL, and verification timestamp. A uniqueness constraint permits one claim per provider and external ID |

Migration [075_educator_signup_attempts.sql](../Backend/src/database/migrations/075_educator_signup_attempts.sql) adds only the temporary attempt table and its expiry index. It tracks the normalized address, OTP reference, proof state, and expiry without storing passwords or OAuth access tokens. OTPs expire after 10 minutes, allow five checks, and are consumed on success. Resend is limited to once per 45 seconds and four requests per 15 minutes per address. Platform codes last up to 15 minutes and allow five checks. If a user changes their account or platform, the old proof is invalidated. Expired attempts are cleaned in batches as new codes are sent.

All tables have RLS enabled for hosted Data API isolation. Apply as the trusted backend database role (table owner or an existing role with appropriate RLS bypass). No shared auth or club schema changes are required. Redis caches public preview metadata for two minutes, stores Twitch app tokens briefly, and enforces distributed request limits. Ownership verification always fetches the provider field fresh. Codes for email and social profiles stay outside Redux state.

## Platform capabilities

| Platform | Profile preview | Ownership | Setup and eligibility |
| --- | --- | --- | --- |
| YouTube | Channel name, description, avatar, URL, and rounded subscriber count when returned | Temporary code in the YouTube channel description; rechecked by channel ID | Enable YouTube Data API v3 and set `EDUCATOR_YOUTUBE_API_KEY` to an API-restricted server key. |
| Instagram | Name, biography, avatar, and follower count for eligible public Business or Creator accounts | Temporary code in the profile bio; fresh Business Discovery lookup must return the same stable ID | Set `EDUCATOR_META_API_VERSION`, `EDUCATOR_INSTAGRAM_ACCOUNT_ID` to the source professional Instagram Graph ID, and `EDUCATOR_INSTAGRAM_ACCESS_TOKEN` to an authorized Facebook User access token. Use a source account linked to a Facebook Page. [Meta Business Discovery](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/business_discovery) requires `instagram_basic`, `instagram_manage_insights`, and `pages_read_engagement`. Meta lists additional permissions for Page roles granted through Business Manager. Validate business asset access and App Review/Advanced Access for production as applicable. Personal Instagram accounts are not supported. |
| Facebook Page | Name and canonical Page link from authorized results; no public handle lookup or follower count | Facebook Login; verify management tasks on the chosen Page in `/me/accounts` | Set `EDUCATOR_META_API_VERSION`, `EDUCATOR_FACEBOOK_APP_ID`, `EDUCATOR_FACEBOOK_APP_SECRET`, and `EDUCATOR_FACEBOOK_REDIRECT_URI`. Register the exact HTTPS callback, typically `https://<api-host>/api/educators/signup/facebook/callback`. For Facebook Login for Business set `EDUCATOR_FACEBOOK_CONFIG_ID`, configure a user token and `pages_show_list,pages_read_engagement`. Business-portfolio-owned Pages may additionally require `business_management` and a role in the portfolio. Request App Review/Advanced Access as applicable. |
| Twitch | Channel name, login, bio, avatar, and link | Temporary code in the channel bio; rechecked by Twitch user ID | Register a server-side app in the [Twitch Developer Console](https://dev.twitch.tv/console/apps). Use its Client ID for `EDUCATOR_TWITCH_CLIENT_ID` and generate a client secret for `EDUCATOR_TWITCH_CLIENT_SECRET`. Orbix obtains its app token through the client credentials flow. |

Use the official [YouTube channels resource](https://developers.google.com/youtube/data/reference/rest/v3/channels), [Meta Instagram API collection](https://www.postman.com/meta/instagram/documentation/6yqw8pt/instagram-api), and [Twitch Helix and OAuth documentation](https://dev.twitch.tv/docs/api/reference/) to validate your app's quotas, scopes, and permissions. A configured provider can still return account eligibility, quota, or credential errors. Check the configured accounts with a disposable creator profile before rollout.

YouTube verifies by channel ID and Twitch by Twitch user ID, so a handle change cannot transfer an existing claim. Instagram Business Discovery resolves by handle, and the API compares the returned stable ID before showing preview data for a verified claim. After an Instagram rename, update the saved link and verify the new handle. A creator can release a claim by verifying a replacement through the private account page. For a dispute, contact Orbix support. An authorized operator can inspect the claim and revoke it after independently establishing the facts. Any replacement claimant must still complete a new proof; there is no self-service transfer or staff approval queue.

## Deployment and rollback

1. Verify your environment's exact database target, take the usual backup, and apply the additive migration before deploying the API. On a fresh database apply 073 and 074 first. Use a controlled direct PostgreSQL URL and stop on SQL errors.

   ```sh
   psql "$ORBIX_MIGRATION_DATABASE_URL" -v ON_ERROR_STOP=1 -f Backend/src/database/migrations/075_educator_signup_attempts.sql
   psql "$ORBIX_MIGRATION_DATABASE_URL" -v ON_ERROR_STOP=1 -f Backend/src/database/migrations/076_educator_primary_account.sql
   psql "$ORBIX_MIGRATION_DATABASE_URL" -v ON_ERROR_STOP=1 -f Backend/src/database/migrations/077_educator_platform_metadata.sql
   psql "$ORBIX_MIGRATION_DATABASE_URL" -v ON_ERROR_STOP=1 -f Backend/src/database/migrations/078_educator_connected_platforms.sql
   psql "$ORBIX_MIGRATION_DATABASE_URL" -v ON_ERROR_STOP=1 -f Backend/src/database/migrations/079_educator_platform_edit_target.sql
   psql "$ORBIX_MIGRATION_DATABASE_URL" -v ON_ERROR_STOP=1 -f Backend/src/database/migrations/080_help_ticket_account_source.sql
   psql "$ORBIX_MIGRATION_DATABASE_URL" -v ON_ERROR_STOP=1 -f Backend/src/database/migrations/081_educator_account_preferences.sql
   psql "$ORBIX_MIGRATION_DATABASE_URL" -v ON_ERROR_STOP=1 -f Backend/src/database/migrations/082_educator_twitch_signup_attempts.sql
   ```

2. Configure the existing `JWT_SECRET`, Redis cache and rate-limit connection settings, and the Resend integration (`RESEND_API_KEY`, a verified `RESEND_FROM_EMAIL` domain, and the desired `EMAIL_PROVIDER`). Email codes go through the direct provider path so the challenge body does not enter the email delivery queue. The existing email subsystem handles welcome, password-change, verification, and revocation notifications. Keep the frontend and backend same-site with HTTPS and use Orbix’s existing CORS allowlist for a split-origin deployment.
3. Configure the providers intended for signup. Missing or invalid credentials block registration with that provider; invite users to choose a configured platform. Confirm OTP delivery, proof, duplicate-claim enforcement, recovery, and verification in staging using test accounts. Redact query strings from reverse proxy logs for the Facebook callback; it carries a one-use OAuth code and state.
4. Apply migration 082 to existing Orbix databases before enabling Twitch verification. It allows Twitch on temporary signup and platform-link attempts and preserves existing attempts. Publish the frontend email logo at `https://theorbix.world/orbix-email-logo.png` so email clients can fetch it. Earlier API versions cannot insert active educators without the verified primary-platform reference.

## Validation

From `Backend`, run `npm run test:educators`. Adapter and proof tests use mocked responses. To run the integration case, point `EDUCATOR_TEST_DATABASE_URL` at a disposable local PostgreSQL database named `orbix_educator_test` and `EDUCATOR_TEST_REDIS_URL` at a local disposable Redis database 14. The integration test applies the educator migration and mocks outbound provider and Resend calls. With the backend development dependencies installed, run `npm run test:partners` from `Frontend` for the selector and legacy link tests.

Provider calls in automated tests are mocked. A successful Graph API Explorer association shows the Page-to-Instagram linkage; it does not prove Business Discovery access or exercise signup. Live provider and OTP smoke tests are still required before enabling signup in production.

## Notes Marketplace checkout

1. Apply the notes migrations through 089 before deploying the API. Migration 088 makes new and existing drafts unlisted. Migration 089 stores the buyer's order and download access.
2. In Orbix's Razorpay account, enable automatic capture and register the public HTTPS endpoint `/api/educators/marketplace/razorpay/webhook` for `payment.captured` and `refund.processed`. Set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` on the backend. Keep the webhook secret synchronized with Razorpay. See [Standard Checkout](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps) and [webhook validation](https://razorpay.com/docs/webhooks/validate-test).
3. Verify the order, successful capture, download, and full refund in Test Mode before configuring the production key. The listing price is in INR, and the server snapshots it in paise when it creates the order. Orbix receives the payment. Creator payouts are handled separately.
4. A captured payment grants the buyer access to the last reviewed original even when the listing is unlisted. A processed full refund revokes access. Creators can choose and upload a replacement on the Document step.

## Notes verification

Apply migrations 090 and 098 before deploying the updated API. Migration 090 moves previously unverified published notes to Unlisted. Buyers can still download the last published original. Changes to note content or the original document clear approval and remove the listing from the marketplace. Price-only changes retain approval.

Use the trusted database role to review the submitted revision. List the pending queue and record the revision before reviewing the note:

```sql
SELECT id, revision, title, verification_requested_at
FROM public.educator_notes
WHERE NOT verified AND verification_requested_at IS NOT NULL
ORDER BY verification_requested_at, id
LIMIT 50;
```

Bind the note ID and the exact revision reviewed to this statement. If no row is returned, reopen the note and review its latest submission.

```sql
UPDATE public.educator_notes
SET verified = true
WHERE id = $1 AND revision = $2
  AND verification_requested_at IS NOT NULL AND NOT verified
RETURNING id, revision, verified, status;
```

Approval leaves the note unlisted until the creator publishes it. To reject a pending submission, use the trusted database role and bind the same ID and exact reviewed revision:

```sql
UPDATE public.educator_notes
SET status = 'unlisted', verification_requested_at = NULL, verification_rejected_at = now()
WHERE id = $1 AND revision = $2
  AND verification_requested_at IS NOT NULL AND NOT verified
RETURNING id, revision, verification_rejected_at;
```

The creator sees Rejected until they submit again or replace the document. To revoke an existing approval, set `verified = false` for the reviewed ID and revision. The database takes the listing down immediately.
