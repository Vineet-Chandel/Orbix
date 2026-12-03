# syntax=docker/dockerfile:1

ARG NODE_VERSION=22.23.5

FROM node:${NODE_VERSION}-bookworm-slim AS deps
WORKDIR /app

# Native build toolchain only in builder stage (argon2 / bcrypt fallback compilation)
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    make \
    g++ \
    && rm -rf /var/lib/apt/lists/*

COPY Backend/package.json Backend/package-lock.json ./Backend/
RUN --mount=type=cache,target=/root/.npm \
    npm ci --omit=dev --prefix Backend --no-audit --no-fund

FROM node:${NODE_VERSION}-bookworm-slim AS source-stage
WORKDIR /app
COPY shared ./shared
COPY Backend/package.json Backend/package-lock.json Backend/tsconfig.json ./Backend/
COPY Backend/src ./Backend/src
# Remove test suites from the production artifact tree
RUN find /app/shared /app/Backend/src -type f \( -name '*.test.ts' -o -name '*.test.tsx' \) -delete

FROM node:${NODE_VERSION}-bookworm-slim AS runtime

ARG BUILD_DATE=unknown
ARG VCS_REF=unknown
ARG VERSION=dev
ARG NPM_VERSION=11.21.3

LABEL org.opencontainers.image.title="Orbix Backend API & Workers" \
      org.opencontainers.image.description="Orbix modular monolith API, BullMQ workers, PDF/Office preview renderer, and migration runner" \
      org.opencontainers.image.source="https://github.com/Vineet-Chandel/Orbix" \
      org.opencontainers.image.created="${BUILD_DATE}" \
      org.opencontainers.image.revision="${VCS_REF}" \
      org.opencontainers.image.version="${VERSION}"

ENV NODE_ENV=production \
    PORT=3000 \
    TESSERACT_CACHE_PATH=/tmp/orbix-tesseract-cache \
    HOME=/tmp \
    DB_MIGRATE_ON_STARTUP=false \
    SERVE_FRONTEND=false \
    ORBIX_LOG_FORMAT=json

# Install minimal runtime dependencies:
# - tini: PID 1 signal forwarding & zombie reaping for soffice/pdftoppm child processes
# - poppler-utils: pdftoppm & pdfinfo for note page limits and JPEG preview rendering
# - libreoffice-writer + fonts: headless DOC/DOCX -> PDF conversion for notes marketplace
RUN apt-get update && apt-get install -y --no-install-recommends \
    tini \
    ca-certificates \
    poppler-utils \
    libreoffice-writer \
    fonts-liberation \
    fonts-dejavu-core \
    fontconfig \
    && rm -rf /var/lib/apt/lists/* \
    && npm install -g "npm@${NPM_VERSION}" --no-audit --no-fund \
    && npm cache clean --force

RUN groupadd --gid 10001 orbix \
    && useradd --uid 10001 --gid 10001 --home-dir /tmp --shell /usr/sbin/nologin orbix

WORKDIR /app/Backend

COPY --from=deps --chown=orbix:orbix /app/Backend/node_modules /app/Backend/node_modules
COPY --from=source-stage --chown=orbix:orbix /app/shared /app/shared
COPY --from=source-stage --chown=orbix:orbix /app/Backend/package.json /app/Backend/package-lock.json /app/Backend/tsconfig.json /app/Backend/
COPY --from=source-stage --chown=orbix:orbix /app/Backend/src /app/Backend/src
COPY --chown=orbix:orbix shared/package.json /app/shared/package.json

RUN mkdir -p /tmp/orbix-tesseract-cache && chown -R orbix:orbix /tmp/orbix-tesseract-cache

USER orbix
EXPOSE 3000
STOPSIGNAL SIGTERM

HEALTHCHECK --interval=20s --timeout=5s --start-period=25s --retries=3 \
    CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "--import", "tsx", "src/index.ts"]
