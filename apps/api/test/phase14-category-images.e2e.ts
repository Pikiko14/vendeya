import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { MailService } from '../src/mail/mail.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { RedisService } from '../src/common/redis.service';
import { auth, createTestApp, registerMerchant, setPlan, TestMerchant, uniq } from './helpers';

/** Imagen opcional por categoría: pipeline seguro, permisos de rol y aislamiento multi-tenant. */
describe('Categorías con imagen', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  let a: TestMerchant;
  let b: TestMerchant;
  let catA: string;
  let png: Buffer;

  beforeAll(async () => {
    app = await createTestApp();
    http = request(app.getHttpServer());
    a = await registerMerchant(app, 'Categorías A');
    b = await registerMerchant(app, 'Categorías B');
    catA = (await http.post('/api/categories').set(auth(a.token)).send({ name: 'Bebidas' }).expect(201)).body.id;
    const sharp = (await import('sharp')).default;
    png = await sharp({ create: { width: 1200, height: 900, channels: 3, background: { r: 30, g: 120, b: 200 } } })
      .withMetadata({ exif: { IFD0: { Copyright: 'secreto' } } })
      .jpeg()
      .toBuffer();
  });
  afterAll(() => app.close());

  it('sube, firma y reemplaza la imagen; la pública no expone claves', async () => {
    const r1 = await http.post(`/api/categories/${catA}/image`).set(auth(a.token)).attach('file', png, 'bebidas.jpg').expect(201);
    expect(r1.body.imageUrl).toBeTruthy();
    expect(r1.body.imageThumbUrl).toBeTruthy();
    expect(r1.body.imageBlur).toMatch(/^data:image\/webp;base64,/);
    const prisma = app.get(PrismaService);
    const row1 = await prisma.system.category.findUniqueOrThrow({ where: { id: catA } });
    expect(row1.imageKey).toMatch(new RegExp(`^m/${a.merchantId}/categories/[0-9a-f-]+\\.webp$`));
    expect(row1.imageThumbKey).toMatch(/-sq\.webp$/);

    // Reemplazar genera claves nuevas.
    await http.post(`/api/categories/${catA}/image`).set(auth(a.token)).attach('file', png, 'otra.jpg').expect(201);
    const row2 = await prisma.system.category.findUniqueOrThrow({ where: { id: catA } });
    expect(row2.imageKey).not.toBe(row1.imageKey);

    const tree = (await http.get('/api/categories').set(auth(a.token)).expect(200)).body;
    expect(tree.find((c: { id: string }) => c.id === catA).imageUrl).toBeTruthy();
    expect(JSON.stringify(tree)).not.toMatch(/imageKey|imageThumbKey/);
  });

  it('valida el archivo: tipo por magic bytes, tamaño y archivo vacío', async () => {
    await http.post(`/api/categories/${catA}/image`).set(auth(a.token)).attach('file', Buffer.from('<svg onload=alert(1)>'), 'x.png').expect(400);
    await http.post(`/api/categories/${catA}/image`).set(auth(a.token)).attach('file', Buffer.from('%PDF-1.4 fake'), 'x.jpg').expect(400);
    await http.post(`/api/categories/${catA}/image`).set(auth(a.token)).expect(400);
    await http.post(`/api/categories/${catA}/image`).set(auth(a.token)).attach('file', Buffer.alloc(6 * 1024 * 1024, 1), 'grande.jpg').expect((r) => {
      if (![400, 413].includes(r.status)) throw new Error(`esperaba 400/413, llegó ${r.status}`);
    });
  });

  it('aislamiento: otro comercio no puede subir ni quitar la imagen de esta categoría', async () => {
    await http.post(`/api/categories/${catA}/image`).set(auth(b.token)).attach('file', png, 'x.jpg').expect(404);
    await http.delete(`/api/categories/${catA}/image`).set(auth(b.token)).expect(404);
  });

  it('permisos de rol: un vendedor no puede cambiar imágenes', async () => {
    const prisma = app.get(PrismaService);
    await prisma.system.user.updateMany({ where: { email: a.email }, data: { emailVerifiedAt: new Date() } });
    await app.get(RedisService).delPrefix('principal:');
    await setPlan(app, a.merchantId, 'PRO');
    const loc = (await http.get('/api/locations').set(auth(a.token))).body[0].id;
    const email = `vend-${uniq()}@test.co`;
    await http.post('/api/users/invitations').set(auth(a.token)).send({ email, role: 'SELLER', locationIds: [loc] }).expect(201);
    const mail = app.get(MailService).outbox.find((m) => m.to === email)!;
    const token = /token=([\w-]+)/.exec(mail.text)![1];
    const seller = (await http.post('/api/invitations/accept').send({ token, name: 'Vendedor', password: 'VendedorSeguro1' }).expect(201)).body.accessToken;
    await http.post(`/api/categories/${catA}/image`).set(auth(seller)).attach('file', png, 'x.jpg').expect(403);
    await http.delete(`/api/categories/${catA}/image`).set(auth(seller)).expect(403);
  });

  it('quitar la imagen deja la categoría sin imagen en el catálogo público', async () => {
    const slug = (await http.get('/api/merchant').set(auth(a.token))).body.slug;
    await http.post('/api/products').set(auth(a.token)).send({ name: 'Agua', categoryId: catA, basePrice: 2000 }).expect(201);
    let pub = (await http.get(`/api/public/stores/${slug}`).expect(200)).body;
    let cat = pub.categories.find((c: { id: string }) => c.id === catA);
    expect(cat.imageUrl).toBeTruthy();
    expect(JSON.stringify(pub.categories)).not.toMatch(/imageKey/);
    await http.delete(`/api/categories/${catA}/image`).set(auth(a.token)).expect(204);
    pub = (await http.get(`/api/public/stores/${slug}`).expect(200)).body;
    cat = pub.categories.find((c: { id: string }) => c.id === catA);
    expect(cat.imageUrl).toBeNull();
    expect(cat.imageBlur).toBeNull();
  });
});
