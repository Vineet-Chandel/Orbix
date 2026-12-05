#!/usr/bin/env bash
# Uses only dummy configuration and Compose rendering; never starts services or connects to a database.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."

temp="$(mktemp -d)"
trap 'rm -rf "$temp"' EXIT
source infrastructure/scripts/release-refs.sh

commit=abcdef123456
digest="sha256:$(printf '%064d' 0)"
prod="production-sha-${commit}@${digest}"
staging="staging-sha-${commit}@${digest}"
orbix_validate_release_refs production "$commit" "$prod" "$prod"
orbix_validate_release_refs staging "$commit" "$staging" "$staging"
if orbix_validate_release_refs production "$commit" "$prod" "$staging" 2>/dev/null ||
   orbix_validate_release_refs staging "$commit" "$staging" "staging-sha-${commit}" 2>/dev/null ||
   orbix_validate_release_refs staging "$commit" "$staging" "sha-${commit}@${digest}" 2>/dev/null; then
  echo 'FAIL: Wrong-environment, mutable, or legacy release accepted.' >&2
  exit 1
fi
echo 'PASS: Immutable references enforce target isolation and mandatory digests'
source infrastructure/scripts/database-tls.sh
openssl req -x509 -newkey rsa:2048 -nodes -keyout "$temp/ca.key" -out "$temp/ca.crt" -days 1 -subj '/CN=Orbix test CA' >/dev/null 2>&1
orbix_validate_certificate_file "$temp/ca.crt"
printf 'not a certificate' > "$temp/invalid.crt"
for cert in "$temp/missing.crt" "$temp/invalid.crt" "$temp"; do
  if orbix_validate_certificate_file "$cert" 2>/dev/null; then
    echo 'FAIL: Invalid database CA accepted.' >&2; exit 1
  fi
done
echo 'PASS: Host certificate preflight rejects missing and invalid certificates'

validator=Frontend/scripts/validate-release-config.sh
export VITE_API_BASE_URL=/api VITE_FIREBASE_API_KEY="AIza$(printf '%035d' 0)"
export VITE_FIREBASE_AUTH_DOMAIN=orbix-demo.firebaseapp.com VITE_FIREBASE_PROJECT_ID=orbix-demo
export VITE_FIREBASE_STORAGE_BUCKET=orbix-demo.firebasestorage.app VITE_FIREBASE_MESSAGING_SENDER_ID=123456
export VITE_FIREBASE_APP_ID=1:123456:web:abcdef VITE_FIREBASE_MEASUREMENT_ID=G-DUMMY
export SITE_URL=https://theorbix.world SEO_INDEXING_ENABLED=true
bash "$validator"
for key in VITE_API_BASE_URL VITE_FIREBASE_API_KEY VITE_FIREBASE_AUTH_DOMAIN VITE_FIREBASE_PROJECT_ID \
           VITE_FIREBASE_STORAGE_BUCKET VITE_FIREBASE_MESSAGING_SENDER_ID VITE_FIREBASE_APP_ID VITE_FIREBASE_MEASUREMENT_ID; do
  if env -u "$key" bash "$validator" >"$temp/validation.log" 2>&1; then
    echo "FAIL: Accepted missing $key" >&2
    exit 1
  fi
  grep -q "$key" "$temp/validation.log"
done
if VITE_FIREBASE_APP_ID=1:654321:web:abcdef bash "$validator" 2>/dev/null; then
  echo 'FAIL: Accepted mismatched Firebase Sender ID and App ID.' >&2
  exit 1
fi
echo 'PASS: Frontend accepts valid values and rejects each missing input and inconsistent Firebase identifiers'

export REDIS_CACHE_PASSWORD=fixture-cache-pass REDIS_DURABLE_PASSWORD=fixture-durable-pass
export DATABASE_URL=postgresql://fixture@invalid.example/production
export STAGING_DATABASE_URL=postgresql://fixture@invalid.example/staging
export METRICS_BEARER_TOKEN=fixture-metrics
export ORBIX_PROD_ENV_FILE="$temp/backend.env" ORBIX_STAGING_ENV_FILE="$temp/backend.env"
export ORBIX_MONITORING_ENV_FILE="$temp/monitoring.env" EXTERNAL_CLAMD_HOST=192.0.2.50
cat > "$temp/backend.env" <<'FIXTURE'
JWT_SECRET=fixture-jwt
COOKIE_SECRET=fixture-cookie
CSRF_SECRET=fixture-csrf
ADMIN_PASSWORD_PEPPER=fixture-pepper
RAZORPAY_KEY_SECRET=fixture-payment
GHCR_TOKEN=fixture-ghcr
REDIS_CACHE_URL=redis://invalid.example:6379
FIXTURE

for target in production staging; do
  export BACKEND_IMAGE_REF="${target}-sha-${commit}@${digest}" WEB_IMAGE_REF="${target}-sha-${commit}@${digest}"
  rendered="$temp/$target.json"
  docker compose -f "compose.$target.yaml" --profile '*' config --format json > "$rendered"
  jq -e --arg ref "$WEB_IMAGE_REF" --arg target "$target" '
    . as $app | .services as $s |
    ($s.backend.image | endswith(":" + $ref)) and ($s.web.image | endswith(":" + $ref)) and
    ($s.migrate.image == $s.backend.image) and
    ($s.backend.environment.JWT_SECRET == "fixture-jwt") and
    ($s.web.environment | has("JWT_SECRET") or has("COOKIE_SECRET") or has("CSRF_SECRET")
                         or has("ADMIN_PASSWORD_PEPPER") or has("RAZORPAY_KEY_SECRET")
                         or has("GHCR_TOKEN") or has("REDIS_CACHE_URL") | not) and
    ($s.web.environment.METRICS_BEARER_TOKEN == "fixture-metrics") and
    (if $target == "production" then
      ($s.web.environment.DATABASE_URL | endswith("/production")) and ($s.web.environment | has("STAGING_DATABASE_URL") | not)
     else
      ($s.web.environment.STAGING_DATABASE_URL | endswith("/staging")) and
      ($s.web.environment | has("DATABASE_URL") | not) and $s.web.environment.SEO_INDEXING_ENABLED == "false"
     end) and
    (if $target == "production" then "supabase-ca.crt" else "staging-db-ca.crt" end) as $ca |
    ([ $s.backend, $s.web, $s.migrate ] | all(
      .environment.DB_SSL == "true" and .environment.DB_SSL_REJECT_UNAUTHORIZED == "true" and
      .environment.DB_SSL_CA_PATH == ("/etc/ssl/orbix/" + $ca) and
      any(.volumes[]; .type == "bind" and .source == ("/etc/orbix/" + $ca) and
        .target == ("/etc/ssl/orbix/" + $ca) and .read_only == true and .bind.create_host_path == false)
    )) and
    ($s.backend.depends_on.clamav.condition == "service_healthy") and
    ($s.clamav.ports // [] | length == 0) and
    ($s.clamav.healthcheck.test | index("--stream") != null) and
    ($s.clamav.networks | keys | any(endswith("-scanner-egress"))) and
    ($app.networks | to_entries | any((.key | endswith("-scanner-egress")) and (.value.internal != true)))
  ' "$rendered" >/dev/null
  echo "PASS: $target Compose images, SSR allowlist, scanner egress, and scan-backed readiness"
done

export BACKEND_IMAGE_REF="$prod" WEB_IMAGE_REF="$prod"
WEB_DATABASE_URL=postgresql://readonly@invalid.example/web \
  docker compose -f compose.production.yaml -f compose.scanner-external.yaml config --format json |
  jq -e '
    .services.backend.environment.NOTES_CLAMD_HOST == "192.0.2.50" and
    (.services.backend.depends_on | has("clamav") | not) and
    (.services.web.environment.DATABASE_URL | endswith("/web"))
  ' >/dev/null
echo 'PASS: External scanner override and optional dedicated SSR database URL'
docker compose -f compose.yaml config -q
docker compose -f compose.development.yaml config -q
echo 'PASS: Default and development Compose schemas'
