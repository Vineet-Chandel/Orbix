#!/usr/bin/env bash
# Forced-Command SSH Dispatcher installed at /usr/local/bin/orbix-ssh-dispatch
# Invoked automatically via ~orbix-deploy/.ssh/authorized_keys `command="..."` restriction.
# Rejects interactive shells, metacharacters, arbitrary file reads, or unapproved commands.

set -euo pipefail

CMD="${SSH_ORIGINAL_COMMAND:-}"
if [ -z "$CMD" ]; then
  echo "ERROR: Interactive SSH shell is disabled for orbix-deploy." >&2
  exit 1
fi

# Reject any shell injection characters
if echo "$CMD" | grep -qE '[;&|`$<>(){}\\]'; then
  echo "ERROR: Prohibited character in SSH command." >&2
  exit 1
fi

read -r -a PARTS <<< "$CMD"
ACTION="${PARTS[0]:-}"

case "$ACTION" in
  deploy-bundle)
    # Format: deploy-bundle <production|staging> <release_sha> <backend_ref> <web_ref> [--skip-migrate]
    ENV_ARG="${PARTS[1]:-}"
    SHA_ARG="${PARTS[2]:-}"
    BACKEND_ARG="${PARTS[3]:-}"
    WEB_ARG="${PARTS[4]:-}"
    OPT_ARG="${PARTS[5]:-}"

    if [ "$ENV_ARG" != "production" ] && [ "$ENV_ARG" != "staging" ]; then
      echo "ERROR: Invalid environment argument." >&2
      exit 1
    fi
    if [ "${#PARTS[@]}" -gt 6 ]; then
      echo "ERROR: Too many deployment arguments." >&2
      exit 1
    fi
    REF_RE="^${ENV_ARG}-sha-[0-9a-f]{12,40}@sha256:[0-9a-f]{64}$"
    if [[ ! "$SHA_ARG" =~ ^[0-9a-f]{12,40}$ || ! "$BACKEND_ARG" =~ $REF_RE || ! "$WEB_ARG" =~ $REF_RE ]]; then
      echo "ERROR: Invalid SHA or environment-scoped immutable image reference." >&2
      exit 1
    fi
    EXTRA_FLAG=""
    if [ -n "$OPT_ARG" ]; then
      if [ "$OPT_ARG" = "--skip-migrate" ]; then
        EXTRA_FLAG="--skip-migrate"
      else
        echo "ERROR: Unsupported option '${OPT_ARG}'." >&2
        exit 1
      fi
    fi

    # Receive compressed runtime ops tarball cleanly from stdin and unpack via restricted staging folder
    STAGE_TGZ="$(mktemp /var/lib/orbix/incoming/bundle.XXXXXX.tgz)"
    trap 'rm -f "$STAGE_TGZ"' EXIT
    head -c 5242881 > "$STAGE_TGZ"
    if [ ! -s "$STAGE_TGZ" ]; then
      echo "ERROR: Empty deployment runtime bundle on stdin." >&2
      exit 1
    fi
    # Guard against oversized payload (> 5 MB)
    SIZE_BYTES="$(stat -c %s "$STAGE_TGZ" 2>/dev/null || wc -c < "$STAGE_TGZ")"
    if [ "$SIZE_BYTES" -gt 5242880 ]; then
      echo "ERROR: Runtime bundle exceeds 5 MB safety limit." >&2
      exit 1
    fi

    sudo -n /opt/orbix/runtime/infrastructure/scripts/deploy.sh \
      --env "$ENV_ARG" \
      --release-sha "$SHA_ARG" \
      --backend-ref "$BACKEND_ARG" \
      --web-ref "$WEB_ARG" \
      --runtime-bundle "$STAGE_TGZ" \
      ${EXTRA_FLAG:+$EXTRA_FLAG}
    ;;

  rollback)
    # Format: rollback <production|staging> [sha|latest-previous] [reason]
    ENV_ARG="${PARTS[1]:-}"
    SHA_ARG="${PARTS[2]:-}"
    REASON_ARG="${PARTS[3]:-ssh-rollback}"
    if [ "$ENV_ARG" != "production" ] && [ "$ENV_ARG" != "staging" ]; then
      echo "ERROR: Invalid environment argument." >&2
      exit 1
    fi
    SAFE_REASON="$(echo "$REASON_ARG" | tr -cd '[:alnum:]._:-')"
    if [ -n "$SHA_ARG" ] && [ "$SHA_ARG" != "latest-previous" ]; then
      if ! echo "$SHA_ARG" | grep -qE '^[a-f0-9]{12,40}$'; then
        echo "ERROR: Invalid rollback SHA format." >&2
        exit 1
      fi
      sudo -n /opt/orbix/runtime/infrastructure/scripts/rollback.sh --env "$ENV_ARG" --to-sha "$SHA_ARG" --reason "${SAFE_REASON:-ssh-rollback}"
    else
      sudo -n /opt/orbix/runtime/infrastructure/scripts/rollback.sh --env "$ENV_ARG" --reason "${SAFE_REASON:-ssh-rollback}"
    fi
    ;;

  healthcheck)
    ENV_ARG="${PARTS[1]:-production}"
    if [ "$ENV_ARG" != "production" ] && [ "$ENV_ARG" != "staging" ]; then
      echo "ERROR: Invalid environment." >&2
      exit 1
    fi
    sudo -n /opt/orbix/runtime/infrastructure/scripts/healthcheck.sh --env "$ENV_ARG"
    ;;

  status)
    ENV_ARG="${PARTS[1]:-production}"
    if [ "$ENV_ARG" != "production" ] && [ "$ENV_ARG" != "staging" ]; then
      echo "ERROR: Invalid environment." >&2
      exit 1
    fi
    sudo -n /opt/orbix/runtime/infrastructure/scripts/status.sh "$ENV_ARG"
    ;;

  *)
    echo "ERROR: Action '${ACTION}' is not permitted." >&2
    exit 1
    ;;
esac
