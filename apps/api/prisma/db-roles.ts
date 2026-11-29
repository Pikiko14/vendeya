/* eslint-disable no-console */
/**
 * Crea o actualiza los roles de base de datos de VendeYa en una base administrada (Railway, Render,
 * RDS…) donde no podemos ejecutar infra/postgres/01-roles.sh al iniciar el contenedor.
 *
 *  - vendeya_app:    rol del API, SIN BYPASSRLS (las políticas multi-tenant aplican siempre).
 *  - vendeya_system: procesos de sistema (login, webhooks, jobs), con BYPASSRLS.
 *
 * Se conecta con DATABASE_URL_MIGRATE (dueño de la base) y es idempotente: se puede ejecutar en
 * cada despliegue. Las contraseñas vienen de APP_DB_PASSWORD y SYSTEM_DB_PASSWORD.
 *   node dist/prisma/db-roles.js
 */
import { PrismaClient } from '@prisma/client';

const SAFE_PASSWORD = /^[A-Za-z0-9_\-.~+/=]{24,200}$/;

function password(name: string): string {
  const v = process.env[name] ?? '';
  // Se interpolan en SQL (CREATE ROLE no admite parámetros): solo caracteres seguros y longitud mínima.
  if (!SAFE_PASSWORD.test(v)) {
    throw new Error(`${name} debe tener al menos 24 caracteres [A-Za-z0-9_-.~+/=] (genera con: openssl rand -hex 32)`);
  }
  return v;
}

async function main() {
  const url = process.env.DATABASE_URL_MIGRATE;
  if (!url) throw new Error('Falta DATABASE_URL_MIGRATE');
  const appPass = password('APP_DB_PASSWORD');
  const sysPass = password('SYSTEM_DB_PASSWORD');
  const db = new PrismaClient({ datasourceUrl: url });
  try {
    const [{ current_user: owner, current_database: dbName }] = await db.$queryRaw<Array<{ current_user: string; current_database: string }>>`SELECT current_user, current_database()`;
    const ident = (s: string) => `"${s.replace(/"/g, '""')}"`;
    const roles: Array<[string, string, string]> = [
      ['vendeya_app', appPass, 'NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE'],
      ['vendeya_system', sysPass, 'NOSUPERUSER BYPASSRLS NOCREATEDB NOCREATEROLE'],
    ];
    for (const [role, pass, attrs] of roles) {
      const exists = await db.$queryRaw<Array<{ n: number }>>`SELECT 1 AS n FROM pg_roles WHERE rolname = ${role}`;
      const verb = exists.length ? 'ALTER' : 'CREATE';
      await db.$executeRawUnsafe(`${verb} ROLE ${role} LOGIN PASSWORD '${pass}' ${attrs}`);
      console.log(`✔ rol ${role} ${exists.length ? 'actualizado' : 'creado'}`);
    }
    const stmts = [
      `GRANT CONNECT ON DATABASE ${ident(dbName)} TO vendeya_app, vendeya_system`,
      `GRANT USAGE ON SCHEMA public TO vendeya_app, vendeya_system`,
      `ALTER DEFAULT PRIVILEGES FOR ROLE ${ident(owner)} IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO vendeya_app, vendeya_system`,
      `ALTER DEFAULT PRIVILEGES FOR ROLE ${ident(owner)} IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO vendeya_app, vendeya_system`,
      `ALTER DEFAULT PRIVILEGES FOR ROLE ${ident(owner)} IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO vendeya_app, vendeya_system`,
    ];
    for (const s of stmts) await db.$executeRawUnsafe(s);
    console.log('✔ permisos por defecto configurados (las migraciones aplican los REVOKE específicos)');
  } finally {
    await db.$disconnect();
  }
}

main().catch((e) => {
  console.error('✖', e instanceof Error ? e.message : e);
  process.exit(1);
});
