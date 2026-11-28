import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/main';
import { PrismaService } from '../src/prisma/prisma.service';

export async function createTestApp(): Promise<NestExpressApplication> {
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = mod.createNestApplication<NestExpressApplication>({ rawBody: true, logger: false });
  configureApp(app);
  await app.init();
  return app;
}

let seq = 0;
export const uniq = () => `${Date.now().toString(36)}${(seq++).toString(36)}${Math.floor(Math.random() * 1e4)}`;

export type TestMerchant = { token: string; merchantId: string; email: string; password: string; cookie: string };

export async function registerMerchant(app: INestApplication, name = 'Tienda'): Promise<TestMerchant> {
  const id = uniq();
  const email = `owner-${id}@test.co`;
  const password = 'ClaveSegura123';
  const res = await request(app.getHttpServer())
    .post('/api/auth/register')
    .send({ name: 'Dueña Prueba', email, password, businessName: `${name} ${id}`, acceptTerms: true })
    .expect(201);
  const cookie = String(res.headers['set-cookie']?.[0] ?? '').split(';')[0];
  return { token: res.body.accessToken, merchantId: res.body.merchantId, email, password, cookie };
}

/** Cambia el plan de un comercio directamente en la base (pruebas de guards de plan). */
export async function setPlan(app: INestApplication, merchantId: string, code: string) {
  const prisma = app.get(PrismaService);
  const plan = await prisma.system.plan.findUniqueOrThrow({ where: { code } });
  await prisma.system.subscription.update({
    where: { merchantId },
    data: { planId: plan.id, status: 'ACTIVE', currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) },
  });
  const { RedisService } = await import('../src/common/redis.service');
  await app.get(RedisService).del(`plan:${merchantId}`);
}

export const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
