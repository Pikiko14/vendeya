import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { auth, createTestApp, registerMerchant, setPlan, TestMerchant } from './helpers';

describe('Fase 4 — disponibilidad, búsqueda, tema y catálogo público', () => {
  let app: NestExpressApplication;
  let a: TestMerchant;
  let http: ReturnType<typeof request>;
  let slug: string;
  let loc: string;
  let beerVariant: string;

  beforeAll(async () => {
    app = await createTestApp();
    http = request(app.getHttpServer());
    a = await registerMerchant(app, 'Tienda Barrio');
    await setPlan(app, a.merchantId, 'PRO');
    slug = (await http.get('/api/merchant').set(auth(a.token))).body.slug;
    loc = (await http.get('/api/locations').set(auth(a.token))).body[0].id;
    // Abierta todos los días todo el día para pruebas deterministas.
    await http.put(`/api/locations/${loc}/schedules`).set(auth(a.token)).send({ items: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opensAt: 0, closesAt: 1440 })) }).expect(200);
    await http.patch(`/api/locations/${loc}`).set(auth(a.token)).send({ openOnHolidays: true }).expect(200);
    const cat = await http.post('/api/categories').set(auth(a.token)).send({ name: 'Bebidas' });
    const beer = await http.post('/api/products').set(auth(a.token)).send({ name: 'Cerveza Águila Lata', categoryId: cat.body.id, basePrice: 3300, baseCost: 2600, tags: ['lager'] }).expect(201);
    beerVariant = beer.body.variants[0].id;
    await http.post('/api/inventory/entries').set(auth(a.token)).send({ locationId: loc, items: [{ variantId: beerVariant, quantity: 2, unitCost: 2600 }] }).expect(201);
    await http.post('/api/products').set(auth(a.token)).send({ name: 'Producto Oculto', basePrice: 1000, status: 'HIDDEN' }).expect(201);
    const prisma = app.get(PrismaService);
    await prisma.system.synonym.create({ data: { merchantId: a.merchantId, term: 'cerveza', synonyms: ['pola', 'birra'] } });
  });
  afterAll(() => app.close());

  it('tema: solo tokens validados; rechaza CSS/JS arbitrario', async () => {
    await http.put('/api/store/theme').set(auth(a.token)).send({ primary: '#ff0000', customCss: 'body{display:none}' }).expect(400);
    await http.put('/api/store/theme').set(auth(a.token)).send({ primary: 'red;}</style><script>' }).expect(400);
    await http.put('/api/store/theme').set(auth(a.token)).send({ fontHeading: 'Comic Sans' }).expect(400);
    const ok = await http.put('/api/store/theme').set(auth(a.token)).send({ template: 'wholesale', primary: '#fde047', fontHeading: 'Sora' }).expect(200);
    // Contraste AA garantizado aunque el comercio elija amarillo claro.
    expect(ok.body.palette.primaryText).not.toBe('#fde047');
  });

  it('página: secciones reordenables validadas, sin imágenes de otro comercio', async () => {
    await http.put('/api/store/page').set(auth(a.token)).send({ sections: [{ id: 'hero', type: 'hero', title: 'Hola', mediaKey: 'm/otro-comercio/x.webp' }] }).expect(400);
    await http.put('/api/store/page').set(auth(a.token)).send({ sections: [{ id: 'hero', type: 'hero', title: '<b>Hola</b>' }, { id: 'p', type: 'products' }] }).expect(200);
  });

  it('plantillas: cualquiera de las 50+ se guarda tal cual; variantes, íconos e imágenes de galería validados', async () => {
    const { STORE_TEMPLATES, applyTemplate, themeTokensSchema } = await import('@vendeya/shared');
    expect(STORE_TEMPLATES.length).toBeGreaterThan(50);
    for (const t of [STORE_TEMPLATES[0]!, STORE_TEMPLATES[10]!, STORE_TEMPLATES[STORE_TEMPLATES.length - 1]!]) {
      const d = applyTemplate(t, { tokens: themeTokensSchema.parse({}), sections: [] });
      await http.put('/api/store/theme').set(auth(a.token)).send(d.tokens).expect(200);
      const r = await http.put('/api/store/page').set(auth(a.token)).send({ sections: d.sections }).expect(200);
      expect(r.body.sections.map((s: { type: string }) => s.type)).toEqual(d.sections.map((s) => (s as { type: string }).type));
    }
    const bad = (sections: unknown[]) => http.put('/api/store/page').set(auth(a.token)).send({ sections }).expect(400);
    await bad([{ id: 'hero', type: 'hero', variant: 'mosaic' }]);
    await bad([{ id: 'b', type: 'benefits', items: [{ title: 'x', icon: 'javascript:alert(1)' }] }]);
    await bad([{ id: 'g', type: 'gallery', items: [{ title: 'x', mediaKey: "m/00000000-0000-0000-0000-000000000000/store/x.webp" }] }]);
    await bad([{ id: 'g', type: 'gallery', items: [{ title: 'x', mediaKey: 'https://evil.example/x.png' }] }]);
    await bad([{ id: 'h', type: 'hero', background: 'url(x)' }]);
    const own = `m/${a.merchantId}/store/foto.webp`;
    const ok = await http
      .put('/api/store/page')
      .set(auth(a.token))
      .send({ sections: [{ id: 'g', type: 'gallery', variant: 'mosaic', background: 'dark', items: [{ title: 'Foto', mediaKey: own }] }, { id: 'p', type: 'products' }] })
      .expect(200);
    // La clave interna se firma como URL temporal para mostrarla.
    expect(ok.body.sections[0].items[0].mediaUrl).toBeTruthy();
    // El catálogo público muestra la URL firmada, nunca la clave interna del almacenamiento.
    const pubSlug = (await http.get('/api/merchant').set(auth(a.token))).body.slug;
    const pub = await http.get(`/api/public/stores/${pubSlug}`).expect(200);
    expect(pub.body.sections[0].items[0].mediaUrl).toBeTruthy();
    expect(JSON.stringify(pub.body)).not.toContain('mediaKey');
    await http.put('/api/store/theme').set(auth(a.token)).send({ template: 'wholesale', primary: '#fde047', fontHeading: 'Sora' }).expect(200);
  });

  it('catálogo público: datos públicos, sin costos ni stock exacto, sin productos ocultos', async () => {
    const info = await http.get(`/api/public/stores/${slug}`).expect(200);
    expect(info.body.theme.tokens.template).toBe('wholesale');
    expect(info.body.features.watermark).toBe(false);
    const list = await http.get(`/api/public/stores/${slug}/products`).expect(200);
    expect(list.body.items.map((i: { name: string }) => i.name)).toEqual(['Cerveza Águila Lata']);
    const raw = JSON.stringify(list.body);
    expect(raw).not.toMatch(/cost|onHand|reserved|avgCost/i);
    expect(list.body.items[0].availability).toBe('LAST_UNITS');
    const detail = await http.get(`/api/public/stores/${slug}/products/${list.body.items[0].slug}`).expect(200);
    expect(JSON.stringify(detail.body)).not.toMatch(/cost|onHand|reserved/i);
    await http.get(`/api/public/stores/no-existe-xyz`).expect(404);
    await http.get(`/api/public/stores/../../etc`).expect(404);
  });

  it('sitemap del dominio principal: tiendas con productos públicos, solo slug y fecha', async () => {
    const r = await http.get('/api/public/stores-sitemap').expect(200);
    const mine = r.body.find((s: { slug: string }) => s.slug === slug);
    expect(mine).toBeTruthy();
    expect(Object.keys(mine).sort()).toEqual(['slug', 'updatedAt']);
    expect(Number.isNaN(Date.parse(mine.updatedAt))).toBe(false);
  });

  it('búsqueda con sinónimos y errores de escritura: "una pola" y "cerbesa"', async () => {
    const r1 = await http.get(`/api/public/stores/${slug}/products?q=una%20pola`).expect(200);
    expect(r1.body.items[0]?.name).toBe('Cerveza Águila Lata');
    const r2 = await http.get(`/api/public/stores/${slug}/products?q=cerbeza%20aguila`).expect(200);
    expect(r2.body.items[0]?.name).toBe('Cerveza Águila Lata');
  });

  it('motor de disponibilidad: canal, cantidad, sede cerrada → pedido programado', async () => {
    let r = await http.get(`/api/availability/check?variantId=${beerVariant}&channel=CATALOG&quantity=1`).set(auth(a.token)).expect(200);
    expect(r.body).toMatchObject({ sellable: true, status: 'LAST_UNITS', locationId: loc });
    r = await http.get(`/api/availability/check?variantId=${beerVariant}&channel=CATALOG&quantity=5`).set(auth(a.token)).expect(200);
    expect(r.body.sellable).toBe(false);
    await http.patch(`/api/products/${(await http.get(`/api/products?q=Cerveza`).set(auth(a.token))).body.items[0].id}`).set(auth(a.token)).send({ channels: ['CATALOG'] }).expect(200);
    r = await http.get(`/api/availability/check?variantId=${beerVariant}&channel=BOT`).set(auth(a.token)).expect(200);
    expect(r.body).toMatchObject({ sellable: false, reason: 'No disponible en este canal' });
    await http.put(`/api/locations/${loc}/schedules`).set(auth(a.token)).send({ items: [] }).expect(200);
    r = await http.get(`/api/availability/check?variantId=${beerVariant}&channel=CATALOG`).set(auth(a.token)).expect(200);
    expect(r.body).toMatchObject({ sellable: true, scheduled: true });
  });

  it('cobertura: fuera de zona solo recoger en tienda', async () => {
    await http.post('/api/zones').set(auth(a.token)).send({ name: 'Centro', type: 'NEIGHBORHOODS', neighborhoods: ['La Candelaria'], cost: 4000 }).expect(201);
    const r = await http.get(`/api/availability/check?variantId=${beerVariant}&channel=CATALOG&neighborhood=Suba`).set(auth(a.token)).expect(200);
    expect(r.body.pickupOnly).toBe(true);
    const r2 = await http.get(`/api/availability/check?variantId=${beerVariant}&channel=CATALOG&neighborhood=la%20candelaria`).set(auth(a.token)).expect(200);
    expect(r2.body.pickupOnly).toBe(false);
  });

  it('dominio propio: ask de Caddy solo para dominios verificados', async () => {
    await http.put('/api/store/domain').set(auth(a.token)).send({ domain: 'mitienda-prueba.com' }).expect(200);
    await http.get('/api/public/domains/ask?domain=mitienda-prueba.com').expect(404);
    await http.get(`/api/public/domains/ask?domain=${slug}.vendeya.co`).expect(200);
    const prisma = app.get(PrismaService);
    await prisma.system.merchant.update({ where: { id: a.merchantId }, data: { customDomainVerified: true } });
    await http.get('/api/public/domains/ask?domain=mitienda-prueba.com').expect(200);
    const free = await registerMerchant(app, 'Gratis');
    await http.put('/api/store/domain').set(auth(free.token)).send({ domain: 'otra.com' }).expect(403);
  });
});
