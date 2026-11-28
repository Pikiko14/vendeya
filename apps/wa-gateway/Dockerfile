# syntax=docker/dockerfile:1.7
# wa-gateway: sesiones Baileys aisladas (sin acceso a la base de datos).
FROM node:22-bookworm-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN corepack enable && corepack prepare pnpm@9.15.9 --activate
WORKDIR /repo

FROM base AS build
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates git python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json .npmrc ./
COPY packages/shared/package.json packages/shared/
COPY apps/wa-gateway/package.json apps/wa-gateway/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile --filter @vendeya/wa-gateway...
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/wa-gateway apps/wa-gateway
RUN pnpm --filter @vendeya/shared build && pnpm --filter @vendeya/wa-gateway build
RUN pnpm deploy --filter @vendeya/wa-gateway --prod /out && rm -rf /out/dist && cp -r apps/wa-gateway/dist /out/dist && rm -f /out/dist/*.test.js

FROM node:22-bookworm-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates tini && rm -rf /var/lib/apt/lists/* \
 && mkdir -p /data/sessions && chown node:node /data/sessions && chmod 700 /data/sessions
ENV NODE_ENV=production TZ=America/Bogota WA_SESSIONS_DIR=/data/sessions NODE_OPTIONS=--max-old-space-size=384
WORKDIR /app
COPY --from=build --chown=node:node /out ./
USER node
VOLUME ["/data/sessions"]
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD node -e "fetch('http://127.0.0.1:3002/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "dist/main.js"]
