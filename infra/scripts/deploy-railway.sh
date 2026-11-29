#!/usr/bin/env bash
# Despliegue de VendeYa en Railway con la CLI oficial (https://docs.railway.com/guides/cli).
#
#   Primera vez:   bash infra/scripts/deploy-railway.sh --setup
#   Simular:       bash infra/scripts/deploy-railway.sh --setup --dry-run   (no toca Railway)
#   Siguientes:    bash infra/scripts/deploy-railway.sh            (todos los servicios)
#                  bash infra/scripts/deploy-railway.sh api web    (solo algunos)
#
# Requisitos: CLI `railway` (npm i -g @railway/cli), `railway login`, `railway link` al proyecto
# y el archivo .env.railway en la raíz (plantilla: infra/railway/env.railway.example, chmod 600).
#
# Arquitectura en Railway:
#   Postgres + Redis (plantillas de Railway) · api (migra al arrancar) · worker · wa-gateway (volumen)
#   storefront · web (Caddy: panel, app operativa y enrutamiento por dominio) · gotenberg (opcional)
#   · minio (opcional, con volumen; recomendado Cloudflare R2).
set -euo pipefail
cd "$(dirname "$0")/../.."

ENV_FILE="${ENV_FILE:-.env.railway}"
SETUP=false
DRY_RUN=false
SERVICES=()
for a in "$@"; do
  case "$a" in
    --setup) SETUP=true ;;
    --dry-run) DRY_RUN=true ;;
    -h|--help) sed -n 2,16p "$0"; exit 0 ;;
    *) SERVICES+=("$a") ;;
  esac
done

if $DRY_RUN; then
  # Simulación: muestra qué se configuraría (secretos ocultos) sin llamar a Railway.
  railway() {
    printf '  railway'
    for a in "$@"; do
      case "$a" in
        --set) ;;
        *SECRET*=*|*PASSWORD*=*|*_KEY=*|*TOKEN=*|DATABASE_URL*=*) printf '
      %s=***' "${a%%=*}" ;;
        *=*) printf '
      %s' "$a" ;;
        *) printf ' %s' "$a" ;;
      esac
    done
    echo
  }
else
  command -v railway >/dev/null || { echo "✖ Instala la CLI: npm i -g @railway/cli"; exit 1; }
  railway whoami >/dev/null 2>&1 || { echo "✖ Inicia sesión: railway login"; exit 1; }
  railway status >/dev/null 2>&1 || { echo "✖ Vincula el proyecto: railway link (o railway init para crearlo)"; exit 1; }
fi
[ -f "$ENV_FILE" ] || { echo "✖ Falta $ENV_FILE (copia infra/railway/env.railway.example)"; exit 1; }
if [ "$(uname -s)" = "Linux" ] || [ "$(uname -s)" = "Darwin" ]; then
  perms="$(stat -c %a "$ENV_FILE" 2>/dev/null || stat -f %Lp "$ENV_FILE")"
  [ "$perms" = "600" ] || { echo "✖ $ENV_FILE debe tener permisos 600 (chmod 600 $ENV_FILE)"; exit 1; }
fi

set -a
# shellcheck disable=SC1090
. "./$ENV_FILE"
set +a

req() { for v in "$@"; do [ -n "${!v:-}" ] || { echo "✖ Falta $v en $ENV_FILE"; exit 1; }; done; }
req APP_DB_PASSWORD SYSTEM_DB_PASSWORD JWT_ACCESS_SECRET APP_ENCRYPTION_KEY INTERNAL_QUEUE_SECRET WA_SESSION_KEY S3_BUCKET
for v in APP_DB_PASSWORD SYSTEM_DB_PASSWORD; do
  [[ "${!v}" =~ ^[A-Za-z0-9]{24,}$ ]] || { echo "✖ $v: usa solo letras y números, mínimo 24 (openssl rand -hex 32)"; exit 1; }
done
STORAGE="${STORAGE:-r2}"

# Dominio: propio (app.DOMINIO = panel, DOMINIO = catálogo) o, si DOMAIN está vacío o es "railway",
# el dominio gratuito que genera Railway para el servicio web (un solo host: panel en /, tiendas en /t/{slug}).
if [ -z "${DOMAIN:-}" ] || [ "${DOMAIN}" = "railway" ]; then
  SINGLE_HOST=true
  SITE_HOST='${{web.RAILWAY_PUBLIC_DOMAIN}}'
  APP_ORIGIN="https://${SITE_HOST}"
  SITE_ORIGIN="https://${SITE_HOST}"
  CADDY_FILE=/etc/caddy/Caddyfile.railway-single
  [ "$STORAGE" = "minio" ] && { echo "✖ Con el dominio de Railway usa STORAGE=r2 (MinIO necesita files.DOMINIO)"; exit 1; }
  req MAIL_FROM
else
  SINGLE_HOST=false
  SITE_HOST="${DOMAIN}"
  APP_ORIGIN="https://app.${DOMAIN}"
  SITE_ORIGIN="https://${DOMAIN}"
  CADDY_FILE=/etc/caddy/Caddyfile.railway
fi
if [ "$STORAGE" = "minio" ]; then
  req MINIO_ROOT_USER MINIO_ROOT_PASSWORD
  S3_ENDPOINT="http://\${{minio.RAILWAY_PRIVATE_DOMAIN}}:9000"
  S3_PUBLIC_ENDPOINT="https://files.${DOMAIN}"
  S3_REGION="us-east-1"
  S3_ACCESS_KEY="$MINIO_ROOT_USER"
  S3_SECRET_KEY="$MINIO_ROOT_PASSWORD"
else
  req S3_ENDPOINT S3_PUBLIC_ENDPOINT S3_ACCESS_KEY S3_SECRET_KEY
fi
ASSETS_ORIGIN="$(printf '%s' "$S3_PUBLIC_ENDPOINT" | sed -E 's#^(https?://[^/]+).*#\1#')"

# Referencias de Railway: se resuelven en la plataforma (no son secretos en este archivo).
PG='${{Postgres.RAILWAY_PRIVATE_DOMAIN}}:5432/${{Postgres.PGDATABASE}}'
DB_APP="postgresql://vendeya_app:${APP_DB_PASSWORD}@${PG}?connection_limit=20"
DB_SYS="postgresql://vendeya_system:${SYSTEM_DB_PASSWORD}@${PG}?connection_limit=8"
DB_MIG='${{Postgres.DATABASE_URL}}'
REDIS='${{Redis.REDIS_URL}}'
API_INTERNAL='http://${{api.RAILWAY_PRIVATE_DOMAIN}}:3000'

common_app_vars() {
  cat <<EOF
NODE_ENV=production
TZ=America/Bogota
HOST=::
APP_URL=${APP_ORIGIN}
PANEL_URL=${APP_ORIGIN}
STOREFRONT_URL=${SITE_ORIGIN}
CORS_ORIGINS=$([ "$SINGLE_HOST" = true ] && echo "${APP_ORIGIN}" || echo "${APP_ORIGIN},${SITE_ORIGIN}")
DATABASE_URL=${DB_APP}
DATABASE_URL_SYSTEM=${DB_SYS}
DATABASE_URL_MIGRATE=${DB_MIG}
REDIS_URL=${REDIS}
JWT_ACCESS_SECRET=${JWT_ACCESS_SECRET}
APP_ENCRYPTION_KEY=${APP_ENCRYPTION_KEY}
APP_ENCRYPTION_KEY_PREVIOUS=${APP_ENCRYPTION_KEY_PREVIOUS:-}
INTERNAL_QUEUE_SECRET=${INTERNAL_QUEUE_SECRET}
S3_ENDPOINT=${S3_ENDPOINT}
S3_PUBLIC_ENDPOINT=${S3_PUBLIC_ENDPOINT}
S3_REGION=${S3_REGION:-auto}
S3_BUCKET=${S3_BUCKET}
S3_ACCESS_KEY=${S3_ACCESS_KEY}
S3_SECRET_KEY=${S3_SECRET_KEY}
SMTP_HOST=${SMTP_HOST:-}
SMTP_PORT=${SMTP_PORT:-587}
SMTP_USER=${SMTP_USER:-}
SMTP_PASS=${SMTP_PASS:-}
MAIL_FROM=${MAIL_FROM:-VendeYa <no-reply@${SITE_HOST}>}
META_MODE=${META_MODE:-simulated}
META_APP_ID=${META_APP_ID:-}
META_APP_SECRET=${META_APP_SECRET:-}
META_VERIFY_TOKEN=${META_VERIFY_TOKEN:-}
AI_MODE=${AI_MODE:-simulated}
ANTHROPIC_API_KEY=${ANTHROPIC_API_KEY:-}
PAYMENTS_MODE=${PAYMENTS_MODE:-simulated}
WOMPI_EVENTS_SECRET=${WOMPI_EVENTS_SECRET:-}
TURNSTILE_MODE=${TURNSTILE_MODE:-simulated}
TURNSTILE_SECRET=${TURNSTILE_SECRET:-}
WA_GATEWAY_MODE=${WA_GATEWAY_MODE:-simulated}
SWAGGER_ENABLED=${SWAGGER_ENABLED:-false}
MFA_ENFORCED=${MFA_ENFORCED:-true}
ALERT_TELEGRAM_BOT_TOKEN=${ALERT_TELEGRAM_BOT_TOKEN:-}
ALERT_TELEGRAM_CHAT_ID=${ALERT_TELEGRAM_CHAT_ID:-}
LOG_LEVEL=info
EOF
  # Sin Gotenberg el API usa su PDF nativo de respaldo.
  [ "${WITH_GOTENBERG:-true}" = "true" ] && echo 'GOTENBERG_URL=http://${{gotenberg.RAILWAY_PRIVATE_DOMAIN}}:3000'
  return 0
}

vars_for() {
  case "$1" in
    api)
      common_app_vars
      cat <<EOF
RAILWAY_DOCKERFILE_PATH=apps/api/Dockerfile
PORT=3000
RUN_MIGRATIONS=true
APP_DB_PASSWORD=${APP_DB_PASSWORD}
SYSTEM_DB_PASSWORD=${SYSTEM_DB_PASSWORD}
SEED_ADMIN_EMAIL=${SEED_ADMIN_EMAIL:-}
SEED_ADMIN_PASSWORD=${SEED_ADMIN_PASSWORD:-}
EOF
      ;;
    worker)
      common_app_vars
      echo "RAILWAY_DOCKERFILE_PATH=apps/worker/Dockerfile"
      ;;
    wa-gateway)
      cat <<EOF
RAILWAY_DOCKERFILE_PATH=apps/wa-gateway/Dockerfile
NODE_ENV=production
TZ=America/Bogota
HOST=::
PORT=3002
REDIS_URL=${REDIS}
INTERNAL_QUEUE_SECRET=${INTERNAL_QUEUE_SECRET}
WA_SESSION_KEY=${WA_SESSION_KEY}
WA_GATEWAY_MODE=${WA_GATEWAY_MODE:-simulated}
EOF
      ;;
    storefront)
      cat <<EOF
RAILWAY_DOCKERFILE_PATH=apps/storefront/Dockerfile
HOST=::
PORT=3001
NUXT_API_INTERNAL_URL=${API_INTERNAL}/api
NUXT_PUBLIC_API_URL=/api
NUXT_PROXY_API=false
NUXT_PUBLIC_SITE_URL=${SITE_ORIGIN}
NUXT_PUBLIC_MAIN_HOSTS=$([ "$SINGLE_HOST" = true ] && echo "${SITE_HOST}" || echo "${DOMAIN},www.${DOMAIN}")
NUXT_PUBLIC_ASSETS_ORIGIN=${ASSETS_ORIGIN}
NUXT_PUBLIC_PANEL_ORIGINS=${APP_ORIGIN}
NUXT_PUBLIC_TURNSTILE_SITE_KEY=${TURNSTILE_SITE_KEY:-}
EOF
      ;;
    web)
      cat <<EOF
RAILWAY_DOCKERFILE_PATH=infra/caddy/Dockerfile
CADDY_CONFIG=${CADDY_FILE}
DOMAIN=${SITE_HOST}
ASSETS_ORIGIN=${ASSETS_ORIGIN}
STOREFRONT_ORIGINS=${SITE_ORIGIN}
API_UPSTREAM=\${{api.RAILWAY_PRIVATE_DOMAIN}}:3000
STOREFRONT_UPSTREAM=\${{storefront.RAILWAY_PRIVATE_DOMAIN}}:3001
FILES_UPSTREAM=\${{minio.RAILWAY_PRIVATE_DOMAIN}}:9000
EOF
      ;;
    gotenberg) echo "RAILWAY_DOCKERFILE_PATH=infra/railway/gotenberg.Dockerfile" ;;
    minio)
      cat <<EOF
RAILWAY_DOCKERFILE_PATH=infra/railway/minio.Dockerfile
MINIO_ROOT_USER=${MINIO_ROOT_USER}
MINIO_ROOT_PASSWORD=${MINIO_ROOT_PASSWORD}
EOF
      ;;
  esac
}

ALL=(api worker wa-gateway storefront web)
[ "${WITH_GOTENBERG:-true}" = "true" ] && ALL=(gotenberg "${ALL[@]}")
[ "$STORAGE" = "minio" ] && ALL=(minio "${ALL[@]}")
[ "${#SERVICES[@]}" -gt 0 ] || SERVICES=("${ALL[@]}")

set_vars() {
  local svc="$1" args=()
  while IFS= read -r line; do
    [ -n "$line" ] && args+=(--set "$line")
  done < <(vars_for "$svc")
  if $DRY_RUN; then railway variables --service "$svc" --skip-deploys "${args[@]}"
  else railway variables --service "$svc" --skip-deploys "${args[@]}" >/dev/null; fi
  echo "  ✔ variables de $svc (${#args[@]})"
}

if $SETUP; then
  echo "▶ Bases de datos administradas (si ya existen, Railway lo indicará)…"
  railway add --database postgres || true
  railway add --database redis || true
  echo "▶ Servicios…"
  for svc in "${ALL[@]}"; do railway add --service "$svc" || true; done
  echo "▶ Volúmenes persistentes…"
  railway volume add --service wa-gateway --mount-path /data/sessions || true
  [ "$STORAGE" = "minio" ] && { railway volume add --service minio --mount-path /data || true; }
  echo "▶ Variables…"
  for svc in "${ALL[@]}"; do set_vars "$svc"; done
  echo "▶ Dominios del servicio web (luego crea los CNAME que indique Railway en tu DNS)…"
  if [ "$SINGLE_HOST" = true ]; then
    railway domain --service web || true   # genera <algo>.up.railway.app
  else
    for d in "app.${DOMAIN}" "${DOMAIN}" "*.${DOMAIN}"; do railway domain "$d" --service web || true; done
    [ "$STORAGE" = "minio" ] && { railway domain "files.${DOMAIN}" --service web || true; }
  fi
else
  echo "▶ Variables…"
  for svc in "${SERVICES[@]}"; do set_vars "$svc"; done
fi

echo "▶ Desplegando: ${SERVICES[*]}"
for svc in "${SERVICES[@]}"; do
  echo "  → $svc"
  railway up --service "$svc" --detach
done
echo "✔ Enviado a Railway. Sigue el progreso con: railway logs --service api"
if [ "$SINGLE_HOST" = true ]; then
  echo "  Verifica: railway domain --service web  →  https://<dominio>/api/health  ({\"status\":\"ok\"})"
  echo "  Panel: https://<dominio>/   ·   Tiendas: https://<dominio>/t/{slug}"
  echo "  Agrega <dominio> a los Hostnames de tu widget de Turnstile."
else
  echo "  Verifica: https://app.${DOMAIN}/api/health → {\"status\":\"ok\"}"
fi
