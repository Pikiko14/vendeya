/* eslint-disable no-console */
import type { PrismaClient } from '@prisma/client';
import { DEFAULT_SECTIONS, themeTokensSchema } from '@vendeya/shared';
import * as argon2 from 'argon2';
import { seedCatalog } from './seed-catalog';

export const DEMO_PASSWORD = 'VendeYa-Demo-2026';

type DemoMerchant = {
  slug: string;
  name: string;
  businessType: string;
  plan: string;
  city: string;
  owner: { email: string; name: string };
  staff: Array<{ email: string; name: string; role: string; allLocations?: boolean }>;
  locations: Array<{ name: string; type: string; address: string; neighborhood: string; lat: number; lng: number; sellsToPublic: boolean }>;
  zones: Array<{ name: string; neighborhoods: string[]; cost: number; minOrder: number; etaMinutes: number }>;
  theme: Record<string, unknown>;
  hours: [number, number];
  paymentMethods: Array<Record<string, unknown>>;
};

export const DEMO_MERCHANTS: DemoMerchant[] = [
  {
    slug: 'moda-andina',
    name: 'Moda Andina',
    businessType: 'FASHION',
    plan: 'PRO',
    city: 'Bogotá',
    owner: { email: 'moda@vendeya.demo', name: 'Valentina Rojas' },
    staff: [
      { email: 'vendedor.moda@vendeya.demo', name: 'Andrés Castillo', role: 'SELLER' },
      { email: 'chat.moda@vendeya.demo', name: 'Laura Gómez', role: 'CHAT_AGENT', allLocations: true },
    ],
    locations: [
      { name: 'Tienda Chapinero', type: 'STORE', address: 'Cra. 13 # 57-20', neighborhood: 'Chapinero', lat: 4.6418, lng: -74.0631, sellsToPublic: true },
      { name: 'Tienda Usaquén', type: 'STORE', address: 'Cl. 119 # 6-14', neighborhood: 'Usaquén', lat: 4.6952, lng: -74.0312, sellsToPublic: true },
    ],
    zones: [
      { name: 'Chapinero y Teusaquillo', neighborhoods: ['Chapinero', 'Teusaquillo', 'Galerías', 'La Soledad'], cost: 8000, minOrder: 50000, etaMinutes: 120 },
      { name: 'Norte', neighborhoods: ['Usaquén', 'Cedritos', 'Santa Bárbara', 'Chicó'], cost: 10000, minOrder: 60000, etaMinutes: 150 },
    ],
    theme: { template: 'boutique', primary: '#1f2937', accent: '#e11d48', fontHeading: 'Fraunces', fontBody: 'DM Sans', cardStyle: 'full-image', radius: 4 },
    hours: [10 * 60, 20 * 60],
    paymentMethods: [
      { code: 'BRE_B', enabled: true, accountName: 'Moda Andina SAS', accountKey: '@modaandina' },
      { code: 'NEQUI', enabled: true, accountName: 'Moda Andina', accountKey: '3001234567' },
      { code: 'CASH_ON_DELIVERY', enabled: true },
    ],
  },
  {
    slug: 'sabor-paisa',
    name: 'Sabor Paisa',
    businessType: 'RESTAURANT',
    plan: 'ENTREPRENEUR',
    city: 'Medellín',
    owner: { email: 'restaurante@vendeya.demo', name: 'Juan Pablo Ospina' },
    staff: [{ email: 'cocina@vendeya.demo', name: 'Marta Restrepo', role: 'WAREHOUSE', allLocations: true }],
    locations: [
      { name: 'Sabor Paisa Laureles', type: 'STORE', address: 'Cra. 70 # 44-30', neighborhood: 'Laureles', lat: 6.2459, lng: -75.5897, sellsToPublic: true },
    ],
    zones: [
      { name: 'Laureles - Estadio', neighborhoods: ['Laureles', 'Estadio', 'Conquistadores', 'Carlos E. Restrepo'], cost: 4000, minOrder: 20000, etaMinutes: 40 },
      { name: 'Belén', neighborhoods: ['Belén', 'La Mota', 'Los Alpes'], cost: 6000, minOrder: 30000, etaMinutes: 55 },
    ],
    theme: { template: 'menu', primary: '#b45309', accent: '#16a34a', fontHeading: 'Sora', fontBody: 'Inter', cardStyle: 'border', radius: 16 },
    hours: [11 * 60, 22 * 60],
    paymentMethods: [
      { code: 'NEQUI', enabled: true, accountName: 'Sabor Paisa', accountKey: '3104567890' },
      { code: 'DAVIPLATA', enabled: true, accountName: 'Sabor Paisa', accountKey: '3104567890' },
      { code: 'CASH_ON_DELIVERY', enabled: true },
    ],
  },
  {
    slug: 'el-surtidor',
    name: 'Distribuidora El Surtidor',
    businessType: 'DISTRIBUTOR',
    plan: 'DISTRIBUTOR',
    city: 'Cali',
    owner: { email: 'distribuidor@vendeya.demo', name: 'Carlos Mosquera' },
    staff: [
      { email: 'vendedor.ruta@vendeya.demo', name: 'Jhon Fredy Valencia', role: 'SELLER' },
      { email: 'bodega@vendeya.demo', name: 'Diana Caicedo', role: 'WAREHOUSE' },
      { email: 'agente@vendeya.demo', name: 'Sofía Arboleda', role: 'CHAT_AGENT', allLocations: true },
      { email: 'admin.surtidor@vendeya.demo', name: 'Ricardo Lozano', role: 'ADMIN', allLocations: true },
    ],
    locations: [
      { name: 'Bodega Principal Acopi', type: 'WAREHOUSE', address: 'Cl. 15 # 26-100, Acopi', neighborhood: 'Acopi', lat: 3.4185, lng: -76.5145, sellsToPublic: true },
      { name: 'Punto de venta Sur', type: 'STORE', address: 'Cra. 39 # 5-60', neighborhood: 'El Lido', lat: 3.4268, lng: -76.5448, sellsToPublic: true },
    ],
    zones: [
      { name: 'Sur de Cali', neighborhoods: ['El Lido', 'Tequendama', 'Ciudad Jardín', 'Pance', 'El Ingenio'], cost: 0, minOrder: 150000, etaMinutes: 1440 },
      { name: 'Centro y Norte', neighborhoods: ['San Fernando', 'Granada', 'Centenario', 'La Flora'], cost: 5000, minOrder: 200000, etaMinutes: 1440 },
    ],
    theme: { template: 'wholesale', primary: '#047857', accent: '#f59e0b', fontHeading: 'Space Grotesk', fontBody: 'Inter', cardStyle: 'border', radius: 8, density: 'compact' },
    hours: [6 * 60, 17 * 60],
    paymentMethods: [
      { code: 'BRE_B', enabled: true, accountName: 'El Surtidor SAS', accountKey: '@elsurtidor' },
      { code: 'TRANSFER', enabled: true, accountName: 'El Surtidor SAS', accountKey: 'Bancolombia Ahorros 123-456789-00' },
      { code: 'CASH_ON_DELIVERY', enabled: true },
    ],
  },
];

export async function seedDemo(sys: PrismaClient) {
  const passwordHash = await argon2.hash(DEMO_PASSWORD, { type: argon2.argon2id });
  for (const d of DEMO_MERCHANTS) {
    if (await sys.merchant.findUnique({ where: { slug: d.slug } })) {
      console.log(`· ${d.name} ya existe`);
      continue;
    }
    const plan = await sys.plan.findUniqueOrThrow({ where: { code: d.plan } });
    const merchant = await sys.merchant.create({
      data: {
        slug: d.slug,
        name: d.name,
        businessType: d.businessType,
        city: d.city,
        legalIdType: 'NIT',
        legalId: `900${Math.floor(100000 + Math.random() * 899999)}-1`,
        email: d.owner.email,
        phone: '3001112233',
        whatsappPhone: '573001112233',
        onboardingStep: 5,
        onboardingDone: true,
        paymentMethods: d.paymentMethods as never,
        settings: { reservationMinutes: 30, lowStockThreshold: 3, conversationRetentionDays: 365, closedBehavior: 'SCHEDULED', slaMinutes: 15, autoAssignConversations: true, adjustmentApprovalThreshold: 20 },
        botSettings: {
          enabled: true,
          name: d.businessType === 'RESTAURANT' ? 'Paisita' : 'Asistente',
          tone: d.businessType === 'DISTRIBUTOR' ? 'formal' : 'cercano',
          greeting: `¡Hola {nombre}! 👋 Bienvenido a ${d.name}. ¿En qué te podemos ayudar?`,
          offHoursMessage: 'Estamos cerrados en este momento. Deja tu pedido y lo confirmamos al abrir.',
          orderConfirmation: '✅ Pedido #{pedido} recibido por {total}. Te avisamos cuando esté confirmado.',
        },
      },
    });
    await sys.subscription.create({
      data: { merchantId: merchant.id, planId: plan.id, currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) },
    });
    await sys.merchantCounter.create({ data: { merchantId: merchant.id } });
    await sys.storeTheme.create({ data: { merchantId: merchant.id, tokens: themeTokensSchema.parse(d.theme) } });
    await sys.storePage.create({
      data: {
        merchantId: merchant.id,
        sections: [
          { id: 'hero', type: 'hero', enabled: true, title: d.name, subtitle: heroSubtitle(d.businessType) },
          ...DEFAULT_SECTIONS.filter((s) => s.type !== 'hero'),
          {
            id: 'testimonials',
            type: 'testimonials',
            enabled: true,
            title: 'Lo que dicen nuestros clientes',
            items: [
              { title: 'Excelente servicio', body: 'Pedí por WhatsApp y llegó el mismo día. ¡Recomendados!', author: 'Camila R.' },
              { title: 'Muy buena calidad', body: 'Los precios son justos y atienden súper rápido.', author: 'Felipe M.' },
            ],
          },
          {
            id: 'faq',
            type: 'faq',
            enabled: true,
            title: 'Preguntas frecuentes',
            items: [
              { title: '¿Hacen domicilios?', body: 'Sí, revisa las zonas de entrega y costos en la sección de información.' },
              { title: '¿Cómo pago?', body: 'Aceptamos Bre-B, Nequi y contraentrega.' },
            ],
          },
        ] as never,
      },
    });
    const locations = [];
    for (const l of d.locations) {
      const loc = await sys.location.create({ data: { ...l, merchantId: merchant.id, city: d.city, phone: '6012345678' } });
      locations.push(loc);
      await sys.schedule.createMany({
        data: [1, 2, 3, 4, 5, 6, 0].map((weekday) => ({
          merchantId: merchant.id,
          locationId: loc.id,
          weekday,
          opensAt: weekday === 0 ? d.hours[0] + 60 : d.hours[0],
          closesAt: weekday === 0 ? d.hours[1] - 120 : d.hours[1],
        })),
      });
    }
    for (const z of d.zones) {
      await sys.deliveryZone.create({ data: { ...z, merchantId: merchant.id, type: 'NEIGHBORHOODS', locationId: locations[0].id } });
    }
    const owner = await upsertUser(sys, d.owner.email, d.owner.name, passwordHash);
    await sys.membership.create({ data: { userId: owner.id, merchantId: merchant.id, role: 'OWNER', allLocations: true } });
    for (const s of d.staff) {
      const u = await upsertUser(sys, s.email, s.name, passwordHash);
      await sys.membership.create({
        data: {
          userId: u.id,
          merchantId: merchant.id,
          role: s.role,
          allLocations: !!s.allLocations,
          locationIds: s.allLocations ? [] : [locations[0].id],
        },
      });
    }
    await sys.priceList.create({ data: { merchantId: merchant.id, name: 'Público', code: 'PUBLIC', isDefault: true } });
    if (d.businessType === 'DISTRIBUTOR') {
      await sys.priceList.create({ data: { merchantId: merchant.id, name: 'Mayorista', code: 'WHOLESALE' } });
      await sys.priceList.create({ data: { merchantId: merchant.id, name: 'Tenderos VIP', code: 'VIP' } });
    }
    await sys.channel.create({ data: { merchantId: merchant.id, type: 'WEBCHAT', provider: 'WEB', name: 'Chat web', status: 'CONNECTED' } });
    await seedCatalog(sys, merchant.id, d.slug, locations.map((l) => l.id), owner.id);
    console.log(`✔ ${d.name} (${d.plan}) → /t/${d.slug}`);
  }
}

async function upsertUser(sys: PrismaClient, email: string, name: string, passwordHash: string) {
  return sys.user.upsert({
    where: { email },
    create: { email, name, passwordHash, emailVerifiedAt: new Date() },
    update: {},
  });
}

function heroSubtitle(type: string) {
  if (type === 'RESTAURANT') return 'Comida paisa de verdad, a domicilio en Medellín';
  if (type === 'DISTRIBUTOR') return 'Abarrotes al por mayor para tiendas y minimercados del Valle';
  return 'Moda colombiana hecha con amor. Envíos en Bogotá';
}
