#!/usr/bin/env bash
# Run the existing SEO suite against the actual isolated image, plus startup/host checks.
set -euo pipefail
image=${1:?usage: test-web-runtime-image.sh IMAGE [SOURCE_ROOT]}
root="$(cd "$(dirname "$0")/../.." && pwd)"
source_root=${2:-$root}
fixture="$(mktemp -d)"
container=''
cleanup() {
  if [[ -n "$container" ]]; then docker rm -f "$container" >/dev/null 2>&1 || true; fi
  rm -rf "$fixture"
}
trap cleanup EXIT
chmod 755 "$fixture"
openssl req -x509 -newkey rsa:2048 -nodes -keyout "$fixture/ca.key" -out "$fixture/ca.crt" -days 1 -subj '/CN=Orbix isolated test CA' >/dev/null 2>&1
chmod 644 "$fixture/ca.crt"
# Mount only test inputs; neither full source dependency tree is exposed.
docker run --rm --network none --read-only --tmpfs /tmp:rw,nosuid,nodev \
  -e NODE_ENV=test -e TARGET_ENV=test \
  -e DATABASE_URL=postgresql://fixture@127.0.0.1:1/orbix_test -e SUPABASE_DB_URL=postgresql://fixture@127.0.0.1:1/orbix_test \
  -v "$source_root/Backend/src/seo/rendered.test.ts:/app/Backend/src/seo/rendered.test.ts:ro" \
  -v "$source_root/Backend/src/seo/web.test.ts:/app/Backend/src/seo/web.test.ts:ro" \
  -v "$source_root/shared/seo/seo.test.ts:/app/shared/seo/seo.test.ts:ro" \
  -v "$source_root/Frontend/src/App.tsx:/app/Frontend/src/App.tsx:ro" \
  -v "$source_root/Frontend/src/main.tsx:/app/Frontend/src/main.tsx:ro" \
  -v "$source_root/Frontend/public:/app/Frontend/public:ro" \
  --entrypoint node "$image" --import tsx --test ../shared/seo/seo.test.ts src/seo/rendered.test.ts src/seo/web.test.ts
# Production TLS configuration is validated, not bypassed. No database is contacted
# by these static document/health checks, and external networking is disabled.
start="$(date +%s%N)"
container="$(docker run -d --network none --read-only --tmpfs /tmp:rw,nosuid,nodev \
  -e TARGET_ENV=production -e NODE_ENV=production \
  -e DATABASE_URL=postgresql://fixture@orbix-db.fixture.invalid:5432/orbix_test \
  -e EXPECTED_PRODUCTION_DB_IDENTITY=orbix-db.fixture.invalid:5432/orbix_test \
  -e DB_SSL=true -e DB_SSL_REJECT_UNAUTHORIZED=true -e DB_SSL_CA_PATH=/etc/ssl/orbix/ca.crt \
  -v "$fixture/ca.crt:/etc/ssl/orbix/ca.crt:ro" \
  -e SITE_URL=https://theorbix.world -e SEO_INDEXING_ENABLED=true -e SEO_ENFORCE_CANONICAL_HOST=true \
  -e ADMIN_ALLOWED_ORIGIN=https://admin.theorbix.world -e METRICS_BEARER_TOKEN=fixture-metrics-only \
  "$image")"
ready=false
for _ in $(seq 1 60); do
  if docker exec "$container" node -e 'fetch("http://127.0.0.1:4173/healthz").then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))' >/dev/null 2>&1; then ready=true; break; fi
  sleep 1
done
if [[ "$ready" != true ]]; then docker logs "$container"; exit 1; fi
printf 'Web health-ready duration (ms): %s\n' "$(( ($(date +%s%N)-start)/1000000 ))"
docker exec "$container" node --input-type=module -e '
  import assert from "node:assert/strict";
  import { request } from "node:http";
  // Node 22 fetch/Undici can replace a supplied Host header with the URL host.
  // Dial loopback but send the exact virtual host, as the reverse proxy does.
  const get=(path,host,authorization)=>new Promise((resolve,reject)=>{
    const req=request({hostname:"127.0.0.1",port:4173,path,method:"GET",headers:{Host:host,...(authorization?{Authorization:authorization}:{})}},res=>{
      res.setEncoding("utf8");
      let body="";
      res.on("data",chunk=>body+=chunk);
      res.on("end",()=>resolve({status:res.statusCode,headers:res.headers,body}));
      res.on("error",reject);
    });
    req.on("error",reject);
    req.setTimeout(10000,()=>req.destroy(new Error("Web smoke HTTP request timed out")));
    req.end();
  });
  const home=await get("/","theorbix.world"); assert.equal(home.status,200); assert.match(home.body,/<h1\b/);
  const admin=await get("/admin/signin","admin.theorbix.world"); assert.equal(admin.status,200); assert.match(admin.headers["x-robots-tag"],/noindex/);
  const adminCss=await get("/fonts/typography.css","admin.theorbix.world"); assert.equal(adminCss.status,200); assert.match(String(adminCss.headers["content-type"]),/^text\/css/);
  const adminFont=await get("/fonts/geist-latin-wght-normal.woff2","admin.theorbix.world"); assert.equal(adminFont.status,200); assert.match(String(adminFont.headers["content-type"]),/^font\/woff2/);
  assert.equal((await get("/admin/signin","theorbix.world")).status,404);
  assert.equal((await get("/","untrusted.invalid")).status,421);
  assert.equal((await get("/internal/metrics","theorbix.world")).status,401);
  assert.equal((await get("/internal/metrics","theorbix.world","Bearer fixture-metrics-only")).status,200);
'
docker stats --no-stream --format 'Web memory at smoke-test completion: {{.MemUsage}}' "$container"
