#!/usr/bin/env bash
# Read only explicit env-file keys, without sourcing secrets or printing them.
orbix_env_value() {
  awk -F= -v k="$2" '$1 == k { sub(/^[^=]*=/, ""); print; exit }' "$1"
}
orbix_release_database_url() {
  local file="$1" target="$2" value
  if [ "$target" = staging ]; then
    value="$(orbix_env_value "$file" STAGING_DATABASE_URL)"
  else
    value="$(orbix_env_value "$file" SUPABASE_DB_URL)"
    [ -n "$value" ] || value="$(orbix_env_value "$file" DATABASE_URL)"
  fi
  [ -n "$value" ] || { echo 'ERROR: Required database URL missing for target.' >&2; return 1; }
  printf '%s' "$value"
}
orbix_release_canonical() {
  local file="$1" target="$2" value
  value="$(orbix_env_value "$file" SEO_ENFORCE_CANONICAL_HOST)"
  [ -n "$value" ] || value=false
  if [ "$target" = staging ]; then value=false; fi
  case "$value" in true|false) printf '%s' "$value";; *) echo 'ERROR: Invalid canonical-host flag.' >&2; return 1;; esac
}
orbix_release_compose() {
  local runtime="$1" manifest="$2" target="$3" sha="$4" snapshot recorded
  recorded="$(orbix_env_value "$manifest" RELEASE_RUNTIME_SNAPSHOT)"
  if [ -n "$recorded" ]; then
    snapshot="${runtime%/}-releases/${target}-${sha}"
    [ "$recorded" = "$snapshot" ] && [ -f "$snapshot/compose.$target.yaml" ] || { echo 'ERROR: Release runtime snapshot missing or mismatched.' >&2; return 1; }
    printf '%s' "$snapshot/compose.$target.yaml"
  else
    # Pre-snapshot manifests retain the installed, hardened Compose schema.
    printf '%s' "$runtime/compose.$target.yaml"
  fi
}
orbix_select_release_manifest() {
  local directory="$1" target="$2" sha="$3" candidate
  for candidate in "$directory/$target-$sha.env" "$directory/$target-current.env" "$directory/$target-previous.env"; do
    if [ -f "$candidate" ] && [ "$(orbix_env_value "$candidate" RELEASE_SHA)" = "$sha" ] && [ "$(orbix_env_value "$candidate" RELEASE_ENV)" = "$target" ]; then
      printf '%s' "$candidate"
      return 0
    fi
  done
  echo 'ERROR: No matching release manifest; historical rollback requires its original configuration.' >&2
  return 1
}
