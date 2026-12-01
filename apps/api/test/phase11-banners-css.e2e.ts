import type { NestExpressApplication } from '@nestjs/platform-express';
import { applyTemplate, findTemplate, themeTokensSchema, type StoreSection } from '@vendeya/shared';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { auth, createTestApp, registerMerchant, setPlan, TestMerchant } from './helpers';

/** Banners de imagen, opciones del hero y CSS personalizado seguro (Pro y Distribuidor). */
describe('Banners de imagen y CSS personalizado', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  let pro: TestMerchant;
  let free: TestMerchant;
  let slug: string;

  const design = (m: TestMerchant, extra: Record<string, unknown> = {}) => {
    const d = applyTemplate(findTemplate('gadgets')!, { tokens: themeTokensSchema.parse({}), sections: [] as StoreSection[] });
    const img = `m/${m.merchantId}/store/banner.webp`;
    const sections = [
      {
        id: 'banner',
        type: 'imageBanner',
        variant: 'carousel',
        slides: [
          { id: 'b1', mediaKey: img, mediaKeyMobile: `m/${m.merchantId}/store/banner-m.webp`, alt: 'Gadgets y tecnologías', fit: 'natural', linkAction: 'products' },
          { id: 'b2', mediaKey: img, alt: 'Promoción de audífonos', fit: 'cover', focalX: 30, focalY: 60, linkAction: 'url', url: 'https://instagram.com/mitienda' },
        ],
        banner: { heightDesktop: 'auto', heightMobile: 'auto', radius: 16, gap: 'sm', autoplay: true, intervalMs: 6000, arrows: true, dots: true },
      },
      { ...d.sections.find((s) => s.type === 'hero')!, mediaKey: img, hero: { hideText: true, headerMode: 'below', height: 'lg' } },
      { id: 'p', type: 'products', style: { paddingTop: 'none', paddingBottom: 'xl', bgMediaKey: img, bgMediaOverlay: 60, bg: '#111827' } },
    ];
    return { tokens: d.tokens, sections, copy: {}, ...extra };
  };

  beforeAll(async () => {
    app = await createTestApp();
    http = request(app.getHttpServer());
    pro = await registerMerchant(app, 'Gadgets Pro');
    free = await registerMerchant(app, 'Gadgets Gratis');
    await setPlan(app, pro.merchantId, 'PRO');
    slug = (await http.get('/api/merchant').set(auth(pro.token))).body.slug;
  });
  afterAll(() => app.close());

  it('banner solo imagen, hero sin textos y fondo con imagen: se publican y se firman las imágenes', async () => {
    await http.post('/api/store/design/publish').set(auth(pro.token)).send(design(pro)).expect(200);
    const pub = await http.get(`/api/public/stores/${slug}`).expect(200);
    const banner = pub.body.sections.find((s: { type: string }) => s.type === 'imageBanner');
    expect(banner.slides).toHaveLength(2);
    expect(banner.slides[0].mediaUrl).toBeTruthy();
    expect(banner.slides[0].mediaUrlMobile).toBeTruthy();
    expect(banner.slides[0].alt).toBe('Gadgets y tecnologías');
    const hero = pub.body.sections.find((s: { type: string }) => s.type === 'hero');
    expect(hero.hero.hideText).toBe(true);
    const prods = pub.body.sections.find((s: { type: string }) => s.type === 'products');
    expect(prods.bgMediaUrl).toBeTruthy();
    // Las claves internas del almacenamiento nunca salen en la respuesta pública.
    expect(JSON.stringify(pub.body)).not.toMatch(/mediaKey|bgMediaKey/);
  });

  it('rechaza imágenes de otro comercio en banners, hero móvil y fondos', async () => {
    const foreign = `m/${free.merchantId}/store/robada.webp`;
    const d = design(pro);
    const bad = async (mutate: (x: ReturnType<typeof design>) => void) => {
      const x = JSON.parse(JSON.stringify(d));
      mutate(x);
      await http.put('/api/store/design/draft').set(auth(pro.token)).send(x).expect(400);
    };
    await bad((x) => ((x.sections[0] as { slides: Array<{ mediaKey: string }> }).slides[0]!.mediaKey = foreign));
    await bad((x) => ((x.sections[0] as { slides: Array<{ mediaKeyMobile?: string }> }).slides[1]!.mediaKeyMobile = foreign));
    await bad((x) => ((x.sections[1] as { hero: Record<string, unknown> }).hero.mediaKeyMobile = foreign));
    await bad((x) => ((x.sections[2] as { style: Record<string, unknown> }).style.bgMediaKey = foreign));
    await bad((x) => ((x.sections[0] as { slides: Array<{ alt: string }> }).slides[0]!.alt = ''));
  });

  it('CSS personalizado: solo Pro y Distribuidor (guard en el backend)', async () => {
    await http.post('/api/store/custom-css/validate').set(auth(free.token)).send({ source: '.x{color:red}' }).expect(403);
    await http
      .post('/api/store/design/publish')
      .set(auth(free.token))
      .send(design(free, { customCss: { source: '.card{border-radius:24px}', enabled: true } }))
      .expect(403);
    await http
      .put('/api/store/design/draft')
      .set(auth(free.token))
      .send(design(free, { customCss: { source: '.card{border-radius:24px}', enabled: true } }))
      .expect(403);
  });

  it('CSS personalizado: inyecciones rechazadas con errores por línea', async () => {
    const check = async (source: string) => (await http.post('/api/store/custom-css/validate').set(auth(pro.token)).send({ source }).expect(200)).body;
    for (const source of [
      '</style><script>alert(1)</script>',
      ':root { --c-primary: 0 0 0 }',
      'body { display: none }',
      '.x { background: url(https://evil.example/a.png) }',
      '.x { width: expression(alert(1)) }',
      '@import url(https://evil.example/x.css);',
      '.x { position: fixed; inset: 0 }',
      '* { display: none }',
    ]) {
      const r = await check(source);
      expect({ source, ok: r.ok }).toEqual({ source, ok: false });
      expect(r.css).toBe('');
      expect(r.errors[0].line).toBeGreaterThanOrEqual(1);
    }
    const res = await http
      .post('/api/store/design/publish')
      .set(auth(pro.token))
      .send(design(pro, { customCss: { source: '.ok { color: red }\n.x { position: fixed }', enabled: true } }))
      .expect(400);
    expect(res.body.errors[0]).toMatchObject({ line: 2 });
  });

  it('CSS válido: se publica normalizado con alcance .vy-store, se audita y se puede desactivar rápido', async () => {
    await http
      .post('/api/store/design/publish')
      .set(auth(pro.token))
      .send(design(pro, { customCss: { source: '.product-card { border-radius: 24px }\nh1 { letter-spacing: -1px }', enabled: true } }))
      .expect(200);
    let pub = await http.get(`/api/public/stores/${slug}`).expect(200);
    expect(pub.body.customCss).toBe('.vy-store .product-card{border-radius:24px}.vy-store h1{letter-spacing:-1px}');
    const prisma = app.get(PrismaService);
    expect(await prisma.system.auditLog.count({ where: { merchantId: pro.merchantId, action: 'store.custom_css' } })).toBeGreaterThan(0);

    await http.put('/api/store/custom-css/enabled').set(auth(pro.token)).send({ enabled: false }).expect(200);
    pub = await http.get(`/api/public/stores/${slug}`).expect(200);
    expect(pub.body.customCss).toBe('');
    expect(await prisma.system.auditLog.count({ where: { merchantId: pro.merchantId, action: 'store.custom_css_disabled' } })).toBe(1);

    // Si el comercio baja de plan, el CSS deja de servirse aunque esté activado.
    await http.put('/api/store/custom-css/enabled').set(auth(pro.token)).send({ enabled: true }).expect(200);
    await setPlan(app, pro.merchantId, 'ENTREPRENEUR');
    pub = await http.get(`/api/public/stores/${slug}`).expect(200);
    expect(pub.body.customCss).toBe('');
    await setPlan(app, pro.merchantId, 'PRO');
  });

  it('diseños existentes sin campos nuevos siguen siendo válidos', async () => {
    const d = applyTemplate(findTemplate('atelier')!, { tokens: themeTokensSchema.parse({}), sections: [] as StoreSection[] });
    await http.post('/api/store/design/publish').set(auth(pro.token)).send({ tokens: d.tokens, sections: d.sections, copy: {} }).expect(200);
  });
});
