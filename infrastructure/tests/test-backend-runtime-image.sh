#!/usr/bin/env bash
# Disposable, network-isolated startup and document-tool smoke test.
set -euo pipefail
image=${1:?usage: test-backend-runtime-image.sh IMAGE [SOURCE_ROOT]}
root="$(cd "$(dirname "$0")/../.." && pwd)"
source_root=${2:-$root}
network="orbix-image-smoke-$$"
db="orbix-image-db-$$"
redis="orbix-image-redis-$$"
container="orbix-image-api-$$"
db_host=fixture-db.test
redis_host=fixture-redis.test
fixture_env=(
    -e NODE_ENV=test -e TARGET_ENV=test -e DB_SSL=false -e DB_MIGRATE_ON_STARTUP=false
    -e "DATABASE_URL=postgresql://orbix:orbix_ci_fixture_only@$db_host:5432/orbix_image_test"
    -e "REDIS_URL=redis://$redis_host:6379" -e "REDIS_CACHE_URL=redis://$redis_host:6379"
    -e "REDIS_QUEUE_URL=redis://$redis_host:6379" -e "REDIS_RATELIMIT_URL=redis://$redis_host:6379"
    -e JWT_SECRET=orbix-fixture-only-signing-key-not-production
)
cleanup() {
    local status=$?
    if [[ "$status" != 0 ]]; then
        docker logs "$container" >&2 || true
        docker logs "$db" >&2 || true
        docker logs "$redis" >&2 || true
    fi
    docker rm -f "$container" "$redis" "$db" >/dev/null 2>&1 || true
    docker network rm "$network" >/dev/null 2>&1 || true
}
trap cleanup EXIT
docker network create --internal "$network" >/dev/null
docker run -d --name "$db" --network "$network" --network-alias "$db_host" \
    -e POSTGRES_USER=orbix -e POSTGRES_PASSWORD=orbix_ci_fixture_only -e POSTGRES_DB=orbix_image_test \
    postgres:16.16-alpine >/dev/null
docker run -d --name "$redis" --network "$network" --network-alias "$redis_host" redis:7.4.12-alpine >/dev/null
for _ in $(seq 1 60); do
    if docker exec "$db" pg_isready -h 127.0.0.1 -U orbix -d orbix_image_test >/dev/null && docker exec "$redis" redis-cli ping | grep -qx PONG; then break; fi
    sleep 1
done
docker exec "$db" pg_isready -h 127.0.0.1 -U orbix -d orbix_image_test
docker exec "$redis" redis-cli ping | grep -qx PONG
# Exercise each image's own resolver and real fixture connectivity before timing.
docker run --rm --network "$network" --read-only --tmpfs /tmp:rw,nosuid,nodev \
    "${fixture_env[@]}" --entrypoint node "$image" --import tsx --input-type=module -e '
      import assert from "node:assert/strict";
      import pg from "pg";
      import { Redis } from "ioredis";
      import { resolveDatabaseConfig } from "./src/database/config.ts";
      const config=resolveDatabaseConfig();
      assert.equal(config.environment,"test");
      assert.equal(config.parsed.host,"fixture-db.test");
      assert.equal(config.ssl,false);
      const db=new pg.Client({connectionString:config.connectionString,ssl:config.ssl,connectionTimeoutMillis:5000});
      await db.connect();
      try { assert.equal((await db.query("SELECT current_database() AS name")).rows[0].name,"orbix_image_test"); }
      finally { await db.end(); }
      for(const key of ["REDIS_URL","REDIS_CACHE_URL","REDIS_QUEUE_URL","REDIS_RATELIMIT_URL"]){
        assert.equal(new URL(process.env[key]).hostname,"fixture-redis.test");
        const redis=new Redis(process.env[key],{lazyConnect:true,connectTimeout:5000,commandTimeout:5000,retryStrategy:()=>null});
        try { await redis.connect(); assert.equal(await redis.ping(),"PONG"); }
        finally { redis.disconnect(); }
      }
      console.log("Image fixture configuration and connectivity verified");
    '
# Test-mode startup only, no migrations, no external provider access. The
# production certificate/identity checks are exercised by the web/TLS suites.
start="$(date +%s%N)"
docker run -d --name "$container" --network "$network" --read-only --tmpfs /tmp:rw,nosuid,nodev \
    "${fixture_env[@]}" \
    "$image" >/dev/null
ready=false
for _ in $(seq 1 60); do
    if [[ "$(docker inspect --format '{{.State.Running}}' "$container")" != true ]]; then break; fi
    if docker exec "$container" node -e 'fetch("http://127.0.0.1:3000/health").then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))' >/dev/null 2>&1; then ready=true; break; fi
    sleep 1
done
if [[ "$ready" != true ]]; then docker logs "$container"; exit 1; fi
printf 'Backend fixture health-ready duration (ms): %s\n' "$(( ($(date +%s%N)-start)/1000000 ))"
docker stats --no-stream --format 'Backend fixture memory at health-ready: {{.MemUsage}}' "$container"
docker run --rm --network none --read-only --tmpfs /tmp:rw,nosuid,nodev \
    -v "$source_root/Backend/src/services/club/certificatePdfService.test.ts:/app/Backend/src/services/club/certificatePdfService.test.ts:ro" \
    -v "$source_root/shared/testing/certificateTypographyFixture.ts:/app/shared/testing/certificateTypographyFixture.ts:ro" \
    --entrypoint sh "$image" -c '
      set -e
      pdfinfo -v
      pdftoppm -v
      soffice --version
      node --import tsx --test src/services/club/certificatePdfService.test.ts
      node --import tsx --input-type=module -e '\''import {createRequire} from "node:module"; import assert from "node:assert/strict"; import {prepareNoteUpload} from "./src/services/educators/notePreview.ts"; const {PDFDocument}=createRequire(import.meta.url)("pdf-lib"); const doc=await PDFDocument.create(); for(let i=0;i<6;i++)doc.addPage().drawText("Orbix fixture"); const result=await prepareNoteUpload(Buffer.from(await doc.save()),"pdf"); assert.equal(result.pageCount,6); assert.equal(result.pages.length,3);'\''
    '
