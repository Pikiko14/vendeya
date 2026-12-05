import 'reflect-metadata';

const mockEnv: Record<string, unknown> = { AI_MODE: 'simulated', APP_ENCRYPTION_KEY: 'llave-maestra-de-pruebas-para-cifrado-aes' };
jest.mock('../config/env', () => ({ env: () => mockEnv }));
const mockSafeFetch = jest.fn();
jest.mock('../common/http', () => ({ safeFetch: (...a: unknown[]) => mockSafeFetch(...a) }));

import { z } from 'zod';
import { runAsMerchant } from '../common/context';
import { CryptoService } from '../common/crypto.service';
import { PLAN_FEATURE_KEY, ROLES_KEY } from '../common/decorators';
import { AiGatewayService } from './ai-gateway.service';
import { AiOwnKeyService, bogotaMonthStart, ownKeyErrorMessage } from './ai-own-key.service';
import { AIProviderPort, AiResponse } from './ai.port';

const M = '11111111-1111-4111-8111-111111111111';
const KEY = 'sk-ant-api03-ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-wxYz';
const asOwner = <T>(fn: () => Promise<T>) => runAsMerchant(M, fn, { role: 'OWNER', userId: '22222222-2222-4222-8222-222222222222' });

function ownKeySetup() {
  let row: Record<string, unknown> | null = null;
  const prisma = {
    db: {
      merchantAiSettings: {
        findFirst: jest.fn(async () => row),
        upsert: jest.fn(async ({ create, update }: { create: Record<string, unknown>; update: Record<string, unknown> }) => (row = { ...(row ?? create), ...update })),
        update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => (row = { ...row, ...data })),
      },
      aiUsageLog: { aggregate: jest.fn(async () => ({ _count: { _all: 2 }, _sum: { inputTokens: 1000, outputTokens: 200, cachedTokens: 0, costUsd: '0.0002' } })) },
    },
  };
  const audit = { log: jest.fn(async () => undefined) };
  const crypto = new CryptoService();
  const svc = new AiOwnKeyService(prisma as never, crypto, audit as never);
  return { svc, prisma, audit, crypto, getRow: () => row };
}

const okResponse = (text = '{"ok":true}'): AiResponse => ({ text, toolCalls: [], stopReason: 'end_turn', content: [], usage: { input: 100, output: 20, cacheRead: 0, cacheWrite: 0 } });

beforeEach(() => {
  mockEnv.AI_MODE = 'simulated';
  mockSafeFetch.mockReset();
});

describe('llave propia de Claude: cifrado y no exposición', () => {
  it('guarda la llave cifrada y el panel solo ve sk-ant-…XXXX', async () => {
    const { svc, getRow, crypto } = ownKeySetup();
    const out = await asOwner(() => svc.save(`  ${KEY}  `));
    const row = getRow()!;
    expect(row.anthropicKeyEnc).not.toContain(KEY);
    expect(String(row.anthropicKeyEnc)).toMatch(/^v1:/);
    expect(crypto.decrypt(row.anthropicKeyEnc as string)).toBe(KEY);
    expect(row.anthropicKeyLast4).toBe('wxYz');
    expect(out).toMatchObject({ configured: true, masked: 'sk-ant-…wxYz', canManage: true });
    expect(JSON.stringify(out)).not.toContain(KEY);
    expect(JSON.stringify(out)).not.toContain(String(row.anthropicKeyEnc));
  });

  it('la auditoría registra el cambio sin la llave', async () => {
    const { svc, audit } = ownKeySetup();
    await asOwner(() => svc.save(KEY));
    await asOwner(() => svc.remove());
    expect(audit.log).toHaveBeenCalledWith('ai.own_key.set', 'MerchantAiSettings', M, null, { key: 'sk-ant-…wxYz' });
    expect(audit.log).toHaveBeenCalledWith('ai.own_key.remove', 'MerchantAiSettings', M, { key: 'sk-ant-…wxYz' }, null);
    expect(JSON.stringify((audit.log as jest.Mock).mock.calls)).not.toContain(KEY);
  });

  it('rechaza con mensaje claro algo que no es una llave de Claude', async () => {
    const { svc, prisma } = ownKeySetup();
    await expect(asOwner(() => svc.save('sk-proj-abc123abc123abc123abc123'))).rejects.toMatchObject({ response: { code: 'AI_KEY_FORMAT' } });
    expect(prisma.db.merchantAiSettings.upsert).not.toHaveBeenCalled();
  });

  it('quitar la llave borra el valor cifrado', async () => {
    const { svc, getRow } = ownKeySetup();
    await asOwner(() => svc.save(KEY));
    const out = await asOwner(() => svc.remove());
    expect(getRow()).toMatchObject({ anthropicKeyEnc: null, anthropicKeyLast4: null });
    expect(out).toMatchObject({ configured: false, masked: null });
  });

  it('muestra tokens y costo USD del mes con la llave propia', async () => {
    const { svc } = ownKeySetup();
    const s = await asOwner(() => svc.status());
    expect(s.month).toEqual({ calls: 2, inputTokens: 1000, outputTokens: 200, cachedTokens: 0, costUsd: 0.0002 });
    expect(bogotaMonthStart(new Date('2026-12-01T03:00:00Z')).toISOString()).toBe('2026-11-01T05:00:00.000Z');
  });
});

describe('llave propia de Claude: validación con Anthropic (modo live)', () => {
  beforeEach(() => (mockEnv.AI_MODE = 'live'));
  const reply = (status: number, body = '') => mockSafeFetch.mockResolvedValueOnce({ ok: status < 300, status, text: async () => body });

  it('hace una llamada de solo lectura a /v1/models con la llave', async () => {
    const { svc } = ownKeySetup();
    reply(200, '{"data":[]}');
    await asOwner(() => svc.save(KEY));
    const [url, init] = mockSafeFetch.mock.calls[0];
    expect(url).toMatch(/^https:\/\/api\.anthropic\.com\/v1\/models/);
    expect(init).toMatchObject({ method: 'GET', headers: { 'x-api-key': KEY } });
  });

  it.each([
    [401, '', 'AI_KEY_INVALID'],
    [400, '{"error":{"message":"Your credit balance is too low to access the Anthropic API."}}', 'AI_KEY_NO_BALANCE'],
    [403, '', 'AI_KEY_FORBIDDEN'],
    [429, '', 'AI_KEY_RATE_LIMITED'],
    [529, '', 'AI_KEY_UNREACHABLE'],
  ])('respuesta %i → %s y no guarda', async (status, body, code) => {
    const { svc, prisma } = ownKeySetup();
    reply(status, body);
    await expect(asOwner(() => svc.save(KEY))).rejects.toMatchObject({ response: { code } });
    expect(prisma.db.merchantAiSettings.upsert).not.toHaveBeenCalled();
  });

  it('sin conexión con Anthropic: mensaje para intentar luego', async () => {
    const { svc } = ownKeySetup();
    mockSafeFetch.mockRejectedValueOnce(new Error('timeout'));
    await expect(asOwner(() => svc.save(KEY))).rejects.toMatchObject({ response: { code: 'AI_KEY_UNREACHABLE' } });
  });
});

describe('selección de proveedor', () => {
  it('con llave propia (live) usa un AnthropicProvider propio y lo reutiliza (caché por comercio)', async () => {
    mockEnv.AI_MODE = 'live';
    const { svc, prisma, crypto } = ownKeySetup();
    (prisma.db.merchantAiSettings.findFirst as jest.Mock).mockResolvedValue({ anthropicKeyEnc: crypto.encrypt(KEY) });
    const p1 = await asOwner(() => svc.providerFor());
    const p2 = await asOwner(() => svc.providerFor());
    expect(p1?.name).toBe('anthropic-own-key');
    expect(p2).toBe(p1);
    expect(prisma.db.merchantAiSettings.findFirst).toHaveBeenCalledTimes(1);
    svc.invalidate(M);
    await asOwner(() => svc.providerFor());
    expect(prisma.db.merchantAiSettings.findFirst).toHaveBeenCalledTimes(2);
  });

  it('sin llave propia devuelve null (créditos de VendeYa)', async () => {
    const { svc } = ownKeySetup();
    expect(await asOwner(() => svc.providerFor())).toBeNull();
  });
});

describe('pasarela con llave propia', () => {
  function gatewaySetup(own: AIProviderPort | null, balance = 0) {
    const platform: AIProviderPort = { name: 'platform', complete: jest.fn(async () => okResponse()) };
    const logs: Record<string, unknown>[] = [];
    const tx = jest.fn();
    const prisma = {
      db: {
        creditLedger: { findFirst: jest.fn(async () => ({ balanceAfter: balance })) },
        aiCache: { findFirst: jest.fn(async () => null), upsert: jest.fn(async () => undefined) },
        aiUsageLog: { create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => logs.push(data)) },
      },
      tx,
    };
    const plans = { planFor: jest.fn(async () => ({ features: ['ai'] })), platformSetting: jest.fn(async (k: string) => (k === 'aiModels' ? {} : { marketing: 2, image: 5 })) };
    const redis = { hit: jest.fn(async () => 1) };
    const ownKeys = { providerFor: jest.fn(async () => own) };
    const gw = Object.create(AiGatewayService.prototype) as AiGatewayService;
    Object.assign(gw, { prisma, plans, redis, audit: { log: jest.fn() }, ownKeys, provider: platform, logger: { warn: jest.fn() } });
    return { gw, platform, logs, tx, redis, ownKeys };
  }

  it('no descuenta créditos (aun con saldo 0), aplica el límite por minuto y registra ownKey', async () => {
    const own: AIProviderPort = { name: 'anthropic-own-key', complete: jest.fn(async () => okResponse()) };
    const { gw, platform, logs, tx, redis } = gatewaySetup(own, 0);
    const r = await asOwner(() => gw.run('marketing', { cacheKey: 'promo', schema: z.object({ ok: z.boolean() }), build: (model) => ({ model, system: [], messages: [], maxTokens: 10 }) }));
    expect(r.data).toEqual({ ok: true });
    expect(own.complete).toHaveBeenCalledTimes(1);
    expect(platform.complete).not.toHaveBeenCalled();
    expect(tx).not.toHaveBeenCalled(); // sin movimiento en el libro de créditos
    expect(redis.hit).toHaveBeenCalled();
    expect(logs[0]).toMatchObject({ ownKey: true, credits: 0, success: true });
  });

  it('sin llave propia cobra créditos con la llave de la plataforma', async () => {
    const { gw, platform } = gatewaySetup(null, 100);
    const a = await asOwner(() => gw.assertAllowed('marketing'));
    expect(a).toMatchObject({ cost: 2, ownKey: false, provider: platform });
  });

  it('las fotos con IA (otro proveedor) siguen cobrando créditos aunque haya llave propia', async () => {
    const own: AIProviderPort = { name: 'anthropic-own-key', complete: jest.fn() };
    const { gw, ownKeys } = gatewaySetup(own, 100);
    const a = await asOwner(() => gw.assertAllowed('image'));
    expect(a).toMatchObject({ cost: 5, ownKey: false });
    expect(ownKeys.providerFor).not.toHaveBeenCalled();
  });

  it('si la llave propia no tiene saldo: mensaje claro y NO usa la llave de la plataforma', async () => {
    const own: AIProviderPort = { name: 'anthropic-own-key', complete: jest.fn(async () => Promise.reject(Object.assign(new Error('Your credit balance is too low'), { status: 400 }))) };
    const { gw, platform, logs } = gatewaySetup(own, 100);
    await expect(asOwner(() => gw.run('marketing', { schema: z.object({ ok: z.boolean() }), build: (model) => ({ model, system: [], messages: [], maxTokens: 10 }) }))).rejects.toMatchObject({
      response: { code: 'AI_OWN_KEY_ERROR', message: expect.stringMatching(/no tiene saldo/) },
    });
    expect(platform.complete).not.toHaveBeenCalled();
    expect(logs[0]).toMatchObject({ ownKey: true, success: false });
  });

  it('traduce los errores de autenticación de Anthropic', () => {
    expect(ownKeyErrorMessage({ status: 401 })).toMatch(/ya no es válida/);
    expect(ownKeyErrorMessage({ status: 500 })).toBeNull();
  });
});

describe('permisos', () => {
  it('solo el propietario crea, cambia o quita la llave, y exige el plan con IA', async () => {
    const { AiController } = await import('./ai.controller');
    for (const m of ['saveOwnKey', 'removeOwnKey'] as const) {
      const handler = AiController.prototype[m];
      expect(Reflect.getMetadata(ROLES_KEY, handler)).toEqual(['OWNER']);
      expect(Reflect.getMetadata(PLAN_FEATURE_KEY, handler)).toBe('ai');
    }
  });

  it('el estado indica si el usuario puede administrar la llave', async () => {
    const { svc } = ownKeySetup();
    const s = await runAsMerchant(M, () => svc.status(), { role: 'ADMIN' });
    expect(s.canManage).toBe(false);
  });
});
