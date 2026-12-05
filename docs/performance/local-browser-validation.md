# Unrestricted Mac release validation (disposable environment only)

The frontend production build is exercised with the real SSR/API server and a loopback HTTPS edge fixture, not Vite dev mode. This fixture is not production Nginx, and does not validate Nginx deployment itself. No production credentials, datasets, OAuth credentials or payment keys may be used. Browser results remain unmeasured until these commands run successfully. Run both baseline and candidate on the same Mac, browser version, isolated fixture data, network/CPU throttling and number of repetitions.

## Terminal 1 — clean local copy and disposable services

From the repository root, run in an unrestricted Mac terminal (Docker Desktop running; Node 22.23.5 or the same Node version for both builds):

```bash
export ORBIX_LAB="$(mktemp -d /tmp/orbix-release-lab.XXXXXX)"
printf '%s\n' "$ORBIX_LAB"
rsync -a --exclude='.git' --exclude='.env*' --exclude='node_modules' --exclude='dist' --exclude='dist-server' --exclude='.DS_Store' ./ "$ORBIX_LAB/"
cd "$ORBIX_LAB"
npm ci --prefix Backend --no-audit --no-fund
npm ci --prefix Frontend --no-audit --no-fund
npm install --prefix "$ORBIX_LAB/browser-tools" --no-audit --no-fund playwright@1.62.0
"$ORBIX_LAB/browser-tools/node_modules/.bin/playwright" install chromium
# These container names and ports are fixed to this disposable lab; stop if already occupied.
docker run --rm -d --name orbix-release-lab-pg -e POSTGRES_USER=orbix -e POSTGRES_PASSWORD=orbix_lab_only -e POSTGRES_DB=orbix_release_test -p 127.0.0.1:55432:5432 postgres:16.16-alpine
docker run --rm -d --name orbix-release-lab-redis -p 127.0.0.1:56379:6379 redis:7.4.12-alpine
until docker exec orbix-release-lab-pg pg_isready -U orbix -d orbix_release_test; do sleep 1; done
docker exec orbix-release-lab-pg createdb -U orbix orbix_educator_test
# Fresh generated fixture secrets. File stays in the temporary directory, not Git.
umask 077
cat > "$ORBIX_LAB/lab.env" <<ENV
export NODE_ENV=production TARGET_ENV=test PORT=3000
export DATABASE_URL=postgresql://orbix:orbix_lab_only@127.0.0.1:55432/orbix_release_test
export SUPABASE_DB_URL=postgresql://orbix:orbix_lab_only@127.0.0.1:55432/orbix_release_test
export DB_SSL=false DB_MIGRATE_ON_STARTUP=true SERVE_FRONTEND=true
export REDIS_URL=redis://127.0.0.1:56379/0 REDIS_CACHE_URL=redis://127.0.0.1:56379/1 REDIS_QUEUE_URL=redis://127.0.0.1:56379/2 REDIS_RATELIMIT_URL=redis://127.0.0.1:56379/3
export FRONTEND_URL=https://orbix-public.test:8443 SITE_URL=https://orbix-public.test:8443 APP_BASE_URL=https://orbix-public.test:8443 BACKEND_URL=https://orbix-public.test:8443
export ADMIN_ALLOWED_ORIGIN=https://orbix-admin.test:8443 SEO_ENFORCE_CANONICAL_HOST=true SEO_INDEXING_ENABLED=false
export JWT_SECRET=$(openssl rand -hex 32) COOKIE_SECRET=$(openssl rand -hex 32) CSRF_SECRET=$(openssl rand -hex 32)
export ADMIN_PASSWORD_PEPPER=$(openssl rand -hex 32) ADMIN_MFA_ENCRYPTION_KEY=$(openssl rand -hex 32) ADMIN_CSRF_SECRET=$(openssl rand -hex 32)
export METRICS_BEARER_TOKEN=$(openssl rand -hex 32)
ENV
# Use a clean environment: do not inherit production-related shell variables.
env -i HOME="$HOME" PATH="$PATH" ORBIX_LAB="$ORBIX_LAB" bash -c 'cd "$ORBIX_LAB"; source lab.env; VITE_API_BASE_URL=/api npm run build --prefix Frontend; cd Backend; node --import tsx src/index.ts'
```

Local fixture PostgreSQL is intentionally non-TLS (`TARGET_ENV=test`), **not a change to production TLS**. The backend startup migrates only this disposable database. Do not run this on an EC2 host. The backend binds port 3000; run on a trusted local network, not an exposed host. Stop if startup requests any real external service credentials. Local certificate/notes upload tests requiring ClamAV must use the disposable local scanner and test assets, not disable scanning. External Google/GitHub callback URL/routing is covered by mock unit tests; actual provider round-trip requires dedicated test OAuth applications and approved callback origins, not production credentials.

## Terminal 2 — isolated HTTPS edge, then fixture provisioning

Set `ORBIX_LAB` to the exact printed directory from Terminal 1.

```bash
cd "$ORBIX_LAB"
openssl req -x509 -nodes -newkey rsa:2048 -days 2 -subj '/CN=orbix-public.test' -keyout lab.key -out lab.crt
node Frontend/scripts/release-local-proxy.mjs lab.crt lab.key
```

In a third terminal, provision a disposable admin using the masked interactive CLI (set `ORBIX_LAB` first):

```bash
cd "$ORBIX_LAB"
env -i HOME="$HOME" PATH="$PATH" ORBIX_LAB="$ORBIX_LAB" bash -c 'cd "$ORBIX_LAB"; source lab.env; cd Backend; npm run admin:create'
```

Provision Personal, approved Club and Creator fixture identities through the isolated application signup/verification workflows or import an independently sanitized fixture database. Do not copy production data or bypass verification/authorization. To exercise verified marketplace content, event creation and certificate export, prepare local published event/note fixtures and an approved club account. These account data prerequisites are not automated by the browser harness. For mail-based verification, use a local test mailbox/provider fixture; do not send real mail.

## Terminal 3 — Playwright

```bash
cd "$ORBIX_LAB"
export PLAYWRIGHT_MODULE="$ORBIX_LAB/browser-tools/node_modules/playwright"
export ORBIX_BENCHMARK_OUTPUT="$ORBIX_LAB/browser-public.json"
node Frontend/scripts/release-browser-benchmark.mjs
# Headed fixture login for four account types, including MFA in the browser.
export ORBIX_ACCOUNT_TESTS=1 ORBIX_BENCHMARK_OUTPUT="$ORBIX_LAB/browser-accounts.json"
# Optionally supply the comma-separated paths of actual local fixtures, e.g.
# export ORBIX_PUBLIC_FIXTURE_PATHS='/events/<local-id>,/clubs/<local-slug>,/educators/<local-id>,/notes/<local-id>'
node Frontend/scripts/release-browser-benchmark.mjs
```

The harness records actual Chromium encoded byte counts, request paths (without query strings or credentials), timestamps, API counts, repeated API paths, synthetic FCP/LCP/CLS, long tasks, a sampled TBT proxy, loader timing, load latency, and manual interaction Event Timing samples. A fixed three-second post-load observation window is used; this is not field INP or Lighthouse TBT. Desktop and mobile use cold browser-cache clearing and a warm repeat, mobile 390×844, 4× CPU throttling, 150ms latency and 200kB/s downstream. Repeat at least three times for both variants and compare medians, keeping fixture population unchanged. The public suite checks the isolated edge's Admin host boundary; production Nginx syntax/isolation is a separate CI check. Add real dynamic fixture paths for meaningful public content rather than asserting nonexistent IDs work. For in-app SPA transitions, manually click from dashboard to a target navigation link in the headed session and record a DevTools Performance trace; document interaction-to-content completion (the harness records document navigation load time, not automatic SPA-ready timing). Review any console/network/overflow/redirect failures; do not classify a manually skipped workflow as passing.

Manual acceptance checklist in the headed session: each account sign-in/session reload; Personal analytics connect/disconnect and Practice/Development; Club Create New Event opens without layout shift, cancel without creating, then locally create and preview a certificate; Creator catalog and buyer preview of a local note; Admin MFA and unauthorized public-host route; verify reduced-motion and failure recovery. Use only isolated fixture data. Export traces without authentication headers or cookies. If a baseline is needed, export `86c6144` into a separate temporary directory with `git archive 86c6144 | tar -xf - -C "$BASELINE"`; copy the same benchmark harness there, build and run with the same disposable setup, keeping the earlier event portal patch equivalent if comparing to the prior artifact baseline. Do not modify the working repository.

## Blocked integration tests

From the clean lab copy with services running:

```bash
cd "$ORBIX_LAB/Backend"
npm run test:admin
EDUCATOR_TEST_DATABASE_URL=postgresql://orbix:orbix_lab_only@127.0.0.1:55432/orbix_educator_test EDUCATOR_TEST_REDIS_URL=redis://127.0.0.1:56379/14 npm run test:educators
node --import tsx --test src/database/config.test.ts src/database/run_migration.test.ts src/services/observability/prometheusMetrics.test.ts
```

The five Admin HTTP tests already use a mock harness and need a permitted loopback listener. Educator integration enforces loopback DB named `orbix_educator_test` and Redis DB 14. The TLS certificate rejection test requires an actual loopback TLS server; run as a normal user, not root (unreadable CA test also needs non-root). CI should run these on its unrestricted runner; provision disposable service containers for educator integration. No production deployment, credentials or database are needed.

Stop the local Node processes with Ctrl-C, then `docker stop orbix-release-lab-pg orbix-release-lab-redis` (only these disposable named containers). Keep the temporary lab for reports, or discard it after reviewing results.

### Additional Backend main-suite database fixtures

The main suite also includes nine Migration 069 tests and one announcement PostgreSQL integration. Run these only in dedicated disposable databases; the migration integration creates and drops public tables. With the lab PostgreSQL container from Terminal 1 running, create the two separate database names (do not reuse production or application fixtures):

```bash
docker exec orbix-release-lab-pg createdb -U orbix orbix_migration_test
docker exec orbix-release-lab-pg createdb -U orbix orbix_announcements_test
cd "$ORBIX_LAB/Backend"
MIGRATION_069_TEST_DATABASE_URL=postgresql://orbix:orbix_lab_only@127.0.0.1:55432/orbix_migration_test \
  node --import tsx --test src/services/verification/migrationIntegration.test.ts
ANNOUNCEMENTS_TEST_DATABASE_URL=postgresql://orbix:orbix_lab_only@127.0.0.1:55432/orbix_announcements_test \
  node --import tsx --test src/services/announcements/announcementPostgres.integration.test.ts
```

The migration fixture no longer attempts an implicit connection to a local default database; a configured but unavailable fixture fails instead of skipping. CI provisions separate service containers for these tests. Their actual results remain pending until an unrestricted environment executes them.
