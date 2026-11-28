# Catálogo público VendeYa (Nuxt 3 SSR).
# Contexto de build = raíz del repositorio:
#   docker build -f apps/storefront/Dockerfile -t vendeya/storefront .
FROM node:22-bookworm-slim AS build
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH NUXT_TELEMETRY_DISABLED=1 CI=1
RUN corepack enable && corepack prepare pnpm@9.15.9 --activate
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/storefront/package.json apps/storefront/
RUN pnpm install --frozen-lockfile --filter @vendeya/storefront...
COPY packages/shared packages/shared
COPY apps/storefront apps/storefront
RUN pnpm --filter @vendeya/storefront build

FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production PORT=3001 HOST=0.0.0.0 NUXT_TELEMETRY_DISABLED=1
WORKDIR /app
# .output es autocontenido (dependencias de servidor incluidas).
COPY --from=build --chown=node:node /repo/apps/storefront/.output ./.output
USER node
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3001)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", ".output/server/index.mjs"]
