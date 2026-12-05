import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { ctx, requireMerchantId } from '../common/context';
import { CryptoService } from '../common/crypto.service';
import { safeFetch } from '../common/http';
import { env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { AIProviderPort, AnthropicProvider, SimulatedProvider } from './ai.port';

/** Formato de una llave de la API de Anthropic (sk-ant-api03-…). */
export const ANTHROPIC_KEY_RE = /^sk-ant-[A-Za-z0-9_-]{20,200}$/;

/** Lo único que el panel ve de la llave. */
export const maskAnthropicKey = (last4: string) => `sk-ant-…${last4}`;

/** Salida hacia el panel: NUNCA incluye la llave ni su versión cifrada. */
export type OwnKeyStatusDto = {
  configured: boolean;
  masked: string | null;
  setAt: string | null;
  canManage: boolean;
  month: { calls: number; inputTokens: number; outputTokens: number; cachedTokens: number; costUsd: number };
};

const TTL_MS = 60_000;
const MAX_CACHED = 500;

/** Inicio del mes actual en Colombia (UTC-5, sin horario de verano). */
export function bogotaMonthStart(now = new Date()) {
  const local = new Date(now.getTime() - 5 * 3_600_000);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1, 5));
}

/**
 * Traduce un error de Anthropic al usar la llave PROPIA del comercio a un mensaje claro.
 * null = error que no es de la llave (red, caída del servicio…).
 */
export function ownKeyErrorMessage(e: unknown): string | null {
  const status = (e as { status?: number })?.status;
  const msg = String((e as { message?: string })?.message ?? '');
  if (status === 402 || /credit balance|billing|insufficient.*(credit|fund)/i.test(msg))
    return 'Tu llave de Claude no tiene saldo. Recarga en console.anthropic.com → Billing, o quita tu llave en Inteligencia artificial para volver a usar los créditos de VendeYa.';
  if (status === 401) return 'Tu llave de Claude ya no es válida (pudo ser borrada o cambiada). Pon una nueva en Inteligencia artificial → Uso y créditos, o quítala para usar los créditos de VendeYa.';
  if (status === 403) return 'Tu llave de Claude no tiene permiso para usar este modelo. Revisa tu cuenta en console.anthropic.com o quita la llave para usar los créditos de VendeYa.';
  if (status === 429) return 'Tu cuenta de Anthropic llegó a su límite de uso por minuto. Espera un momento y vuelve a intentar.';
  return null;
}

/**
 * Llave propia de Claude por comercio: se guarda cifrada (AES-256-GCM), se valida contra Anthropic antes de
 * guardarla y la pasarela la usa en lugar de los créditos de VendeYa. Solo el propietario la cambia.
 */
@Injectable()
export class AiOwnKeyService {
  private readonly logger = new Logger(AiOwnKeyService.name);
  /** Proveedores por comercio (null = sin llave propia). TTL corto: otros procesos ven el cambio en ≤ 1 min. */
  private readonly cache = new Map<string, { provider: AIProviderPort | null; expires: number }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
  ) {}

  /** Proveedor con la llave propia del comercio actual, o null si usa los créditos de VendeYa. */
  async providerFor(merchantId = requireMerchantId()): Promise<AIProviderPort | null> {
    const hit = this.cache.get(merchantId);
    if (hit && hit.expires > Date.now()) return hit.provider;
    const row = await this.prisma.db.merchantAiSettings.findFirst({ where: { merchantId }, select: { anthropicKeyEnc: true } });
    const key = this.crypto.decrypt(row?.anthropicKeyEnc);
    if (row?.anthropicKeyEnc && !key) this.logger.warn(`No se pudo descifrar la llave de Claude del comercio ${merchantId}`);
    const provider = key ? this.buildProvider(key) : null;
    if (this.cache.size >= MAX_CACHED) this.cache.delete(this.cache.keys().next().value as string);
    this.cache.set(merchantId, { provider, expires: Date.now() + TTL_MS });
    return provider;
  }

  /** En modo simulado (desarrollo y pruebas) no sale a la red aunque haya llave. */
  protected buildProvider(apiKey: string): AIProviderPort {
    return env().AI_MODE === 'live' ? new AnthropicProvider(apiKey, 'anthropic-own-key') : new SimulatedProvider();
  }

  invalidate(merchantId: string) {
    this.cache.delete(merchantId);
  }

  async status(): Promise<OwnKeyStatusDto> {
    const merchantId = requireMerchantId();
    const [row, agg] = await Promise.all([
      this.prisma.db.merchantAiSettings.findFirst({ where: { merchantId }, select: { anthropicKeyEnc: true, anthropicKeyLast4: true, anthropicKeySetAt: true } }),
      this.prisma.db.aiUsageLog.aggregate({
        where: { ownKey: true, createdAt: { gte: bogotaMonthStart() } },
        _count: { _all: true },
        _sum: { inputTokens: true, outputTokens: true, cachedTokens: true, costUsd: true },
      }),
    ]);
    const configured = !!(row?.anthropicKeyEnc && row.anthropicKeyLast4);
    return {
      configured,
      masked: configured ? maskAnthropicKey(row!.anthropicKeyLast4!) : null,
      setAt: configured ? (row!.anthropicKeySetAt?.toISOString() ?? null) : null,
      canManage: ctx().role === 'OWNER',
      month: {
        calls: agg._count._all,
        inputTokens: agg._sum.inputTokens ?? 0,
        outputTokens: agg._sum.outputTokens ?? 0,
        cachedTokens: agg._sum.cachedTokens ?? 0,
        costUsd: Number(agg._sum.costUsd ?? 0),
      },
    };
  }

  /** Prueba la llave con Anthropic y, si sirve, la guarda cifrada. */
  async save(rawKey: string): Promise<OwnKeyStatusDto> {
    const merchantId = requireMerchantId();
    const apiKey = rawKey.trim();
    if (!ANTHROPIC_KEY_RE.test(apiKey))
      throw new BadRequestException({ message: 'Esa no parece una llave de Claude. Debe empezar por "sk-ant-". Cópiala completa desde console.anthropic.com → API Keys.', code: 'AI_KEY_FORMAT' });
    await this.validate(apiKey);
    const before = await this.prisma.db.merchantAiSettings.findFirst({ where: { merchantId }, select: { anthropicKeyLast4: true } });
    const data = { anthropicKeyEnc: this.crypto.encrypt(apiKey), anthropicKeyLast4: apiKey.slice(-4), anthropicKeySetAt: new Date(), anthropicKeySetById: ctx().userId ?? null };
    await this.prisma.db.merchantAiSettings.upsert({ where: { merchantId }, create: { merchantId, ...data } as never, update: data });
    this.invalidate(merchantId);
    // Auditoría sin la llave: solo la versión enmascarada.
    await this.audit.log(
      before?.anthropicKeyLast4 ? 'ai.own_key.replace' : 'ai.own_key.set',
      'MerchantAiSettings',
      merchantId,
      before?.anthropicKeyLast4 ? { key: maskAnthropicKey(before.anthropicKeyLast4) } : null,
      { key: maskAnthropicKey(data.anthropicKeyLast4) },
    );
    return this.status();
  }

  async remove(): Promise<OwnKeyStatusDto> {
    const merchantId = requireMerchantId();
    const before = await this.prisma.db.merchantAiSettings.findFirst({ where: { merchantId }, select: { anthropicKeyLast4: true } });
    if (before?.anthropicKeyLast4) {
      await this.prisma.db.merchantAiSettings.update({ where: { merchantId }, data: { anthropicKeyEnc: null, anthropicKeyLast4: null, anthropicKeySetAt: null, anthropicKeySetById: null } });
      await this.audit.log('ai.own_key.remove', 'MerchantAiSettings', merchantId, { key: maskAnthropicKey(before.anthropicKeyLast4) }, null);
    }
    this.invalidate(merchantId);
    return this.status();
  }

  /**
   * Llamada mínima de solo lectura (lista de modelos): no gasta tokens. En modo simulado solo se revisa el formato.
   * Lanza BadRequest con un mensaje que el tendero entiende.
   */
  async validate(apiKey: string): Promise<void> {
    if (env().AI_MODE !== 'live') return;
    let res: Response;
    try {
      res = await safeFetch('https://api.anthropic.com/v1/models?limit=1', {
        method: 'GET',
        headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
        timeoutMs: 10_000,
      });
    } catch {
      throw new BadRequestException({ message: 'No pudimos comunicarnos con Anthropic para probar tu llave. Intenta de nuevo en unos minutos.', code: 'AI_KEY_UNREACHABLE' });
    }
    if (res.ok) return;
    const body = await res.text().catch(() => '');
    if (res.status === 401)
      throw new BadRequestException({ message: 'Anthropic dice que esa llave no es válida. Revisa que la copiaste completa desde console.anthropic.com → API Keys, o crea una nueva.', code: 'AI_KEY_INVALID' });
    if (res.status === 402 || /credit balance|billing/i.test(body))
      throw new BadRequestException({ message: 'La cuenta de Anthropic de esa llave no tiene saldo. Recarga en console.anthropic.com → Billing y vuelve a probar.', code: 'AI_KEY_NO_BALANCE' });
    if (res.status === 403)
      throw new BadRequestException({ message: 'Esa llave no tiene permiso para usar Claude. Revisa en console.anthropic.com que la llave y tu cuenta estén activas.', code: 'AI_KEY_FORBIDDEN' });
    if (res.status === 429)
      throw new BadRequestException({ message: 'Anthropic está recibiendo demasiadas solicitudes con esa llave. Espera un minuto y vuelve a probar.', code: 'AI_KEY_RATE_LIMITED' });
    throw new BadRequestException({ message: 'Anthropic no pudo revisar tu llave en este momento. Intenta de nuevo en unos minutos.', code: 'AI_KEY_UNREACHABLE' });
  }
}
