import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ctx } from '../common/context';
import { RedisService } from '../common/redis.service';
import { env } from '../config/env';
import { PrismaService, Tx } from '../prisma/prisma.service';

const SENSITIVE_KEYS = /password|token|secret|credential|hash|mfa|document|apikey|api_key|enc$/i;

function scrub(value: unknown): Prisma.InputJsonValue | undefined {
  if (value === undefined || value === null) return undefined;
  return JSON.parse(
    JSON.stringify(value, (k, v) => (k && SENSITIVE_KEYS.test(k) ? '[redactado]' : typeof v === 'bigint' ? v.toString() : v)),
  );
}

/** Auditoría inmutable (tabla de solo inserción protegida por trigger). */
@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async log(
    action: string,
    entity: string,
    entityId?: string | null,
    before?: unknown,
    after?: unknown,
    tx?: Tx,
  ) {
    const c = ctx();
    const data = {
      merchantId: c.merchantId ?? null,
      userId: c.userId ?? null,
      action,
      entity,
      entityId: entityId ?? null,
      before: scrub(before),
      after: scrub(after),
      ip: c.ip ?? null,
    };
    if (tx) return tx.auditLog.create({ data: data as never });
    if (c.merchantId) return this.prisma.db.auditLog.create({ data: data as never });
    return this.prisma.system.auditLog.create({ data });
  }
}

/** Alertas por eventos anómalos: se registran y, si está configurado, se notifican por Telegram. */
@Injectable()
export class AlertService {
  private readonly logger = new Logger('SecurityAlert');

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  async raise(type: string, severity: 'LOW' | 'MEDIUM' | 'HIGH', details: Record<string, unknown> = {}, merchantId?: string) {
    // De-duplicación: máximo una alerta del mismo tipo por comercio cada 10 minutos.
    const dedupe = `alert:${type}:${merchantId ?? '-'}`;
    const first = await this.redis.client.set(dedupe, '1', 'EX', 600, 'NX').catch(() => 'OK');
    if (first !== 'OK') return;
    this.logger.warn({ type, severity, merchantId });
    await this.prisma.system.securityAlert.create({
      data: { type, severity, details: scrub(details) ?? {}, merchantId: merchantId ?? null },
    });
    const e = env();
    if (e.ALERT_TELEGRAM_BOT_TOKEN && e.ALERT_TELEGRAM_CHAT_ID && e.NODE_ENV === 'production') {
      await fetch(`https://api.telegram.org/bot${e.ALERT_TELEGRAM_BOT_TOKEN}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: e.ALERT_TELEGRAM_CHAT_ID, text: `⚠️ VendeYa ${severity}: ${type}` }),
        signal: AbortSignal.timeout(5000),
      }).catch(() => undefined);
    }
  }

  /** Cuenta eventos en una ventana y dispara alerta al superar el umbral. */
  async track(type: string, key: string, threshold: number, windowSec: number, merchantId?: string) {
    const n = await this.redis.hit(`alert-track:${type}:${key}`, windowSec).catch(() => 0);
    if (n === threshold) await this.raise(type, 'HIGH', { count: n, windowSec }, merchantId);
  }
}
