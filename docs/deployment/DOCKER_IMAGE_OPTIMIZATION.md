# Production Docker optimization — validation report

## Baseline and constraints

Immutable source baseline: `844b5ab2f2b459ea7147d3468865e0155c90386a`.
Docker CLI exists locally but the daemon socket is unavailable. No Linux image
size, compressed image size, context transfer, image build time, container
startup or memory measurement has been made. No EC2 action was taken.

## Measured local dependency disk usage

Identical host, clean offline npm installation, production dependencies only.
Values are allocated disk KiB from `du -sk`, not Linux image bytes.

| Tree | Baseline | Candidate | Reduction |
|---|---:|---:|---:|
| Backend API | 240604 | 189564 | 21.21% |
| Web frontend runtime | 418232 | 309804 | 25.93% |
| Web backend runtime | 240604 | 16980 | 92.94% |
| Combined web runtime | 658836 | 326784 | 50.40% |

Original web lock production entries (including root and platform-specific
optional dependencies): frontend 368, backend 275. Dedicated locks: frontend
305, backend 113. Host installs: frontend 367 -> 304, backend web 235 -> 87,
Backend API 235 -> 222. These are not Linux package counts.

## Architectural changes

- Dedicated exact-version lockfiles in WebRuntime/backend and WebRuntime/frontend.
  Backend SSR closure uses dotenv, express, pg, tsx. Frontend SSR closure retains
  18 package roots, including markdown, Mermaid, Prism, React and its peer
  dependencies, chart-independent UI and QR code functionality.
- TypeScript AST-based guard audits all SSR chunks and recursively walks the
  existing Backend server entry, including literal dynamic imports; unknown
  computed imports fail. Runtime lock direct versions must match application
  locks. CI runs guard after production client/SSR build.
- Web runtime no longer carries API-only authentication, queues, cloud media,
  database-adjacent business services, certificate or Office processors. Frontend
  runtime excludes build-only or browser-only packages not in SSR imports.
- Backend Tesseract package and exclusive transitives removed after checking
  source, scripts, shared code and lockfile usage. No active OCR implementation
  used it; retain historical OCR fields, PDF text extraction, DOCX parsing,
  certificate generation, LibreOffice, Poppler, fonts, ClamAV and native auth.
- Explicit frontend build inputs and context exclusion of nested node_modules,
  test-only shared fixtures and mjs tests. Existing Backend source staging keeps
  migrations, fonts and runtime source; no destructive stripping of dependencies.
- Web rebuild detection uses the copied Backend SEO source paths instead of
  every Backend API file. Shared changes and lock changes still invalidate Web.
- Firebase/Twilio/SheerID removed configuration remains absent; production
  and staging validator runs in empty environments and rejects reintroduced
  provider variables in active release configuration.
- Non-root UID, tini, read-only runtime compatibility, healthcheck, TLS, canonical
  host, immutable image references, release scanning and rollback remain intact.

## Local validation

- Clean offline runtime and Backend production npm installations passed.
- Backend strict TypeScript and frontend TypeScript/client/SSR builds passed.
- Five existing frontend budgets passed.
- 49/49 full SEO tests passed in isolated Web runtime directory without
  application dependency trees (test source fixtures copied solely for tests).
- 36/36 isolated Backend tests passed: certificate PDF, educator units,
  resume extraction and college directory regression.
- Release configuration / Compose / runtime extraction and rollback fixtures passed.
- Real local Poppler PDF count and JPEG rendering passed in preceding cleanup;
  native Linux tools and full marketplace integration remain pending CI.
- Dockerfile BuildKit checks, Linux builds, startup/memory, disposable DB/Redis
  integration, ClamAV integration, Nginx runtime checks and Trivy scans require
  a running Docker daemon or GitHub runner. Not classified as passed.

## Non-publishing CI

CI Verification builds both candidate images for linux/amd64 and runs the
isolated web-image SEO and production TLS configuration/host isolation smoke.
Existing Backend CI retains disposable DB/Redis, document, auth, privacy,
SEO and migration regression suites. Published release workflow retains Trivy
gates before GHCR publication.

Run the independent `Docker Image Benchmark (no publishing)` workflow on a
review branch, or on a Linux AMD64 host:

```bash
bash infrastructure/tests/measure-release-images.sh \
  844b5ab2f2b459ea7147d3468865e0155c90386a /tmp/orbix-image-benchmark
```

This archives the immutable source baseline, uses independent cold BuildKit
builders, records image inspect size, gzip-compressed Docker save archive
(not registry transfer size), context output, duration, full layer history,
npm and OS package inventory and runtime directory size. Startup probes use
only disposable fixtures and no external networking. Backend test-mode startup
uses empty PostgreSQL and Redis fixtures, with migrations disabled; this is a
health-ready measurement, not a production workload benchmark. Web production
smoke validates a generated CA and trusted identity but does not contact a live
database. Candidate scans use the existing release Trivy policy. Dummy legacy
public build variables are passed only to the archived baseline if required.

Do not merge, publish, deploy, prune production images, or run production migrations
on the basis of local dependency measurements alone. Review actual CI results
and the benchmark artifact first.
