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
check VITE_FIREBASE_API_KEY '^AIza[[:alnum:]_-]{35}$'
check VITE_FIREBASE_AUTH_DOMAIN '^[[:alnum:]-]+(\.[[:alnum:]-]+)+$'
check VITE_FIREBASE_PROJECT_ID '^[a-z][a-z0-9-]{4,28}[a-z0-9]$'
check VITE_FIREBASE_STORAGE_BUCKET '^[[:alnum:]_-]+(\.[[:alnum:]_-]+)+$'
check VITE_FIREBASE_MESSAGING_SENDER_ID '^[0-9]+$'
check VITE_FIREBASE_APP_ID '^1:[0-9]+:web:[a-f0-9]+$'
check VITE_FIREBASE_MEASUREMENT_ID '^G-[A-Z0-9]+$'
check SITE_URL '^https://[[:alnum:]-]+(\.[[:alnum:]-]+)+$'
check SEO_INDEXING_ENABLED '^(true|false)$'

if [[ ${VITE_FIREBASE_APP_ID-} =~ ^1:([0-9]+):web: ]] &&
   [[ ${BASH_REMATCH[1]} != "${VITE_FIREBASE_MESSAGING_SENDER_ID-}" ]]; then
  echo 'ERROR: Firebase App ID and Messaging Sender ID do not match.' >&2
  bad=1
fi
exit "$bad"
