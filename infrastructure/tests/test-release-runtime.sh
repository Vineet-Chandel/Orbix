#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
source infrastructure/scripts/release-runtime.sh
work="$(mktemp -d)"; trap 'rm -rf "$work"' EXIT
printf 'SUPABASE_DB_URL=postgresql://fixture@invalid.example/prod\n' > "$work/env"
[[ "$(orbix_release_database_url "$work/env" production)" == */prod ]]
! orbix_release_database_url "$work/env" staging >/dev/null 2>&1
printf 'DATABASE_URL=postgresql://fixture@invalid.example/other\nSTAGING_DATABASE_URL=postgresql://fixture@invalid.example/stage\n' >> "$work/env"
[[ "$(orbix_release_database_url "$work/env" production)" == */prod ]]
[[ "$(orbix_release_database_url "$work/env" staging)" == */stage ]]
printf 'DATABASE_URL=postgresql://fixture@invalid.example/fallback\n' > "$work/env"
[[ "$(orbix_release_database_url "$work/env" production)" == */fallback ]]
[[ "$(orbix_release_canonical "$work/env" production)" == false ]]
printf 'SEO_ENFORCE_CANONICAL_HOST=true\n' >> "$work/env"
[[ "$(orbix_release_canonical "$work/env" production)" == true ]]
[[ "$(orbix_release_canonical "$work/env" staging)" == false ]]
sha=aaaaaaaaaaaa; runtime="$work/runtime"; snap="$runtime-releases/production-$sha"
mkdir -p "$snap"; touch "$snap/compose.production.yaml"
printf 'RELEASE_RUNTIME_SNAPSHOT=%s\nSEO_ENFORCE_CANONICAL_HOST=true\n' "$snap" > "$work/manifest"
[[ "$(orbix_release_compose "$runtime" "$work/manifest" production "$sha")" == "$snap/compose.production.yaml" ]]
! orbix_release_compose "$runtime" "$work/manifest" production bbbbbbbbbbbb >/dev/null 2>&1
printf 'RELEASE_SHA=aaaaaaaaaaaa\n' > "$work/manifest"
[[ "$(orbix_release_compose "$runtime" "$work/manifest" production "$sha")" == "$runtime/compose.production.yaml" ]]
mkdir -p "$work/manifests"
printf 'RELEASE_SHA=aaaaaaaaaaaa\nRELEASE_ENV=production\nSEO_ENFORCE_CANONICAL_HOST=false\n' > "$work/manifests/production-previous.env"
printf 'RELEASE_SHA=bbbbbbbbbbbb\nRELEASE_ENV=production\nSEO_ENFORCE_CANONICAL_HOST=true\n' > "$work/manifests/production-current.env"
[[ "$(orbix_select_release_manifest "$work/manifests" production aaaaaaaaaaaa)" == "$work/manifests/production-previous.env" ]]
! orbix_select_release_manifest "$work/manifests" staging aaaaaaaaaaaa >/dev/null 2>&1
! orbix_select_release_manifest "$work/manifests" production cccccccccccc >/dev/null 2>&1
cp "$work/manifests/production-previous.env" "$work/manifests/production-aaaaaaaaaaaa.env"
[[ "$(orbix_select_release_manifest "$work/manifests" production aaaaaaaaaaaa)" == "$work/manifests/production-aaaaaaaaaaaa.env" ]]
python3 infrastructure/tests/test-runtime-bundle.py
printf 'PASS: DB aliases, staging isolation, canonical policy, runtime snapshots and extraction safety\n'
