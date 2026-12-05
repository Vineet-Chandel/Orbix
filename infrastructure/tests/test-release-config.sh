#!/usr/bin/env bash
# Uses only dummy configuration and Compose rendering; never starts services or connects to a database.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."

temp="$(mktemp -d)"
trap 'rm -rf "$temp"' EXIT
source infrastructure/scripts/release-refs.sh
docker compose version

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
  if [ "$target" = production ]; then
    export ADMIN_ALLOWED_ORIGIN=https://admin.theorbix.world
  else
    export ADMIN_ALLOWED_ORIGIN=https://admin-staging.theorbix.world
  fi
  export BACKEND_IMAGE_REF="${target}-sha-${commit}@${digest}" WEB_IMAGE_REF="${target}-sha-${commit}@${digest}"
  rendered="$temp/$target.json"
  docker compose -f "compose.$target.yaml" --profile '*' config --format json > "$rendered"
  ruby infrastructure/tests/validate-ca-mounts.rb "$target" "compose.$target.yaml"
  validate_rendered() {
    jq -e --arg ref "$WEB_IMAGE_REF" --arg target "$target" \
      -f infrastructure/tests/validate-rendered-compose.jq "$1" >/dev/null
  }
  validate_rendered "$rendered"

  # Exercise both supported serializer shapes, using the same assertions as
  # the real rendered file. Never allow this to replace source validation.
  jq '(.services.backend, .services.web, .services.migrate).volumes |=
      map(if (.target | endswith("-ca.crt")) then .bind.create_host_path = false else . end)' "$rendered" > "$temp/explicit.json"
  jq '(.services.backend, .services.web, .services.migrate).volumes |=
      map(if (.target | endswith("-ca.crt")) then del(.bind.create_host_path) else . end)' "$temp/explicit.json" > "$temp/omitted.json"
  jq '(.services.backend, .services.web, .services.migrate).volumes |=
      map(if (.target | endswith("-ca.crt")) then del(.bind) else . end)' "$temp/explicit.json" > "$temp/omitted-bind.json"
  validate_rendered "$temp/explicit.json"
  validate_rendered "$temp/omitted.json"
  validate_rendered "$temp/omitted-bind.json"
  for service in backend web migrate; do
    for value in true null; do
      jq --arg service "$service" --argjson value "$value" \
        '(.services[$service].volumes[] | select(.target | endswith("-ca.crt"))).bind.create_host_path = $value' \
        "$temp/explicit.json" > "$temp/unsafe.json"
      if validate_rendered "$temp/unsafe.json" 2>"$temp/diagnostic"; then
        echo "FAIL: $target/$service accepted unsafe rendered create_host_path=$value" >&2; exit 1
      fi
      grep -F "$target/$service rendered Compose: bind.create_host_path" "$temp/diagnostic" >/dev/null
    done
    # JSON is a YAML subset; mutate the parsed original source, preserving
    # every other property, to prove the independent source check fails closed.
    for mutation in missing true null; do
      ruby -r yaml -r json -e 'doc = YAML.safe_load(File.read(ARGV[0]), aliases: true);
        mount = doc.fetch("services").fetch(ARGV[1]).fetch("volumes").find { |v| v.is_a?(Hash) && v["target"].end_with?("-ca.crt") };
        if ARGV[2] == "missing"; mount["bind"].delete("create_host_path");
        else; mount["bind"]["create_host_path"] = (ARGV[2] == "true" ? true : nil); end;
        puts JSON.generate(doc)' "compose.$target.yaml" "$service" "$mutation" > "$temp/unsafe-source.yaml"
      if ruby infrastructure/tests/validate-ca-mounts.rb "$target" "$temp/unsafe-source.yaml" 2>"$temp/diagnostic"; then
        echo "FAIL: $target/$service accepted unsafe source create_host_path=$mutation" >&2; exit 1
      fi
      grep -F "$target/$service source YAML: bind.create_host_path" "$temp/diagnostic" >/dev/null
    done
  done
  echo "PASS: $target CA bind source declarations and explicit/omitted false serialization; unsafe mutations rejected"
  echo "PASS: $target Compose images, SSR allowlist, scanner egress, and scan-backed readiness"
done

export BACKEND_IMAGE_REF="$prod" WEB_IMAGE_REF="$prod"
WEB_DATABASE_URL=postgresql://readonly@invalid.example/web \
  docker compose -f compose.production.yaml -f compose.scanner-external.yaml config --format json |
  jq -e '
    def require($service; $message; $condition):
      if $condition then true else error("FAIL: production/" + $service + " external scanner override: " + $message) end;
    require("backend"; "external scanner hostname mismatch"; .services.backend.environment.NOTES_CLAMD_HOST == "192.0.2.50") and
    require("backend"; "local ClamAV dependency must be removed"; (.services.backend.depends_on | has("clamav") | not)) and
    require("web"; "dedicated SSR database URL mismatch"; (.services.web.environment.DATABASE_URL | endswith("/web")))
  ' >/dev/null
echo 'PASS: External scanner override and optional dedicated SSR database URL'
docker compose -f compose.yaml config -q
docker compose -f compose.development.yaml config -q
echo 'PASS: Default and development Compose schemas'
