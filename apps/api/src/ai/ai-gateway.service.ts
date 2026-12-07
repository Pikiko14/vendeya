import { ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { requireMerchantId } from '../common/context';
import { RedisService } from '../common/redis.service';
import { env } from '../config/env';
import { PlansService } from '../plans/plans.service';
import { PrismaService } from '../prisma/prisma.service';
import { AiOwnKeyService, ownKeyErrorMessage } from './ai-own-key.service';
import { AiRequest, AiResponse, AIProviderPort, AnthropicProvider, MODEL_PRICING, SimulatedProvider } from './ai.port';

export type AiFeature = 'bot' | 'extraction' | 'vision' | 'marketing' | 'image' | 'storeTemplate' | 'storeSection';

/** Créditos por función si la configuración de la plataforma aún no la trae (planes existentes). */
const DEFAULT_CREDIT_COST: Partial<Record<AiFeature, number>> = { image: 5, storeTemplate: 3, storeSection: 1 };

/** Funciones que no usan Claude (fotos con OpenAI): siguen con créditos aunque haya llave propia. */
const OWN_KEY_EXCLUDED: ReadonlySet<AiFeature> = new Set<AiFeature>(['image']);

export class AiNotAllowedError extends ForbiddenException {
  constructor(message = 'La IA generativa solo está disponible en el plan Distribuidor') {
    super({ message, code: 'AI_NOT_ALLOWED' });
  }
}

const normalizeKey = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Pasarela de IA: verifica plan y créditos → biblioteca → caché exacta → caché por significado →
 * modelo → valida salida con Zod → guarda → descuenta créditos solo si fue exitoso → registra
 * tokens, costo, comercio y función. Ningún comercio fuera de Distribuidor llega al proveedor.
 */
@Injectable()
export class AiGatewayService {
  private readonly logger = new Logger(AiGatewayService.name);
  readonly provider: AIProviderPort;

  constructor(
    private readonly prisma: PrismaService,
    private readonly plans: PlansService,
    private readonly redis: RedisService,
    private readonly audit: AuditService,
    private readonly ownKeys: AiOwnKeyService,
  ) {
    this.provider = env().AI_MODE === 'live' && env().ANTHROPIC_API_KEY ? new AnthropicProvider() : new SimulatedProvider();
  }

  async balance(merchantId = requireMerchantId()) {
    const last = await this.prisma.db.creditLedger.findFirst({ where: { merchantId }, orderBy: { createdAt: 'desc' }, select: { balanceAfter: true } });
    return last?.balanceAfter ?? 0;
  }

  /** Créditos que cuesta una función (solo lectura; para mostrar estimados antes de cobrar). */
  async creditCost(feature: AiFeature): Promise<number> {
    const costs = (await this.plans.platformSetting('aiCreditCost')) as Partial<Record<AiFeature, number>>;
    return costs[feature] ?? DEFAULT_CREDIT_COST[feature] ?? 1;
  }

  /** Guard de IA (segunda barrera además del guard HTTP): plan Distribuidor + créditos + límite. */
  async assertAllowed(feature: AiFeature): Promise<{ cost: number; model: string; provider: AIProviderPort; ownKey: boolean }> {
    const merchantId = requireMerchantId();
    const plan = await this.plans.planFor(merchantId);
    if (!plan.features.includes('ai')) throw new AiNotAllowedError();
    const [models, costs] = await Promise.all([this.plans.platformSetting('aiModels'), this.plans.platformSetting('aiCreditCost')]);
    const cost = (costs as Partial<Record<AiFeature, number>>)[feature] ?? DEFAULT_CREDIT_COST[feature] ?? 1;
    // Llave propia de Claude: Anthropic le cobra directo al comercio, no se descuentan créditos.
    const own = OWN_KEY_EXCLUDED.has(feature) ? null : await this.ownKeys.providerFor(merchantId);
    if (!own && (await this.balance(merchantId)) < cost) throw new AiNotAllowedError('No tienes créditos de IA suficientes. Compra un paquete adicional.');
    // Rate limit por comercio: 30 llamadas/min.
    const n = await this.redis.hit(`ai-rate:${merchantId}`, 60);
    if (n > 30) throw new AiNotAllowedError('Demasiadas solicitudes de IA por minuto. Intenta en un momento.');
    return { cost: own ? 0 : cost, model: (models as Record<string, string>)[feature] ?? 'claude-haiku-5-5', provider: own ?? this.provider, ownKey: !!own };
  }

  /** Ejecuta una llamada estructurada con caché y validación. */
  async run<T>(
    feature: AiFeature,
    opts: {
      cacheKey?: string; // texto representativo de la entrada (para caché)
      ttlSec?: number;
      schema: z.ZodType<T>;
      build: (model: string) => AiRequest;
      parse?: (res: AiResponse) => unknown;
      library?: () => Promise<T | null>;
    },
  ): Promise<{ data: T; cached: string | null }> {
    const { cost, model, provider, ownKey } = await this.assertAllowed(feature);
    const merchantId = requireMerchantId();

    // 1) Biblioteca (sin costo)
    if (opts.library) {
      const lib = await opts.library();
      if (lib) {
        await this.log(feature, model, null, true, 'LIBRARY', 0, undefined, undefined, ownKey);
        return { data: lib, cached: 'LIBRARY' };
      }
    }
    // 2) Caché exacta y 3) caché por significado (tokens normalizados y ordenados)
    const exactHash = opts.cacheKey ? createHash('sha256').update(opts.cacheKey).digest('hex') : null;
    const semHash = opts.cacheKey ? createHash('sha256').update([...new Set(normalizeKey(opts.cacheKey).split(' '))].sort().join(' ')).digest('hex') : null;
    for (const [kind, keyHash] of [['EXACT', exactHash], ['SEMANTIC', semHash]] as const) {
      if (!keyHash) continue;
      const hit = await this.prisma.db.aiCache.findFirst({ where: { feature, kind, keyHash, expiresAt: { gt: new Date() } } });
      if (hit) {
        const parsed = opts.schema.safeParse(hit.response);
        if (parsed.success) {
          await this.log(feature, model, null, true, kind, 0, undefined, undefined, ownKey);
          return { data: parsed.data, cached: kind };
        }
      }
    }
    // 4) Modelo
    let res: AiResponse;
    try {
      res = await provider.complete(opts.build(model));
    } catch (e) {
      await this.log(feature, model, null, false, null, 0, (e as Error).message, undefined, ownKey);
      this.throwOwnKeyError(ownKey, e);
      throw new ForbiddenException({ message: 'La IA no está disponible en este momento. Usa el flujo manual.', code: 'AI_UNAVAILABLE' });
    }
    // 5) Validación de salida con Zod (nunca se confía en la salida del modelo)
    let raw: unknown;
    try {
      raw = opts.parse ? opts.parse(res) : JSON.parse(res.text);
    } catch {
      raw = null;
    }
    const parsed = opts.schema.safeParse(raw);
    if (!parsed.success) {
      await this.log(feature, model, res, false, null, 0, 'Salida inválida', undefined, ownKey);
      throw new ForbiddenException({ message: 'La IA devolvió un resultado no válido. Usa el flujo manual.', code: 'AI_INVALID_OUTPUT' });
    }
    // 6) Guardar caché, 7) descontar créditos solo si fue exitoso, 8) registrar
    const expiresAt = new Date(Date.now() + (opts.ttlSec ?? 7 * 86_400) * 1000);
    for (const [kind, keyHash] of [['EXACT', exactHash], ['SEMANTIC', semHash]] as const) {
      if (!keyHash) continue;
      await this.prisma.db.aiCache.upsert({
        where: { merchantId_feature_kind_keyHash: { merchantId, feature, kind, keyHash } },
        create: { feature, kind, keyHash, response: parsed.data as Prisma.InputJsonValue, expiresAt } as never,
        update: { response: parsed.data as Prisma.InputJsonValue, expiresAt },
      });
    }
    await this.charge(cost, feature);
    await this.log(feature, model, res, true, null, cost, undefined, undefined, ownKey);
    return { data: parsed.data, cached: null };
  }

  /** Llamada de conversación con herramientas (bot). Cobra créditos solo si responde. */
  async converse(feature: AiFeature, build: (model: string) => AiRequest): Promise<{ res: AiResponse; model: string; cost: number; ownKey: boolean }> {
    const { cost, model, provider, ownKey } = await this.assertAllowed(feature);
    try {
      const res = await provider.complete(build(model));
      return { res, model, cost, ownKey };
    } catch (e) {
      await this.log(feature, model, null, false, null, 0, (e as Error).message, undefined, ownKey);
      this.throwOwnKeyError(ownKey, e);
      throw e;
    }
  }

  /**
   * Falla de la llave propia (inválida, sin saldo, límite): mensaje claro al comercio. Nunca se cae
   * silenciosamente a la llave de la plataforma.
   */
  private throwOwnKeyError(ownKey: boolean, e: unknown) {
    const message = ownKey ? ownKeyErrorMessage(e) : null;
    if (message) throw new ForbiddenException({ message, code: 'AI_OWN_KEY_ERROR' });
  }

  async charge(cost: number, reference: string) {
    if (cost <= 0) return; // llave propia: nada que descontar
    const merchantId = requireMerchantId();
    await this.prisma.tx(async (tx) => {
      // Serializa los descuentos del comercio para que el saldo nunca quede negativo.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`credits:${merchantId}`}))`;
      const last = await tx.creditLedger.findFirst({ orderBy: { createdAt: 'desc' }, select: { balanceAfter: true } });
      const balance = last?.balanceAfter ?? 0;
      if (balance < cost) throw new AiNotAllowedError('No tienes créditos de IA suficientes.');
      await tx.creditLedger.create({ data: { delta: -cost, reason: 'USAGE', reference, balanceAfter: balance - cost } as never });
    });
  }

  async grant(merchantId: string, credits: number, reason: 'MONTHLY_GRANT' | 'PURCHASE' | 'REFUND', reference: string) {
    const { runAsMerchant } = await import('../common/context');
    await runAsMerchant(merchantId, () =>
      this.prisma.tx(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`credits:${merchantId}`}))`;
        const last = await tx.creditLedger.findFirst({ orderBy: { createdAt: 'desc' }, select: { balanceAfter: true } });
        const balance = reason === 'MONTHLY_GRANT' ? Math.max(last?.balanceAfter ?? 0, 0) : last?.balanceAfter ?? 0;
        await tx.creditLedger.create({ data: { delta: credits, reason, reference, balanceAfter: balance + credits } as never });
      }),
    );
  }

  async log(feature: string, model: string, res: AiResponse | null, success: boolean, cacheHit: string | null, credits: number, error?: string, costUsdOverride?: number, ownKey = false) {
    const p = MODEL_PRICING[model] ?? MODEL_PRICING['claude-haiku-5-5'];
    const u = res?.usage ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
    const costUsd = costUsdOverride ?? (u.input * p.input + u.output * p.output + u.cacheRead * p.cacheRead + u.cacheWrite * p.input * 1.25) / 1_000_000;
    await this.prisma.db.aiUsageLog.create({
      data: {
        feature,
        model,
        inputTokens: u.input,
        outputTokens: u.output,
        cachedTokens: u.cacheRead,
        costUsd: new Prisma.Decimal(costUsd.toFixed(6)),
        credits,
        success,
        cacheHit,
        error: error?.slice(0, 300),
        ownKey,
      } as never,
    });
    if (!cacheHit) await this.audit.log('ai.call', 'AiUsageLog', null, null, { feature, model, success, credits, provider: ownKey ? 'anthropic-own-key' : this.provider.name });
  }
}
