#!/usr/bin/env bash
# Copia todos los archivos de MinIO (local) a Cloudflare R2 con las mismas rutas, para pasar el
# almacenamiento a R2 sin romper imágenes ni comprobantes ya guardados. Idempotente: se puede repetir.
#
#   cd ~/vendeya && bash infra/scripts/migrate-storage-to-r2.sh
#
# Requiere en .env (además de MINIO_ROOT_USER/MINIO_ROOT_PASSWORD):
#   R2_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com
#   R2_BUCKET=vendeya
#   R2_ACCESS_KEY=...   R2_SECRET_KEY=...
# Después de copiar, activa R2 con: bash infra/scripts/migrate-storage-to-r2.sh --activate
# (escribe S3_* en .env y redespliega). MinIO sigue corriendo para volver atrás si hace falta.
set -euo pipefail
cd "$(dirname "$0")/../.."
set -a; . ./.env; set +a
: "${R2_ENDPOINT:?Define R2_ENDPOINT en .env}" "${R2_BUCKET:?Define R2_BUCKET en .env}"
: "${R2_ACCESS_KEY:?Define R2_ACCESS_KEY en .env}" "${R2_SECRET_KEY:?Define R2_SECRET_KEY en .env}"
[[ "$R2_ENDPOINT" =~ ^https://[a-z0-9]+\.r2\.cloudflarestorage\.com$ ]] || { echo "✖ R2_ENDPOINT inválido"; exit 1; }
[[ "$R2_BUCKET" =~ ^[a-z0-9][a-z0-9-]{1,62}$ ]] || { echo "✖ R2_BUCKET inválido"; exit 1; }

COMPOSE="docker compose -f docker-compose.prod.yml --env-file .env"

if [ "${1:-}" = "--activate" ]; then
  tmp="$(mktemp)"; chmod 600 "$tmp"
  grep -vE '^(S3_ENDPOINT|S3_PUBLIC_ENDPOINT|S3_REGION|S3_BUCKET|S3_ACCESS_KEY|S3_SECRET_KEY)=' .env > "$tmp"
  {
    echo "S3_ENDPOINT=$R2_ENDPOINT"
    echo "S3_PUBLIC_ENDPOINT=$R2_ENDPOINT"
    echo "S3_REGION=auto"
    echo "S3_BUCKET=$R2_BUCKET"
    echo "S3_ACCESS_KEY=$R2_ACCESS_KEY"
    echo "S3_SECRET_KEY=$R2_SECRET_KEY"
  } >> "$tmp"
  cp -p .env ".env.antes-r2"
  mv "$tmp" .env; chmod 600 .env
  echo "▶ .env apunta a R2 (copia anterior en .env.antes-r2). Reiniciando servicios…"
  $COMPOSE up -d --no-deps api worker storefront caddy
  echo "✔ R2 activo. Para volver a MinIO: cp -p .env.antes-r2 .env y repite el up."
  exit 0
fi

MINIO_CID="$($COMPOSE ps -q minio)"
[ -n "$MINIO_CID" ] || { echo "✖ MinIO no está corriendo"; exit 1; }
IMAGE="$(docker inspect -f '{{.Config.Image}}' "$MINIO_CID")"
NAME="vendeya-mc-migrate"
docker rm -f "$NAME" >/dev/null 2>&1 || true

# Contenedor temporal con el cliente mc: red interna (para llegar a MinIO) + red de salida (para R2).
docker create --name "$NAME" --network vendeya_internal \
  -e SRC_USER="$MINIO_ROOT_USER" -e SRC_PASS="$MINIO_ROOT_PASSWORD" \
  -e DST_URL="$R2_ENDPOINT" -e DST_USER="$R2_ACCESS_KEY" -e DST_PASS="$R2_SECRET_KEY" -e DST_BUCKET="$R2_BUCKET" \
  --entrypoint sh "$IMAGE" -c '
    set -e
    mc alias set src http://minio:9000 "$SRC_USER" "$SRC_PASS" >/dev/null
    mc alias set dst "$DST_URL" "$DST_USER" "$DST_PASS" --api S3v4 >/dev/null
    # R2 no implementa el listado con metadatos que usa "mc mirror --preserve": copia recursiva simple.
    mc cp --recursive src/vendeya/ "dst/$DST_BUCKET/"
    n_src=$(mc ls --recursive src/vendeya | wc -l)
    n_dst=$(mc ls --recursive "dst/$DST_BUCKET" | wc -l)
    echo "▶ Archivos en MinIO: $n_src · en R2: $n_dst"
    [ "$n_dst" -ge "$n_src" ] || { echo "✖ Faltan archivos en R2"; exit 1; }
  ' >/dev/null
docker network connect vendeya_egress "$NAME"
trap 'docker rm -f "$NAME" >/dev/null 2>&1 || true' EXIT
docker start -a "$NAME"
echo "✔ Copia verificada. Activa R2 con: bash infra/scripts/migrate-storage-to-r2.sh --activate"
