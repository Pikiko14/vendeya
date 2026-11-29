#!/bin/sh
# Punto de entrada del API. En plataformas sin servicio "migrate" aparte (Railway, Render…)
# define RUN_MIGRATIONS=true en el servicio api: antes de arrancar se crean/actualizan los roles
# de base de datos, se aplican las migraciones (prisma usa un candado, es seguro con réplicas)
# y se siembran planes (y superadmin solo si se definen SEED_ADMIN_*). En el VPS lo hace deploy.sh.
set -eu
if [ "${RUN_MIGRATIONS:-false}" = "true" ]; then
  echo "▶ Roles de base de datos…"
  node dist/prisma/db-roles.js
  echo "▶ Migraciones…"
  npx prisma migrate deploy
  echo "▶ Planes y datos base…"
  node dist/prisma/seed.js
fi
exec "$@"
