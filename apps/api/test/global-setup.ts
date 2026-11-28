import { execSync } from 'node:child_process';
import { join } from 'node:path';

/** Migra la base de pruebas, la limpia y siembra planes antes de la suite. */
export default async function globalSetup() {
  require('./setup-env');
  const cwd = join(__dirname, '..');
  execSync('npx prisma migrate deploy', { cwd, stdio: 'ignore', env: process.env });
  const { PrismaClient } = require('@prisma/client');
  const admin = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL_MIGRATE });
  const tables: Array<{ tablename: string }> = await admin.$queryRaw`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  // Los triggers de solo inserción se desactivan solo para limpiar la base de pruebas.
  await admin.$executeRawUnsafe('SET session_replication_role = replica');
  await admin.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(', ')} CASCADE`);
  await admin.$executeRawUnsafe('SET session_replication_role = DEFAULT');
  const { bootstrapPlans } = require('../src/plans/plan-bootstrap');
  const sys = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL_SYSTEM });
  await bootstrapPlans(sys, { overwrite: true });
  await sys.$disconnect();
  await admin.$disconnect();
  const Redis = require('ioredis');
  const r = new Redis(process.env.REDIS_URL);
  await r.flushdb();
  await r.quit();
}
