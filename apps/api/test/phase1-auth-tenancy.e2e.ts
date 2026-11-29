import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { runAsMerchant } from '../src/common/context';
import { PrismaService } from '../src/prisma/prisma.service';
import { MailService } from '../src/mail/mail.service';
import { auth, createTestApp, registerMerchant, TestMerchant } from './helpers';

describe('Fase 1 — auth, multi-tenant, RLS, roles', () => {
  let app: NestExpressApplication;
  let a: TestMerchant;
  let b: TestMerchant;
  let http: ReturnType<typeof request>;

  beforeAll(async () => {
    app = await createTestApp();
    http = request(app.getHttpServer());
    a = await registerMerchant(app, 'Moda');
    b = await registerMerchant(app, 'Abarrotes');
  });
  afterAll(() => app.close());

  it('denegar por defecto: sin token → 401', async () => {
    await http.get('/api/merchant').expect(401);
    await http.get('/api/locations').set(auth('token.falso.x')).expect(401);
  });

  it('el registro crea comercio, sede principal y plan Gratis', async () => {
    const me = await http.get('/api/auth/me').set(auth(a.token)).expect(200);
    expect(me.body.role).toBe('OWNER');
    expect(me.body.plan.code).toBe('FREE');
    const locs = await http.get('/api/locations').set(auth(a.token)).expect(200);
    expect(locs.body).toHaveLength(1);
  });

  it('contraseña débil y campos extra son rechazados (whitelist)', async () => {
    await http
      .post('/api/auth/register')
      .send({ name: 'X', email: 'x@x.co', password: '123', businessName: 'X', acceptTerms: true })
      .expect(400);
    await http.patch('/api/merchant').set(auth(a.token)).send({ name: 'Nuevo', merchantId: b.merchantId }).expect(400);
  });

  it('aislamiento multi-tenant: A no ve ni modifica datos de B (IDOR)', async () => {
    const zone = await http
      .post('/api/zones')
      .set(auth(b.token))
      .send({ name: 'Chapinero', type: 'NEIGHBORHOODS', neighborhoods: ['Chapinero'], cost: 5000 })
      .expect(201);
    const zonesA = await http.get('/api/zones').set(auth(a.token)).expect(200);
    expect(zonesA.body.find((z: { id: string }) => z.id === zone.body.id)).toBeUndefined();
    await http.patch(`/api/zones/${zone.body.id}`).set(auth(a.token)).send({ cost: 1 }).expect(404);
    await http.delete(`/api/zones/${zone.body.id}`).set(auth(a.token)).expect(404);
    const locB = (await http.get('/api/locations').set(auth(b.token))).body[0];
    await http.get(`/api/locations/${locB.id}`).set(auth(a.token)).expect(404);
    const after = await http.get('/api/zones').set(auth(b.token)).expect(200);
    expect(after.body.find((z: { id: string }) => z.id === zone.body.id).cost).toBe(5000);
  });

  it('RLS de PostgreSQL bloquea aunque se omita el filtro en código', async () => {
    const prisma = app.get(PrismaService);
    // Consulta sin where por merchantId usando el cliente base (rol vendeya_app) con el tenant de A.
    const rows = await runAsMerchant(a.merchantId, () =>
      prisma.tx(async (tx) => tx.$queryRaw<Array<{ merchantId: string }>>`SELECT "merchantId" FROM "Location"`),
    );
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.merchantId === a.merchantId)).toBe(true);
    // Sin variable de tenant, el rol de aplicación no ve nada.
    const none = await prisma.base.$queryRaw<unknown[]>`SELECT id FROM "Location"`;
    expect(none).toHaveLength(0);
    // Y no puede insertar en otro comercio.
    await expect(
      runAsMerchant(a.merchantId, () =>
        prisma.tx((tx) => tx.$executeRaw`INSERT INTO "Tag" (id, "merchantId", name) VALUES (gen_random_uuid(), ${b.merchantId}::uuid, 'x')`),
      ),
    ).rejects.toThrow();
    // El hash de contraseña no es legible por el rol de aplicación.
    await expect(prisma.base.$queryRaw`SELECT "passwordHash" FROM "User" LIMIT 1`).rejects.toThrow();
  });

  it('auditoría inmutable: no se puede modificar ni borrar', async () => {
    const prisma = app.get(PrismaService);
    await expect(prisma.system.$executeRaw`UPDATE "AuditLog" SET action = 'x'`).rejects.toThrow();
    await expect(prisma.system.$executeRaw`DELETE FROM "AuditLog"`).rejects.toThrow();
  });

  it('refresh rotativo con detección de reutilización', async () => {
    const login = await http.post('/api/auth/login').send({ email: a.email, password: a.password }).expect(200);
    const cookie1 = String(login.headers['set-cookie'][0]).split(';')[0];
    await http.post('/api/auth/refresh').set('Cookie', cookie1).expect(403); // sin cabecera CSRF
    const r1 = await http.post('/api/auth/refresh').set('Cookie', cookie1).set('X-Vendeya-Csrf', '1').expect(200);
    const cookie2 = String(r1.headers['set-cookie'][0]).split(';')[0];
    expect(cookie2).not.toBe(cookie1);
    const refresh = (c: string) => http.post('/api/auth/refresh').set('Cookie', c).set('X-Vendeya-Csrf', '1');
    const cookieOf = (r: { headers: Record<string, unknown> }) => String((r.headers['set-cookie'] as string[])[0]).split(';')[0];

    // Carrera de F5: la respuesta con cookie2 se perdió y el navegador reenvía cookie1 enseguida.
    // Como cookie2 nunca se usó, se reemite la cadena (y cookie2 deja de servir sola).
    const race = await refresh(cookie1).expect(200);
    const cookie3 = cookieOf(race);
    expect(cookie3).not.toBe(cookie2);

    // Robo: el cliente legítimo ya usó su token (cookie3 → cookie4) y alguien repite cookie1 → se revoca todo.
    const r4 = await refresh(cookie3).expect(200);
    const cookie4 = cookieOf(r4);
    await refresh(cookie1).expect(401);
    await refresh(cookie4).expect(401);
    await http.get('/api/merchant').set(auth(r4.body.accessToken)).expect(401);
  });

  it('reutilizar un refresh fuera de la ventana de gracia revoca la sesión', async () => {
    const login = await http.post('/api/auth/login').send({ email: a.email, password: a.password }).expect(200);
    const c1 = String(login.headers['set-cookie'][0]).split(';')[0];
    const r1 = await http.post('/api/auth/refresh').set('Cookie', c1).set('X-Vendeya-Csrf', '1').expect(200);
    // Simula que pasaron 60 s desde que se usó c1.
    const { createHash } = await import('node:crypto');
    const hash = createHash('sha256').update(decodeURIComponent(c1.split('=')[1]!)).digest('hex');
    await app.get(PrismaService).system.refreshToken.updateMany({ where: { tokenHash: hash }, data: { usedAt: new Date(Date.now() - 60_000) } });
    await http.post('/api/auth/refresh').set('Cookie', c1).set('X-Vendeya-Csrf', '1').expect(401);
    await http.get('/api/merchant').set(auth(r1.body.accessToken)).expect(401);
  });

  it('bloqueo progresivo tras intentos fallidos', async () => {
    const c = await registerMerchant(app, 'Bloqueo');
    for (let i = 0; i < 5; i++) await http.post('/api/auth/login').send({ email: c.email, password: 'Incorrecta123' }).expect(401);
    const res = await http.post('/api/auth/login').send({ email: c.email, password: c.password }).expect(403);
    expect(res.body.code).toBe('ACCOUNT_LOCKED');
  });

  it('roles: invitación de vendedor con sede asignada y permisos restringidos', async () => {
    const prisma = app.get(PrismaService);
    await prisma.system.user.updateMany({ where: { email: a.email }, data: { emailVerifiedAt: new Date() } });
    await http.post('/api/auth/login').send({ email: a.email, password: a.password }); // limpia caché de principal no necesario
    const { RedisService } = await import('../src/common/redis.service');
    await app.get(RedisService).delPrefix('principal:');
    // Plan Gratis permite 1 usuario: se pasa a Pro.
    const { setPlan } = await import('./helpers');
    await setPlan(app, a.merchantId, 'PRO');
    const loc2 = await http.post('/api/locations').set(auth(a.token)).send({ name: 'Bodega Norte', type: 'WAREHOUSE' }).expect(201);
    const loc1 = (await http.get('/api/locations').set(auth(a.token))).body.find((l: { id: string }) => l.id !== loc2.body.id);
    await http
      .post('/api/users/invitations')
      .set(auth(a.token))
      .send({ email: 'vendedor@test.co', role: 'SELLER', locationIds: [loc1.id] })
      .expect(201);
    const mail = app.get(MailService).outbox.find((m) => m.to === 'vendedor@test.co')!;
    const token = /token=([\w-]+)/.exec(mail.text)![1];
    const acc = await http.post('/api/invitations/accept').send({ token, name: 'Vendedor', password: 'VendedorSeguro1' }).expect(201);
    const seller = acc.body.accessToken;
    const locs = await http.get('/api/locations').set(auth(seller)).expect(200);
    expect(locs.body.map((l: { id: string }) => l.id)).toEqual([loc1.id]);
    await http.get(`/api/locations/${loc2.body.id}`).set(auth(seller)).expect(403);
    await http.patch('/api/merchant').set(auth(seller)).send({ name: 'Hack' }).expect(403);
    await http.get('/api/users').set(auth(seller)).expect(403);
    // Un admin no puede crear propietarios.
    const list = await http.get('/api/users').set(auth(a.token)).expect(200);
    expect(list.body.members).toHaveLength(2);
  });

  it('límite de plan: Gratis permite solo 1 sede', async () => {
    const res = await http.post('/api/locations').set(auth(b.token)).send({ name: 'Segunda' }).expect(403);
    expect(res.body.code).toBe('PLAN_LIMIT_REACHED');
  });

  it('errores genéricos sin stack trace', async () => {
    const res = await http.get('/api/locations/no-es-uuid').set(auth(a.token)).expect(400);
    expect(JSON.stringify(res.body)).not.toMatch(/at .*\.ts/);
  });
});
