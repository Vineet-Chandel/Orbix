#!/usr/bin/env bash
# Sourced by release operations. Never print database credentials or certificate contents.
orbix_validate_database_ca() {
  local target="${1:?database target required}" certificate
  case "$target" in
    production) certificate=/etc/orbix/supabase-ca.crt ;;
    staging) certificate=/etc/orbix/staging-db-ca.crt ;;
    *) echo "ERROR: Invalid database TLS target." >&2; return 1 ;;
  esac
  orbix_validate_certificate_file "$certificate"
}

orbix_validate_certificate_file() {
  local certificate="${1:?CA certificate required}"
  if [ ! -f "$certificate" ] || [ ! -r "$certificate" ] || [ ! -s "$certificate" ]; then
    echo "ERROR: Database CA missing or unreadable: $certificate" >&2
    return 1
  fi
  if ! openssl x509 -in "$certificate" -noout -checkend 0 >/dev/null 2>&1; then
    echo "ERROR: Database CA is invalid or expired: $certificate" >&2
    return 1
  fi
}

# Runs the candidate image's own resolver as its non-root user using the actual
# Compose mount and environment. A fresh TLS connection also proves trust and
# hostname verification before any schema changes or application replacement.
ORBIX_DB_TLS_PROBE='
import { resolveDatabaseConfig } from "./src/database/config.ts";
import pg from "pg";
let client;
try {
  const config = resolveDatabaseConfig();
  if (!config.ssl || config.ssl.rejectUnauthorized !== true || !config.ssl.ca) throw new Error("TLS policy");
  client = new pg.Client({connectionString: config.connectionString, ssl: config.ssl, connectionTimeoutMillis: 15000, query_timeout: 15000});
  await client.connect();
  await client.query("SELECT 1");
  console.log("Database TLS preflight passed.");
} catch {
  console.error("Database TLS preflight failed (CA, certificate verification, database identity, or connectivity).");
  process.exitCode = 1;
} finally { if (client) await client.end().catch(() => {}); }
'

orbix_probe_candidate_database_tls() {
  local service
  for service in backend web migrate; do
    "${COMPOSE_CMD[@]}" --profile migrate run --rm --no-deps --entrypoint node "$service" \
      --import tsx --input-type=module -e "$ORBIX_DB_TLS_PROBE" || return 1
  done
}
