/* eslint-disable no-console */
import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';
import { bootstrapPlans } from '../src/plans/plan-bootstrap';
import { seedDemo } from './seed-data';

/**
 * Seed:
 *  - Siempre: planes y configuración de plataforma (idempotente).
 *  - Superadmin SOLO si se definen SEED_ADMIN_EMAIL y SEED_ADMIN_PASSWORD (sin cuentas por defecto).
 *  - Datos demo SOLO con SEED_DEMO=true (nunca en producción).
 */
async function main() {
  const sys = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL_SYSTEM });
  try {
    await bootstrapPlans(sys);
    console.log('✔ Planes y configuración de plataforma');

    const adminEmail = process.env.SEED_ADMIN_EMAIL ?? (process.env.SEED_DEMO === 'true' ? 'admin@vendeya.demo' : undefined);
    const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? (process.env.SEED_DEMO === 'true' ? 'VendeYa-Demo-2026' : undefined);
    if (adminEmail && adminPassword) {
      const exists = await sys.user.findUnique({ where: { email: adminEmail } });
      if (!exists) {
        await sys.user.create({
          data: {
            email: adminEmail,
            name: 'Administrador de plataforma',
            passwordHash: await argon2.hash(adminPassword, { type: argon2.argon2id }),
            isPlatformAdmin: true,
            emailVerifiedAt: new Date(),
          },
        });
        console.log(`✔ Superadmin ${adminEmail}`);
      }
    }

    if (process.env.SEED_DEMO === 'true') {
      if (process.env.NODE_ENV === 'production' && process.env.ALLOW_DEMO_IN_PRODUCTION !== 'true') {
        throw new Error('SEED_DEMO no se permite en producción');
      }
      await seedDemo(sys);
    }
  } finally {
    await sys.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
