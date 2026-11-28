#!/bin/sh
# Crea los roles de aplicación:
#  - vendeya_app: rol del API, SIN bypass de RLS (las políticas multi-tenant aplican siempre).
#  - vendeya_system: rol de procesos de sistema (login, webhooks, jobs), con BYPASSRLS.
# Las migraciones las ejecuta el dueño de la base (POSTGRES_USER).
set -eu
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<SQL
DO \$\$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'vendeya_app') THEN
    CREATE ROLE vendeya_app LOGIN PASSWORD '${APP_DB_PASSWORD}' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'vendeya_system') THEN
    CREATE ROLE vendeya_system LOGIN PASSWORD '${SYSTEM_DB_PASSWORD}' NOSUPERUSER BYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
END \$\$;
GRANT CONNECT ON DATABASE "$POSTGRES_DB" TO vendeya_app, vendeya_system;
GRANT USAGE ON SCHEMA public TO vendeya_app, vendeya_system;
ALTER DEFAULT PRIVILEGES FOR ROLE "$POSTGRES_USER" IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO vendeya_app, vendeya_system;
ALTER DEFAULT PRIVILEGES FOR ROLE "$POSTGRES_USER" IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO vendeya_app, vendeya_system;
ALTER DEFAULT PRIVILEGES FOR ROLE "$POSTGRES_USER" IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO vendeya_app, vendeya_system;
-- Base de pruebas automatizadas
SELECT 'CREATE DATABASE vendeya_test' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'vendeya_test')\gexec
SQL
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname vendeya_test <<SQL
GRANT CONNECT ON DATABASE vendeya_test TO vendeya_app, vendeya_system;
GRANT USAGE ON SCHEMA public TO vendeya_app, vendeya_system;
ALTER DEFAULT PRIVILEGES FOR ROLE "$POSTGRES_USER" IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO vendeya_app, vendeya_system;
ALTER DEFAULT PRIVILEGES FOR ROLE "$POSTGRES_USER" IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO vendeya_app, vendeya_system;
ALTER DEFAULT PRIVILEGES FOR ROLE "$POSTGRES_USER" IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO vendeya_app, vendeya_system;
SQL
