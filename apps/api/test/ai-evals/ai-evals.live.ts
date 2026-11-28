/**
 * Evals de IA con casos colombianos (pedidos en texto y comprobantes Nequi/Bancolombia/Daviplata).
 * Llaman al modelo REAL, por lo que solo corren con AI_MODE=live y ANTHROPIC_API_KEY definidos:
 *
 *   AI_MODE=live ANTHROPIC_API_KEY=... npx jest --testRegex "live\.ts$" --runInBand
 *
 * Los comprobantes se generan como imágenes sintéticas (SVG → PNG) con datos conocidos.
 */
import type { NestExpressApplication } from '@nestjs/platform-express';
import sharp from 'sharp';
import request from 'supertest';
import { AiGatewayService } from '../../src/ai/ai-gateway.service';
import { AiService } from '../../src/ai/ai.service';
import { runAsMerchant } from '../../src/common/context';
import { PrismaService } from '../../src/prisma/prisma.service';
import { StorageService } from '../../src/storage/storage.service';
import { buildCatalog } from '../catalog-fixture';
import { createTestApp, registerMerchant, setPlan } from '../helpers';

const live = process.env.AI_MODE_LIVE_EVALS === 'true' || (process.env.ANTHROPIC_API_KEY && process.argv.join(' ').includes('live'));
const d = live ? describe : describe.skip;

const ORDER_CASES: Array<{ text: string; expect: Array<{ product: string; qty: number }> }> = [
  { text: 'Buenas, me manda 3 pacas de arroz diana y 2 aceites premier porfa', expect: [{ product: 'Arroz', qty: 3 }, { product: 'Aceite', qty: 2 }] },
  { text: 'necesito para el negocio una caja de pola aguila y 4 gaseosas coca cola', expect: [{ product: 'Cerveza', qty: 1 }, { product: 'Gaseosa', qty: 4 }] },
  { text: 'mándeme lo de siempre pero con 5 cafés sello rojo', expect: [{ product: 'Café', qty: 5 }] },
  { text: 'quiero dos bandejas paisas y una limonada de coco en jarra para llevar', expect: [{ product: 'Bandeja', qty: 2 }, { product: 'Limonada', qty: 1 }] },
  { text: 'vecino regáleme media docena de empanadas', expect: [{ product: 'Empanadas', qty: 6 }] },
  { text: 'Me separa 2 camisetas negras talla M y un jean talla 8?', expect: [{ product: 'Camiseta', qty: 2 }, { product: 'Jean', qty: 1 }] },
];

const RECEIPTS = [
  { bank: 'Nequi', amount: 87500, ref: 'M4829173', date: '2026-11-27' },
  { bank: 'Bancolombia', amount: 1250000, ref: '0023987412', date: '2026-11-26' },
  { bank: 'Daviplata', amount: 32000, ref: 'DP77812', date: '2026-11-28' },
];

function receiptSvg(r: (typeof RECEIPTS)[number]) {
  const money = `$ ${r.amount.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="480" height="820"><rect width="100%" height="100%" fill="#ffffff"/>
  <rect width="100%" height="120" fill="${r.bank === 'Nequi' ? '#200020' : r.bank === 'Bancolombia' ? '#fdda24' : '#e30613'}"/>
  <text x="24" y="75" font-size="38" font-family="Arial" fill="${r.bank === 'Bancolombia' ? '#000' : '#fff'}">${r.bank}</text>
  <text x="24" y="190" font-size="26" font-family="Arial" fill="#222">¡Envío exitoso!</text>
  <text x="24" y="260" font-size="20" font-family="Arial" fill="#666">Valor</text>
  <text x="24" y="300" font-size="40" font-family="Arial" fill="#111">${money}</text>
  <text x="24" y="380" font-size="20" font-family="Arial" fill="#666">Para</text><text x="24" y="410" font-size="22" font-family="Arial">Distribuidora El Surtidor</text>
  <text x="24" y="480" font-size="20" font-family="Arial" fill="#666">Fecha</text><text x="24" y="510" font-size="22" font-family="Arial">${r.date.split('-').reverse().join('/')}</text>
  <text x="24" y="580" font-size="20" font-family="Arial" fill="#666">Referencia</text><text x="24" y="610" font-size="22" font-family="Arial">${r.ref}</text></svg>`);
}

d('Evals de IA (modelo real)', () => {
  let app: NestExpressApplication;
  let merchantId: string;

  beforeAll(async () => {
    app = await createTestApp();
    const http = request(app.getHttpServer());
    const m = await registerMerchant(app, 'Evals IA');
    merchantId = m.merchantId;
    await setPlan(app, merchantId, 'DISTRIBUTOR');
    await app.get(AiGatewayService).grant(merchantId, 500, 'PURCHASE', 'evals');
    await buildCatalog(http, m, app);
  }, 120_000);
  afterAll(() => app?.close());

  it('pedidos en texto colombiano → ítems del catálogo', async () => {
    const ai = app.get(AiService);
    let ok = 0;
    for (const c of ORDER_CASES) {
      const r = await runAsMerchant(merchantId, () => ai.orderFromText(c.text));
      const names = await runAsMerchant(merchantId, () =>
        app.get(PrismaService).db.product.findMany({ where: { id: { in: r.items.map((i) => i.productId) } }, select: { id: true, name: true } }),
      );
      const got = r.items.map((i) => ({ product: names.find((n) => n.id === i.productId)?.name ?? '?', qty: i.quantity }));
      const pass = c.expect.every((e) => got.some((g) => g.product.startsWith(e.product) && g.qty === e.qty));
      if (pass) ok++;
      else console.log(`✗ "${c.text}" → ${JSON.stringify(got)}`);
    }
    console.log(`Pedidos desde texto: ${ok}/${ORDER_CASES.length}`);
    expect(ok / ORDER_CASES.length).toBeGreaterThanOrEqual(0.8);
  }, 300_000);

  it('comprobantes Nequi / Bancolombia / Daviplata → monto, fecha y referencia', async () => {
    const ai = app.get(AiService);
    const prisma = app.get(PrismaService);
    let ok = 0;
    for (const r of RECEIPTS) {
      const png = await sharp(receiptSvg(r)).png().toBuffer();
      const key = `m/${merchantId}/proofs/eval-${r.ref}.png`;
      await app.get(StorageService).put(key, png, 'image/png');
      const customer = await prisma.system.customer.create({ data: { merchantId, name: 'Eval', phone: `57300${Math.floor(Math.random() * 1e7)}` } });
      const loc = await prisma.system.location.findFirstOrThrow({ where: { merchantId } });
      const order = await prisma.system.order.create({ data: { merchantId, number: Math.floor(Math.random() * 1e6), publicToken: `eval${r.ref}${Date.now()}`, channel: 'CATALOG', customerId: customer.id, locationId: loc.id, total: r.amount, createdAt: new Date(r.date) } });
      const pay = await prisma.system.payment.create({ data: { merchantId, orderId: order.id, method: 'NEQUI', amount: r.amount, proofKey: key } });
      const res = await runAsMerchant(merchantId, () => ai.readReceipt(pay.id));
      const pass = res.extracted.amount === r.amount && (res.extracted.reference ?? '').includes(r.ref);
      if (pass) ok++;
      else console.log(`✗ ${r.bank}: ${JSON.stringify(res.extracted)}`);
    }
    console.log(`Comprobantes: ${ok}/${RECEIPTS.length}`);
    expect(ok).toBe(RECEIPTS.length);
  }, 300_000);
});
