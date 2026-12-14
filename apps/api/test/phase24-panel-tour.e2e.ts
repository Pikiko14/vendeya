import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { auth, createTestApp, registerMerchant, TestMerchant } from './helpers';

/**
 * Fase 24 — Recorrido guiado del panel: se guarda por usuario si lo terminó o lo saltó (para no ofrecerlo de nuevo en
 * otro equipo), con valores válidos únicamente y sin afectar a otros usuarios.
 */
describe('Fase 24 — Recorrido guiado del panel', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  let a: TestMerchant;
  let b: TestMerchant;

  beforeAll(async () => {
    app = await createTestApp();
    http = request(app.getHttpServer());
    a = await registerMerchant(app, 'Tienda tour A');
    b = await registerMerchant(app, 'Tienda tour B');
  });
  afterAll(() => app.close());

  it('un usuario nuevo aún no ha visto el recorrido', async () => {
    const me = (await http.get('/api/auth/me').set(auth(a.token)).expect(200)).body;
    expect(me.user.tourStatus).toBeNull();
    expect(me.user.tourAt).toBeNull();
  });

  it('guarda que lo saltó y luego que lo terminó, solo para ese usuario', async () => {
    const skipped = (await http.post('/api/auth/me/tour').set(auth(a.token)).send({ status: 'SKIPPED' }).expect(200)).body;
    expect(skipped.tourStatus).toBe('SKIPPED');
    expect(skipped.tourAt).toBeTruthy();
    await http.post('/api/auth/me/tour').set(auth(a.token)).send({ status: 'COMPLETED' }).expect(200);
    expect((await http.get('/api/auth/me').set(auth(a.token)).expect(200)).body.user.tourStatus).toBe('COMPLETED');
    expect((await http.get('/api/auth/me').set(auth(b.token)).expect(200)).body.user.tourStatus).toBeNull();
  });

  it('rechaza valores desconocidos, campos extra y peticiones sin sesión', async () => {
    await http.post('/api/auth/me/tour').set(auth(b.token)).send({ status: 'HACKED' }).expect(400);
    await http.post('/api/auth/me/tour').set(auth(b.token)).send({}).expect(400);
    await http.post('/api/auth/me/tour').set(auth(b.token)).send({ status: 'SKIPPED', tourAt: '2000-01-01' }).expect(400);
    await http.post('/api/auth/me/tour').send({ status: 'SKIPPED' }).expect(401);
    expect((await http.get('/api/auth/me').set(auth(b.token)).expect(200)).body.user.tourStatus).toBeNull();
  });
});
