import type { NestExpressApplication } from '@nestjs/platform-express';
import ExcelJS from 'exceljs';
import sharp from 'sharp';
import request from 'supertest';
import { auth, createTestApp, registerMerchant, setPlan, TestMerchant } from './helpers';

describe('Fase 2 — productos, variantes, unidades, listas, imágenes, Excel', () => {
  let app: NestExpressApplication;
  let a: TestMerchant;
  let b: TestMerchant;
  let http: ReturnType<typeof request>;

  beforeAll(async () => {
    app = await createTestApp();
    http = request(app.getHttpServer());
    a = await registerMerchant(app, 'Moda');
    b = await registerMerchant(app, 'Otra');
    await setPlan(app, a.merchantId, 'PRO');
  });
  afterAll(() => app.close());

  let productId: string;

  it('crea categoría y producto con matriz talla × color (SKUs automáticos)', async () => {
    const cat = await http.post('/api/categories').set(auth(a.token)).send({ name: 'Camisetas' }).expect(201);
    const res = await http
      .post('/api/products')
      .set(auth(a.token))
      .send({
        name: 'Camiseta Básica',
        categoryId: cat.body.id,
        taxRate: 19,
        basePrice: 45000,
        baseCost: 18000,
        attributes: [
          { name: 'Talla', values: ['S', 'M', 'L'] },
          { name: 'Color', values: ['Negro', 'Blanco'] },
        ],
        saleUnits: [{ name: 'Paca x12', factor: 12, price: 480000 }],
      })
      .expect(201);
    productId = res.body.id;
    expect(res.body.variants).toHaveLength(6);
    const skus = res.body.variants.map((v: { sku: string }) => v.sku);
    expect(new Set(skus).size).toBe(6);
    expect(res.body.variants.find((v: { title: string }) => v.title === 'M / Negro')).toBeTruthy();
    expect(res.body.saleUnits.map((u: { factor: number }) => u.factor).sort((x: number, y: number) => x - y)).toEqual([1, 12]);
  });

  it('unidades de venta de todos los productos en una sola petición, solo del propio comercio', async () => {
    const mine = (await http.get('/api/products/sale-units').set(auth(a.token)).expect(200)).body as Array<{ productId: string; factor: number }>;
    expect(mine.filter((u) => u.productId === productId).map((u) => u.factor).sort((x, y) => x - y)).toEqual([1, 12]);
    const other = (await http.get('/api/products/sale-units').set(auth(b.token)).expect(200)).body as Array<{ productId: string }>;
    expect(other.some((u) => u.productId === productId)).toBe(false);
  });

  it('editar precio de una variante queda auditado; quitar un valor elimina lógicamente', async () => {
    const p = (await http.get(`/api/products/${productId}`).set(auth(a.token))).body;
    const target = p.variants.find((v: { title: string }) => v.title === 'S / Negro');
    await http
      .patch(`/api/products/${productId}`)
      .set(auth(a.token))
      .send({ attributes: [{ name: 'Talla', values: ['M', 'L'] }, { name: 'Color', values: ['Negro', 'Blanco'] }], variants: [{ id: p.variants.find((v: { title: string }) => v.title === 'M / Negro').id, attributes: { Talla: 'M', Color: 'Negro' }, price: 49900 }] })
      .expect(200);
    const after = (await http.get(`/api/products/${productId}`).set(auth(a.token))).body;
    expect(after.variants).toHaveLength(4);
    expect(after.variants.find((v: { id: string }) => v.id === target.id)).toBeUndefined();
    expect(after.variants.find((v: { title: string }) => v.title === 'M / Negro').price).toBe(49900);
    const audit = await http.get('/api/audit?q=price').set(auth(a.token)).expect(200);
    expect(audit.body.items.some((i: { action: string }) => i.action === 'product.price_change')).toBe(true);
  });

  it('listas de precios (mayorista) por variante', async () => {
    const pl = await http.post('/api/price-lists').set(auth(a.token)).send({ name: 'Mayorista', code: 'WHOLESALE' }).expect(201);
    const p = (await http.get(`/api/products/${productId}`).set(auth(a.token))).body;
    await http
      .put(`/api/price-lists/${pl.body.id}/prices`)
      .set(auth(a.token))
      .send({ items: [{ variantId: p.variants[0].id, price: 38000 }] })
      .expect(200);
    // B no puede poner precios en la lista de A ni con variantes de A.
    await http.put(`/api/price-lists/${pl.body.id}/prices`).set(auth(b.token)).send({ items: [{ variantId: p.variants[0].id, price: 1 }] }).expect(404);
  });

  it('imágenes: acepta JPG real (re-procesa a WebP), rechaza archivos disfrazados', async () => {
    const jpg = await sharp({ create: { width: 800, height: 600, channels: 3, background: '#ff0000' } }).jpeg().toBuffer();
    const ok = await http.post(`/api/products/${productId}/images`).set(auth(a.token)).attach('file', jpg, 'foto.jpg').expect(201);
    expect(ok.body.width).toBe(800);
    expect(ok.body.blurDataUrl).toMatch(/^data:image\/webp;base64,/);
    const fake = Buffer.from('<?php system($_GET["c"]); ?>' + 'x'.repeat(100));
    await http.post(`/api/products/${productId}/images`).set(auth(a.token)).attach('file', fake, 'foto.jpg').expect(400);
    await http.post(`/api/products/${productId}/images`).set(auth(b.token)).attach('file', jpg, 'foto.jpg').expect(404);
  });

  it('importación Excel con reporte de errores por fila y luego importación válida', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Productos');
    ws.addRow(['Nombre', 'Categoría', 'SKU', 'Atributos', 'Precio', 'IVA']);
    ws.addRow(['Jean Clásico', 'Camisetas', 'JEAN-30', 'Talla:30', 120000, 19]);
    ws.addRow(['Jean Clásico', 'Camisetas', 'JEAN-32', 'Talla:32', 120000, 19]);
    ws.addRow(['X', 'No existe', 'BAD', '', 'abc', 7]);
    const file = Buffer.from(await wb.xlsx.writeBuffer());
    const dry = await http.post('/api/products/import?dryRun=true').set(auth(a.token)).attach('file', file, 'p.xlsx').expect(201);
    expect(dry.body.valid).toBe(false);
    expect(dry.body.errors[0].row).toBe(4);
    expect(dry.body.errors[0].errors.length).toBeGreaterThanOrEqual(3);

    ws.spliceRows(4, 1);
    const good = Buffer.from(await wb.xlsx.writeBuffer());
    const res = await http.post('/api/products/import?dryRun=false').set(auth(a.token)).attach('file', good, 'p.xlsx').expect(201);
    expect(res.body.created).toBe(1);
    const list = await http.get('/api/products?q=jean').set(auth(a.token)).expect(200);
    expect(list.body.items[0].variants).toHaveLength(2);
  });

  it('exportación neutraliza fórmulas (Excel injection)', async () => {
    await http.post('/api/products').set(auth(a.token)).send({ name: '=HYPERLINK("http://x")', basePrice: 1000 }).expect(201);
    const res = await http.get('/api/products/export').set(auth(a.token)).buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    }).expect(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body);
    const names = wb.worksheets[0].getColumn(1).values as string[];
    expect(names.some((n) => typeof n === 'string' && n.startsWith("'=HYPERLINK"))).toBe(true);
  });

  it('aislamiento: B no ve productos de A', async () => {
    const list = await http.get('/api/products').set(auth(b.token)).expect(200);
    expect(list.body.total).toBe(0);
    await http.get(`/api/products/${productId}`).set(auth(b.token)).expect(404);
    await http.patch(`/api/products/${productId}`).set(auth(b.token)).send({ name: 'hack' }).expect(404);
    await http.delete(`/api/products/${productId}`).set(auth(b.token)).expect(404);
  });

  it('límite de SKUs del plan Gratis (50)', async () => {
    const res = await http
      .post('/api/products')
      .set(auth(b.token))
      .send({ name: 'Mucho', basePrice: 1000, attributes: [{ name: 'Talla', values: Array.from({ length: 26 }, (_, i) => `T${i}`) }, { name: 'Color', values: ['A', 'B'] }] })
      .expect(403);
    expect(res.body.code).toBe('PLAN_LIMIT_REACHED');
  });
});
