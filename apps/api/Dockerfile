# syntax=docker/dockerfile:1.7
# API + worker de VendeYa. Imagen mínima, sin root, con tini.
FROM node:22-bookworm-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN corepack enable && corepack prepare pnpm@9.15.9 --activate
WORKDIR /repo

FROM base AS build
RUN apt-get update && apt-get install -y --no-install-recommends openssl python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json .npmrc ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile --filter @vendeya/api...
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN pnpm --filter @vendeya/shared build \
 && cd apps/api && npx prisma generate && pnpm build
RUN pnpm deploy --filter @vendeya/api --prod /out \
 && rm -rf /out/dist && cp -r apps/api/dist /out/dist && cp -r apps/api/prisma /out/prisma \
 && cd /out && npx prisma generate

FROM node:22-bookworm-slim AS runtime
# ffmpeg: notas de voz del Chat Center (el navegador graba WebM; WhatsApp exige OGG/Opus).
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates tini ffmpeg \
 && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production TZ=America/Bogota NODE_OPTIONS=--max-old-space-size=512
WORKDIR /app
COPY --from=build --chown=node:node /out ./
COPY --chown=node:node --chmod=755 apps/api/docker-entrypoint.sh /app/docker-entrypoint.sh
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/usr/bin/tini", "--", "/app/docker-entrypoint.sh"]
CMD ["node", "dist/src/main.js"]
