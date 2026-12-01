/* eslint-disable no-console */
import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';
import { bootstrapPlans } from '../src/plans/plan-bootstrap';
import { seedDemo } from './seed-data';
import { seedEInvoicing } from './seed-einvoicing';
import { seedPos } from './seed-pos';

const GLOBAL_PRODUCTS = [
  { barcode: '7702511000014', name: 'Arroz Diana 500 g', brand: 'Diana', category: 'Granos', description: 'Arroz blanco premium' },
  { barcode: '7702109000017', name: 'Aceite Premier 1 L', brand: 'Premier', category: 'Aceites', description: 'Aceite vegetal de soya' },
  { barcode: '7702406000014', name: 'Azúcar Manuelita 1 kg', brand: 'Manuelita', category: 'Granos', description: 'Azúcar blanca refinada' },
  { barcode: '7702032000016', name: 'Café Sello Rojo 500 g', brand: 'Sello Rojo', category: 'Café', description: 'Café tostado y molido' },
  { barcode: '7702004000013', name: 'Cerveza Águila lata 330 ml', brand: 'Bavaria', category: 'Bebidas', description: 'Cerveza tipo lager' },
  { barcode: '7702535000011', name: 'Chocolatina Jet 12 g', brand: 'Jet', category: 'Confitería', description: 'Chocolate con leche' },
  { barcode: '7702354000016', name: 'Leche Alquería entera 1 L', brand: 'Alquería', category: 'Lácteos', description: 'Leche entera UHT' },
  { barcode: '7702090000019', name: 'Gaseosa Colombiana 400 ml', brand: 'Postobón', category: 'Bebidas', description: 'Gaseosa sabor kola' },
];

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
    // Biblioteca global por código de barras (datos públicos del producto; sin precios ni datos de tiendas).
    for (const g of GLOBAL_PRODUCTS) await sys.globalProduct.upsert({ where: { barcode: g.barcode }, create: g, update: {} });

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
      await seedEInvoicing(sys);
      await seedPos(sys);
    }
  } finally {
    await sys.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
