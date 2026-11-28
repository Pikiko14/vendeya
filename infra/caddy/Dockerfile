# syntax=docker/dockerfile:1.7
# Caddy con rate limiting + panel (Vue) y app operativa (PWA) como estáticos.
FROM node:22-bookworm-slim AS web
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN corepack enable && corepack prepare pnpm@9.15.9 --activate
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json .npmrc tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/panel/package.json apps/panel/
COPY apps/ops/package.json apps/ops/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile --filter @vendeya/panel... --filter @vendeya/ops...
COPY packages/shared packages/shared
COPY apps/panel apps/panel
COPY apps/ops apps/ops
RUN pnpm --filter @vendeya/panel build && pnpm --filter @vendeya/ops build

FROM caddy:2.10-builder AS caddy
RUN xcaddy build --with github.com/mholt/caddy-ratelimit --with github.com/caddy-dns/cloudflare

FROM caddy:2.10-alpine
COPY --from=caddy /usr/bin/caddy /usr/bin/caddy
COPY --from=web /repo/apps/panel/dist /srv/panel
COPY --from=web /repo/apps/ops/dist /srv/ops
COPY infra/caddy/Caddyfile.dev infra/caddy/Caddyfile.prod infra/caddy/security-headers.caddy /etc/caddy/
RUN addgroup -S caddy && adduser -S -G caddy caddy && chown -R caddy:caddy /data /config
USER caddy
CMD ["caddy", "run", "--config", "/etc/caddy/Caddyfile.dev", "--adapter", "caddyfile"]
