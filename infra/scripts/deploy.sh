#!/usr/bin/env bash
# Despliegue con caída mínima: build → backup → migraciones → reinicio servicio por servicio.
#   cd /opt/vendeya && bash infra/scripts/deploy.sh [git-ref]
set -euo pipefail
cd "$(dirname "$0")/../.."
REF="${1:-main}"
COMPOSE="docker compose -f docker-compose.prod.yml --env-file .env"

[ -f .env ] || { echo "Falta .env"; exit 1; }
[ "$(stat -c %a .env)" = "600" ] || { echo "El archivo .env debe tener permisos 600 (chmod 600 .env)"; exit 1; }

if [ -d .git ]; then
  git fetch --tags origin && git checkout -q "$REF" && git pull -q --ff-only origin "$REF" || true
  export TAG="$(git rev-parse --short HEAD)"
else
  # Código subido sin git (git archive): la versión viene en el archivo REVISION.
  export TAG="$(cat REVISION 2>/dev/null || date +%Y%m%d%H%M)"
fi

echo "▶ Construyendo imágenes ($TAG)…"
$COMPOSE build --pull api worker wa-gateway storefront caddy

echo "▶ Copia de seguridad previa…"
if [ -n "$($COMPOSE ps -q postgres 2>/dev/null)" ]; then
  bash infra/scripts/backup.sh || { echo "La copia falló: se aborta el despliegue"; exit 1; }
else
  echo "  (primer despliegue: PostgreSQL aún no existe, no hay nada que respaldar)"
fi

echo "▶ Infraestructura…"
$COMPOSE up -d postgres redis minio gotenberg

echo "▶ Migraciones (prisma migrate deploy; solo migraciones aditivas y probadas)…"
$COMPOSE run --rm migrate

echo "▶ Reinicio por servicio…"
for svc in api worker wa-gateway storefront; do
  $COMPOSE up -d --no-deps "$svc"
  for i in $(seq 1 30); do
    status="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}running{{end}}' "$($COMPOSE ps -q "$svc")" 2>/dev/null || echo starting)"
    [ "$status" = "healthy" ] || [ "$status" = "running" ] && break
    sleep 2
  done
  echo "  ✔ $svc ($status)"
done
$COMPOSE up -d --no-deps caddy
# Limpieza: conserva la versión actual y la anterior (para volver atrás) y deja ~3 GB de caché de build.
for svc in api worker wa-gateway storefront web; do
  docker images "vendeya/$svc" --format '{{.CreatedAt}}|{{.Tag}}' | sort -r | cut -d'|' -f2 | tail -n +3 |
    while read -r old; do [ "$old" != "$TAG" ] && docker rmi "vendeya/$svc:$old" >/dev/null 2>&1 || true; done
done
docker image prune -f >/dev/null
docker builder prune -f --keep-storage 3GB >/dev/null 2>&1 || true
echo "✔ Desplegado $TAG"
