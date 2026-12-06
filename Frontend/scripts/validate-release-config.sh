#!/usr/bin/env bash
# Validate public build inputs without logging their values.
set -euo pipefail
export LC_ALL=C
bad=0
check() {
  local name="$1" pattern="$2"
  if [[ ! ${!name-} =~ $pattern ]]; then
    printf 'ERROR: Missing or invalid release build variable %s.\n' "$name" >&2
    bad=1
  fi
}

check VITE_API_BASE_URL '^(/api|https://[[:alnum:]][[:alnum:].-]+(:[0-9]+)?(/[^[:space:],]*)?)$'
check SITE_URL '^https://[[:alnum:]-]+(\.[[:alnum:]-]+)+$'
check SEO_INDEXING_ENABLED '^(true|false)$'

exit "$bad"
