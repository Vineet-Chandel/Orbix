#!/usr/bin/env bash
# Shared deployment / rollback reference validation. Source this file, do not execute it.
orbix_validate_release_refs() {
  local target="$1" sha="$2" backend="$3" web="$4"
  local ref_pattern="^${target}-sha-[0-9a-f]{12,40}@sha256:[0-9a-f]{64}$"
  if [[ ! "$target" =~ ^(production|staging)$ ]] ||
     [[ ! "$sha" =~ ^[0-9a-f]{12,40}$ ]] ||
     [[ ! "$backend" =~ $ref_pattern || ! "$web" =~ $ref_pattern ]]; then
    echo 'ERROR: Expected a release SHA and two environment-matched, digest-pinned image references.' >&2
    return 1
  fi
}
