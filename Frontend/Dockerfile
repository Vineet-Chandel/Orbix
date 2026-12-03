# syntax=docker/dockerfile:1

ARG NODE_VERSION=22.23.5

FROM node:${NODE_VERSION}-bookworm-slim AS frontend-deps
WORKDIR /app
COPY Frontend/package.json Frontend/package-lock.json ./Frontend/
RUN --mount=type=cache,target=/root/.npm \
    npm ci --prefix Frontend --no-audit --no-fund

FROM frontend-deps AS frontend-build
WORKDIR /app

# Public build-time configuration only (never pass private secrets here)
ARG SITE_URL=https://theorbix.world
ARG SEO_INDEXING_ENABLED=true
ARG SEO_OFFICIAL_PROFILES=
ARG VITE_API_BASE_URL=/api
# Firebase's browser API key is public configuration, not a server credential.
# Keep the public build arg distinct from Vite's API_KEY name so BuildKit's
# name-based secret check stays enabled for every ARG and ENV in this file.
ARG ORBIX_PUBLIC_FIREBASE_WEB_CONFIG=
ARG VITE_FIREBASE_AUTH_DOMAIN=
ARG VITE_FIREBASE_PROJECT_ID=
ARG VITE_FIREBASE_STORAGE_BUCKET=
ARG VITE_FIREBASE_MESSAGING_SENDER_ID=
ARG VITE_FIREBASE_APP_ID=
ARG VITE_FIREBASE_MEASUREMENT_ID=

ENV SITE_URL=${SITE_URL} \
    SEO_INDEXING_ENABLED=${SEO_INDEXING_ENABLED} \
    SEO_OFFICIAL_PROFILES=${SEO_OFFICIAL_PROFILES} \
    VITE_API_BASE_URL=${VITE_API_BASE_URL} \
    VITE_FIREBASE_AUTH_DOMAIN=${VITE_FIREBASE_AUTH_DOMAIN} \
    VITE_FIREBASE_PROJECT_ID=${VITE_FIREBASE_PROJECT_ID} \
    VITE_FIREBASE_STORAGE_BUCKET=${VITE_FIREBASE_STORAGE_BUCKET} \
    VITE_FIREBASE_MESSAGING_SENDER_ID=${VITE_FIREBASE_MESSAGING_SENDER_ID} \
    VITE_FIREBASE_APP_ID=${VITE_FIREBASE_APP_ID} \
    VITE_FIREBASE_MEASUREMENT_ID=${VITE_FIREBASE_MEASUREMENT_ID} \
    NODE_ENV=production

COPY shared ./shared
COPY Frontend ./Frontend
RUN export VITE_FIREBASE_API_KEY="$ORBIX_PUBLIC_FIREBASE_WEB_CONFIG" \
    && bash Frontend/scripts/validate-release-config.sh \
    && npm run build --prefix Frontend

FROM node:${NODE_VERSION}-bookworm-slim AS frontend-prod-deps
WORKDIR /app
COPY Frontend/package.json Frontend/package-lock.json ./Frontend/
RUN --mount=type=cache,target=/root/.npm \
    npm ci --omit=dev --prefix Frontend --no-audit --no-fund

FROM node:${NODE_VERSION}-bookworm-slim AS backend-seo-deps
WORKDIR /app
COPY Backend/package.json Backend/package-lock.json ./Backend/
RUN --mount=type=cache,target=/root/.npm \
    npm ci --omit=dev --prefix Backend --no-audit --no-fund

FROM node:${NODE_VERSION}-bookworm-slim AS shared-clean
WORKDIR /app
COPY shared ./shared
RUN find /app/shared -type f \( -name '*.test.ts' -o -name '*.test.tsx' \) -delete

FROM node:${NODE_VERSION}-bookworm-slim AS runtime

ARG BUILD_DATE=unknown
ARG VCS_REF=unknown
ARG VERSION=dev
ARG NPM_VERSION=11.21.3

LABEL org.opencontainers.image.title="Orbix Web & SSR Server" \
      org.opencontainers.image.description="Orbix static frontend assets, admin UI bundle, SEO metadata, and React 19 SSR server" \
      org.opencontainers.image.source="https://github.com/Vineet-Chandel/Orbix" \
      org.opencontainers.image.created="${BUILD_DATE}" \
      org.opencontainers.image.revision="${VCS_REF}" \
      org.opencontainers.image.version="${VERSION}"

ENV NODE_ENV=production \
    WEB_HOST=0.0.0.0 \
    WEB_PORT=4173 \
    HOME=/tmp \
    ORBIX_LOG_FORMAT=json

RUN apt-get update && apt-get install -y --no-install-recommends \
    tini \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && npm install -g "npm@${NPM_VERSION}" --no-audit --no-fund \
    && npm cache clean --force

RUN groupadd --gid 10001 orbix \
    && useradd --uid 10001 --gid 10001 --home-dir /tmp --shell /usr/sbin/nologin orbix

WORKDIR /app/Backend

# Frontend build outputs (client SPA + admin UI + SSR entry-server.js) and prod runtime deps for SSR
COPY --from=frontend-build --chown=orbix:orbix /app/Frontend/dist /app/Frontend/dist
COPY --from=frontend-build --chown=orbix:orbix /app/Frontend/dist-server /app/Frontend/dist-server
COPY --from=frontend-build --chown=orbix:orbix /app/Frontend/package.json /app/Frontend/package.json
COPY --from=frontend-prod-deps --chown=orbix:orbix /app/Frontend/node_modules /app/Frontend/node_modules

# Shared SEO & domain contracts
COPY --from=shared-clean --chown=orbix:orbix /app/shared /app/shared

# Minimal Backend SEO/SSR server modules only (decoupled from Backend API routes for independent rebuilds)
COPY --chown=orbix:orbix Backend/package.json Backend/package-lock.json /app/Backend/
COPY --from=backend-seo-deps --chown=orbix:orbix /app/Backend/node_modules /app/Backend/node_modules
COPY --chown=orbix:orbix Backend/src/seo /app/Backend/src/seo
COPY --chown=orbix:orbix Backend/src/config/loadEnv.ts /app/Backend/src/config/loadEnv.ts
COPY --chown=orbix:orbix Backend/src/database/client.ts Backend/src/database/config.ts /app/Backend/src/database/
COPY --chown=orbix:orbix Backend/src/middlewares/apiPerformance.middleware.ts /app/Backend/src/middlewares/apiPerformance.middleware.ts
COPY --chown=orbix:orbix Backend/src/services/adminAnalytics/telemetryCollector.ts /app/Backend/src/services/adminAnalytics/telemetryCollector.ts
COPY --chown=orbix:orbix Backend/src/services/educators/errors.ts Backend/src/services/educators/identity.ts Backend/src/services/educators/publicProfiles.ts /app/Backend/src/services/educators/
COPY --chown=orbix:orbix Backend/src/services/observability/webMetrics.ts /app/Backend/src/services/observability/webMetrics.ts
COPY --chown=orbix:orbix Backend/src/utils/serviceLog.ts /app/Backend/src/utils/serviceLog.ts
COPY --chown=orbix:orbix Backend/src/validators/usernamePolicy.ts /app/Backend/src/validators/usernamePolicy.ts

USER orbix
EXPOSE 4173
STOPSIGNAL SIGTERM

HEALTHCHECK --interval=20s --timeout=5s --start-period=15s --retries=3 \
    CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.WEB_PORT || 4173) + '/healthz').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "--import", "tsx", "src/seo/server.ts"]
