#!/usr/bin/env bash
# Restauración desde restic. Probar MENSUALMENTE en un servidor de pruebas (ver README, "Prueba de restauración").
#   bash infra/scripts/restore.sh latest            # restaura PostgreSQL
#   bash infra/scripts/restore.sh latest --minio    # además restaura MinIO
set -euo pipefail
cd "$(dirname "$0")/../.."
set -a; . ./.env; set +a
SNAP="${1:-latest}"
COMPOSE="docker compose -f docker-compose.prod.yml --env-file .env"
WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT

restic restore "$SNAP" --tag postgres --target "$WORK"
DUMP="$(find "$WORK" -name 'vendeya-*.dump' | sort | tail -1)"
[ -n "$DUMP" ] || { echo "No se encontró el volcado"; exit 1; }

echo "⚠ Se detendrán api, worker y storefront y se reemplazará la base 'vendeya'."
read -r -p "Escribe RESTAURAR para continuar: " ok; [ "$ok" = "RESTAURAR" ] || exit 1
$COMPOSE stop api worker storefront caddy
$COMPOSE exec -T postgres psql -U postgres -c "DROP DATABASE IF EXISTS vendeya_restore;" -c "CREATE DATABASE vendeya_restore;"
$COMPOSE exec -T postgres pg_restore -U postgres -d vendeya_restore --no-owner < "$DUMP"
$COMPOSE exec -T postgres psql -U postgres -c "ALTER DATABASE vendeya RENAME TO vendeya_old_$(date +%s);" -c "ALTER DATABASE vendeya_restore RENAME TO vendeya;"
$COMPOSE exec -T postgres psql -U postgres -d vendeya -c "GRANT CONNECT ON DATABASE vendeya TO vendeya_app, vendeya_system; GRANT USAGE ON SCHEMA public TO vendeya_app, vendeya_system; GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO vendeya_app, vendeya_system; GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO vendeya_app, vendeya_system;"
# Reaplica los REVOKE de la migración de seguridad (tablas globales y de autenticación).
$COMPOSE exec -T postgres psql -U postgres -d vendeya -c "REVOKE INSERT, UPDATE, DELETE ON \"Plan\", \"GlobalProduct\", \"PlatformSetting\" FROM vendeya_app; REVOKE ALL ON \"User\", \"AuthSession\", \"RefreshToken\", \"EmailToken\", \"WebhookEvent\", \"SecurityAlert\" FROM vendeya_app; GRANT SELECT (id, email, name, phone, \"mfaEnabled\", \"emailVerifiedAt\", \"lastLoginAt\", \"createdAt\", \"deletedAt\") ON \"User\" TO vendeya_app;"

if [ "${2:-}" = "--minio" ]; then
  restic restore "$SNAP" --tag minio --target "$WORK"
  TGZ="$(find "$WORK" -name 'minio-*.tgz' | sort | tail -1)"
  docker run --rm -v vendeya_miniodata:/data -v "$(dirname "$TGZ")":/in alpine sh -c "tar xzf /in/$(basename "$TGZ") -C /data"
fi
$COMPOSE up -d
echo "✔ Restauración completada. Verifica /api/health y un inicio de sesión."
