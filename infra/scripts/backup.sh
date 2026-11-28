#!/usr/bin/env bash
# Copia de seguridad cifrada (restic: cifrado AES-256 en reposo) de PostgreSQL, MinIO y sesiones de WhatsApp.
# Retención: 7 diarias, 4 semanales, 6 mensuales. Programar en cron (03:30 America/Bogota):
#   30 3 * * * cd /opt/vendeya && bash infra/scripts/backup.sh >> /var/log/vendeya-backup.log 2>&1
set -euo pipefail
cd "$(dirname "$0")/../.."
set -a; . ./.env; set +a
: "${RESTIC_REPOSITORY:?}" "${RESTIC_PASSWORD:?}"
COMPOSE="docker compose -f docker-compose.prod.yml --env-file .env"
WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT
STAMP="$(date +%Y%m%d-%H%M)"

restic snapshots >/dev/null 2>&1 || restic init

echo "▶ pg_dump"
$COMPOSE exec -T postgres pg_dump -U postgres -d vendeya -Fc --no-owner > "$WORK/vendeya-$STAMP.dump"
restic backup --tag postgres "$WORK/vendeya-$STAMP.dump"

echo "▶ MinIO (imágenes y comprobantes)"
docker run --rm -v vendeya_miniodata:/data:ro -v "$WORK":/out alpine tar czf "/out/minio-$STAMP.tgz" -C /data .
restic backup --tag minio "$WORK/minio-$STAMP.tgz"

echo "▶ Sesiones de WhatsApp (ya cifradas con WA_SESSION_KEY)"
docker run --rm -v vendeya_wasessions:/data:ro -v "$WORK":/out alpine tar czf "/out/wa-$STAMP.tgz" -C /data .
restic backup --tag wasessions "$WORK/wa-$STAMP.tgz"

restic forget --prune --keep-daily 7 --keep-weekly 4 --keep-monthly 6
restic check --read-data-subset=5%
echo "✔ Copia completada $STAMP"
