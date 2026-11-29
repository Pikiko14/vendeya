import type { NestExpressApplication } from '@nestjs/platform-express';
import { findTemplate, applyTemplate, themeTokensSchema, type StoreSection } from '@vendeya/shared';
import request from 'supertest';
import { RedisService } from '../src/common/redis.service';
import { MailService } from '../src/mail/mail.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { auth, createTestApp, registerMerchant, setPlan, TestMerchant } from './helpers';

/** Editor visual de la tienda: borrador, publicación, validación estricta y permisos. */
describe('Editor visual — borrador y publicación', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  let a: TestMerchant;
  let b: TestMerchant;
  let slugA: string;
  let seller: string;

  const design = () => {
    const d = applyTemplate(findTemplate('gadgets')!, { tokens: themeTokensSchema.parse({}), sections: [] as StoreSection[] });
    return { tokens: d.tokens, sections: d.sections, copy: {} as Record<string, string> };
  };

  beforeAll(async () => {
    app = await createTestApp();
    http = request(app.getHttpServer());
    a = await registerMerchant(app, 'Editor A');
    b = await registerMerchant(app, 'Editor B');
    await setPlan(app, a.merchantId, 'PRO');
    slugA = (await http.get('/api/merchant').set(auth(a.token))).body.slug;
    // Vendedor invitado (rol sin permiso de diseño).
    const prisma = app.get(PrismaService);
    await prisma.system.user.updateMany({ where: { email: a.email }, data: { emailVerifiedAt: new Date() } });
    await app.get(RedisService).delPrefix('principal:');
    const loc = (await http.get('/api/locations').set(auth(a.token))).body[0].id;
    await http.post('/api/users/invitations').set(auth(a.token)).send({ email: 'vend.editor@test.co', role: 'SELLER', locationIds: [loc] }).expect(201);
    const mail = app.get(MailService).outbox.find((m) => m.to === 'vend.editor@test.co')!;
    const token = /token=([\w-]+)/.exec(mail.text)![1];
    seller = (await http.post('/api/invitations/accept').send({ token, name: 'Vendedor', password: 'VendedorSeguro1' }).expect(201)).body.accessToken;
  });
  afterAll(() => app.close());

  it('el borrador se guarda sin cambiar la tienda pública y se publica con auditoría', async () => {
    const d = design();
    const hero = d.sections.find((s) => s.type === 'hero')!;
    Object.assign(hero, {
      eyebrow: 'Nuevo',
      title: 'Todo para tu celular',
      buttons: [
        { id: 'comprar', label: 'Ver catálogo', icon: 'shopping-bag', action: 'products', variant: 'primary' },
        { id: 'ig', label: 'Instagram', action: 'url', url: 'https://instagram.com/mitienda', variant: 'outline' },
      ],
      style: { bg: '#0f172a', gradientTo: '#1e3a8a', gradientAngle: 135, paddingY: 'xl', align: 'center', hideOnMobile: false, card: { radius: 20, shadow: 'strong' } },
      texts: { openNow: 'Abiertos' },
    });
    const benefits = d.sections.find((s) => s.type === 'benefits')!;
    benefits.items = [{ id: 'g', title: 'Garantía extendida', body: '12 meses', icon: 'badge-check' }];
    d.tokens.components = { button: { radius: 40, borderWidth: 2, borderStyle: 'solid', shadow: 'medium' } };
    d.tokens.typography = { heading: { scale: 140, weight: 800, tracking: -20, uppercase: false } };
    d.copy = { cartTitle: 'Tu bolsa', footerAbout: 'Tienda de tecnología en Cali.' };

    const saved = await http.put('/api/store/design/draft').set(auth(a.token)).send(d).expect(200);
    expect(saved.body.draftUpdatedAt).toBeTruthy();

    const pub0 = await http.get(`/api/public/stores/${slugA}`).expect(200);
    expect(JSON.stringify(pub0.body.sections)).not.toContain('Todo para tu celular');

    const got = await http.get('/api/store/design').set(auth(a.token)).expect(200);
    expect(got.body.draft.sections.find((s: { type: string }) => s.type === 'hero').title).toBe('Todo para tu celular');

    const published = await http.post('/api/store/design/publish').set(auth(a.token)).send({}).expect(200);
    expect(published.body.draft).toBeNull();
    expect(published.body.publishedAt).toBeTruthy();

    const pub = await http.get(`/api/public/stores/${slugA}`).expect(200);
    const pHero = pub.body.sections.find((s: { type: string }) => s.type === 'hero');
    expect(pHero.title).toBe('Todo para tu celular');
    expect(pHero.buttons[1].url).toBe('https://instagram.com/mitienda');
    expect(pHero.style.gradientTo).toBe('#1e3a8a');
    expect(pub.body.copy.cartTitle).toBe('Tu bolsa');
    expect(pub.body.theme.tokens.typography.heading.weight).toBe(800);

    const prisma = app.get(PrismaService);
    const log = await prisma.system.auditLog.findFirst({ where: { merchantId: a.merchantId, action: 'store.publish' }, orderBy: { createdAt: 'desc' } });
    expect(log).toBeTruthy();
  });

  it('publicar sin borrador falla; descartar borrador conserva lo publicado', async () => {
    await http.post('/api/store/design/publish').set(auth(a.token)).send({}).expect(400);
    const d = design();
    d.sections.find((s) => s.type === 'hero')!.title = 'Cambio que se descarta';
    await http.put('/api/store/design/draft').set(auth(a.token)).send(d).expect(200);
    const r = await http.delete('/api/store/design/draft').set(auth(a.token)).expect(200);
    expect(r.body.draft).toBeNull();
    expect(r.body.published.sections.find((s: { type: string }) => s.type === 'hero').title).toBe('Todo para tu celular');
  });

  it('rechaza intentos de inyección en el borrador y en la publicación', async () => {
    const bad = async (mutate: (d: ReturnType<typeof design>) => void) => {
      const d = design();
      mutate(d);
      await http.put('/api/store/design/draft').set(auth(a.token)).send(d).expect(400);
      await http.post('/api/store/design/publish').set(auth(a.token)).send(d).expect(400);
    };
    const hero = (d: ReturnType<typeof design>) => d.sections.find((s) => s.type === 'hero') as unknown as Record<string, unknown>;
    await bad((d) => (hero(d).buttons = [{ id: 'x', label: 'Clic', action: 'url', url: 'javascript:alert(document.cookie)' }]));
    await bad((d) => (hero(d).buttons = [{ id: 'x', label: 'Clic', action: 'url', url: 'data:text/html;base64,PHNjcmlwdD4=' }]));
    await bad((d) => (hero(d).style = { bg: '#000000;} body{display:none' }));
    await bad((d) => (hero(d).style = { bg: '#ffffff', text: '#fafafa' }));
    await bad((d) => (hero(d).icon = '<svg/onload=alert(1)>'));
    await bad((d) => (hero(d).texts = { innerHTML: '<img src=x onerror=alert(1)>' }));
    await bad((d) => (hero(d).customCss = 'body{}'));
    await bad((d) => ((d.tokens as Record<string, unknown>).customJs = 'alert(1)'));
    await bad((d) => (d.tokens.components = { button: { radius: 9999 } }));
    await bad((d) => ((d.tokens.typography as Record<string, unknown>).heading = { fontFamily: 'url(x)' }));
    await bad((d) => (d.copy = { 'constructor.prototype': 'x' }));
    await bad((d) => (hero(d).mediaKey = `m/${b.merchantId}/store/robada.webp`));
    await bad((d) => (hero(d).title = 'x'.repeat(500)));
  });

  it('solo propietario o administrador editan; aislamiento entre comercios', async () => {
    await http.get('/api/store/design').set(auth(seller)).expect(403);
    await http.put('/api/store/design/draft').set(auth(seller)).send(design()).expect(403);
    await http.post('/api/store/design/publish').set(auth(seller)).send(design()).expect(403);
    await http.delete('/api/store/design/draft').set(auth(seller)).expect(403);
    await http.get('/api/store/design').expect(401);

    // El borrador de B no aparece en A ni viceversa.
    const d = design();
    d.sections.find((s) => s.type === 'hero')!.title = 'Borrador de B';
    await http.put('/api/store/design/draft').set(auth(b.token)).send(d).expect(200);
    const mine = await http.get('/api/store/design').set(auth(a.token)).expect(200);
    expect(JSON.stringify(mine.body)).not.toContain('Borrador de B');
  });
});
