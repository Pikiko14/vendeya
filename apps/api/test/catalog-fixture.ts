import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { auth, TestMerchant } from './helpers';

export async function buildCatalog(http: ReturnType<typeof request>, m: TestMerchant, app: NestExpressApplication) {
  const loc = (await http.get('/api/locations').set(auth(m.token))).body[0].id;
  await http.put(`/api/locations/${loc}/schedules`).set(auth(m.token)).send({ items: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opensAt: 0, closesAt: 1440 })) }).expect(200);
  await http.patch(`/api/locations/${loc}`).set(auth(m.token)).send({ openOnHolidays: true, address: 'Cra 13 # 57-20', neighborhood: 'Chapinero' });
  await http.put('/api/merchant/payment-methods').set(auth(m.token)).send({ methods: [{ code: 'NEQUI', enabled: true, accountKey: '3001234567', accountName: 'Tienda' }, { code: 'CASH_ON_DELIVERY', enabled: true }] }).expect(200);
  await http.post('/api/zones').set(auth(m.token)).send({ name: 'Chapinero', type: 'NEIGHBORHOODS', neighborhoods: ['Chapinero', 'Teusaquillo'], cost: 5000, locationId: loc }).expect(201);
  const products = [
    { name: 'Camiseta Básica', basePrice: 45000, attributes: [{ name: 'Talla', values: ['S', 'M', 'L'] }, { name: 'Color', values: ['Negro', 'Blanco', 'Azul'] }] },
    { name: 'Jean Mom Fit', basePrice: 129000, attributes: [{ name: 'Talla', values: ['6', '8', '10'] }] },
    { name: 'Arroz Diana 500 g', brand: 'Diana', basePrice: 3200, saleUnits: [{ name: 'Paca x25', factor: 25, price: 75000 }] },
    { name: 'Aceite Premier 1 L', brand: 'Premier', basePrice: 11500, saleUnits: [{ name: 'Caja x12', factor: 12, price: 129000 }] },
    { name: 'Cerveza Águila Lata', brand: 'Bavaria', basePrice: 3300, saleUnits: [{ name: 'Six pack', factor: 6, price: 18500 }, { name: 'Caja x24', factor: 24, price: 70000 }] },
    { name: 'Gaseosa Coca-Cola 1.5 L', basePrice: 6500 },
    { name: 'Café Sello Rojo 500 g', brand: 'Sello Rojo', basePrice: 17900 },
    { name: 'Bandeja Paisa', basePrice: 38000 },
    { name: 'Empanadas Paisas', basePrice: 2000 },
    { name: 'Limonada de Coco', basePrice: 9500, attributes: [{ name: 'Tamaño', values: ['Personal', 'Jarra'] }] },
  ];
  const ids: string[] = [];
  for (const p of products) {
    const r = await http.post('/api/products').set(auth(m.token)).send(p).expect(201);
    for (const v of r.body.variants) ids.push(v.id);
  }
  await http.post('/api/inventory/entries').set(auth(m.token)).send({ locationId: loc, items: ids.map((variantId) => ({ variantId, quantity: 500, unitCost: 1000 })) }).expect(201);
  const prisma = app.get(PrismaService);
  for (const s of [
    { term: 'cerveza', synonyms: ['pola', 'polas', 'birra'] },
    { term: 'gaseosa', synonyms: ['refresco', 'soda'] },
    { term: 'cafe', synonyms: ['tinto', 'cafecito'] },
    { term: 'camiseta', synonyms: ['camisa', 'franela'] },
  ]) {
    await prisma.system.synonym.create({ data: { merchantId: m.merchantId, ...s } });
  }
  await prisma.system.botFaq.create({ data: { merchantId: m.merchantId, question: '¿Hacen factura electrónica?', variants: ['dan factura', 'necesito factura con nit'], answer: 'Sí, emitimos factura electrónica. Envíanos tu NIT y correo.' } });
  return loc;
}

