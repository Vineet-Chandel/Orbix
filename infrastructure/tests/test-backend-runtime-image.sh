#!/usr/bin/env bash
# Disposable, network-isolated startup and document-tool smoke test.
set -euo pipefail
image=${1:?usage: test-backend-runtime-image.sh IMAGE}
root="$(cd "$(dirname "$0")/../.." && pwd)"
network="orbix-image-smoke-$$"
db="orbix-image-db-$$"
redis="orbix-image-redis-$$"
container="orbix-image-api-$$"
cleanup() {
    docker rm -f "$container" "$redis" "$db" >/dev/null 2>&1 || true
    docker network rm "$network" >/dev/null 2>&1 || true
}
trap cleanup EXIT
docker network create --internal "$network" >/dev/null
docker run -d --name "$db" --network "$network" --network-alias fixture-db \
    -e POSTGRES_USER=orbix -e POSTGRES_PASSWORD=orbix_ci_fixture_only -e POSTGRES_DB=orbix_image_test \
    postgres:16.16-alpine >/dev/null
docker run -d --name "$redis" --network "$network" --network-alias fixture-redis redis:7.4.12-alpine >/dev/null
for _ in $(seq 1 60); do
    if docker exec "$db" pg_isready -U orbix -d orbix_image_test >/dev/null && docker exec "$redis" redis-cli ping | grep -qx PONG; then break; fi
    sleep 1
done
docker exec "$db" pg_isready -U orbix -d orbix_image_test
docker exec "$redis" redis-cli ping | grep -qx PONG
# Test-mode startup only, no migrations, no external provider access. The
# production certificate/identity checks are exercised by the web/TLS suites.
start="$(date +%s%N)"
docker run -d --name "$container" --network "$network" --read-only --tmpfs /tmp:rw,nosuid,nodev \
    -e NODE_ENV=test -e TARGET_ENV=test -e DB_SSL=false -e DB_MIGRATE_ON_STARTUP=false \
    -e DATABASE_URL=postgresql://orbix:orbix_ci_fixture_only@fixture-db:5432/orbix_image_test \
    -e REDIS_URL=redis://fixture-redis:6379 -e REDIS_CACHE_URL=redis://fixture-redis:6379 \
    -e REDIS_QUEUE_URL=redis://fixture-redis:6379 -e REDIS_RATELIMIT_URL=redis://fixture-redis:6379 \
    -e JWT_SECRET=orbix-fixture-only-signing-key-not-production \
    "$image" >/dev/null
ready=false
for _ in $(seq 1 60); do
    if docker exec "$container" node -e 'fetch("http://127.0.0.1:3000/health").then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))' >/dev/null 2>&1; then ready=true; break; fi
    sleep 1
done
if [[ "$ready" != true ]]; then docker logs "$container"; exit 1; fi
printf 'Backend fixture health-ready duration (ms): %s\n' "$(( ($(date +%s%N)-start)/1000000 ))"
docker stats --no-stream --format 'Backend fixture memory at health-ready: {{.MemUsage}}' "$container"
docker run --rm --network none --read-only --tmpfs /tmp:rw,nosuid,nodev \
    -v "$root/Backend/src/services/club/certificatePdfService.test.ts:/app/Backend/src/services/club/certificatePdfService.test.ts:ro" \
    -v "$root/shared/testing/certificateTypographyFixture.ts:/app/shared/testing/certificateTypographyFixture.ts:ro" \
    --entrypoint sh "$image" -c '
      set -e
      pdfinfo -v
      pdftoppm -v
      soffice --version
      node --import tsx --test src/services/club/certificatePdfService.test.ts
      node --import tsx --input-type=module -e '\''import {createRequire} from "node:module"; import assert from "node:assert/strict"; import {prepareNoteUpload} from "./src/services/educators/notePreview.ts"; const {PDFDocument}=createRequire(import.meta.url)("pdf-lib"); const doc=await PDFDocument.create(); for(let i=0;i<6;i++)doc.addPage().drawText("Orbix fixture"); const result=await prepareNoteUpload(Buffer.from(await doc.save()),"pdf"); assert.equal(result.pageCount,6); assert.equal(result.pages.length,3);'\''
    '
