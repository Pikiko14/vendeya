import { Global, Injectable, Module, OnModuleDestroy } from '@nestjs/common';
import { Queue, type JobsOptions } from 'bullmq';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { env } from '../config/env';

export const QUEUES = {
  gatewayCommands: 'wa-gateway-commands',
  gatewayEvents: 'wa-gateway-events',
  metaWebhooks: 'meta-webhooks',
  /** Mensajes de asesores por WhatsApp Cloud API (con reintentos si Meta frena). */
  chatOutbound: 'chat-outbound',
  campaigns: 'campaigns',
  maintenance: 'maintenance',
  aiBatch: 'ai-batch',
  einvoicing: 'einvoicing',
  accounting: 'accounting',
  taxes: 'taxes',
} as const;

export type SignedEnvelope<T> = { payload: T; ts: number; sig: string };

/** Firma HMAC de mensajes de la cola interna (API ⇄ wa-gateway). */
export function signEnvelope<T>(payload: T, secret = env().INTERNAL_QUEUE_SECRET): SignedEnvelope<T> {
  const ts = Date.now();
  const sig = createHmac('sha256', secret).update(`${ts}.${JSON.stringify(payload)}`).digest('hex');
  return { payload, ts, sig };
}

export function verifyEnvelope<T>(env_: SignedEnvelope<T>, secret = env().INTERNAL_QUEUE_SECRET, maxAgeMs = 10 * 60_000): T | null {
  if (!env_ || typeof env_.sig !== 'string' || typeof env_.ts !== 'number') return null;
  if (Math.abs(Date.now() - env_.ts) > maxAgeMs) return null;
  const expected = createHmac('sha256', secret).update(`${env_.ts}.${JSON.stringify(env_.payload)}`).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(env_.sig);
  return a.length === b.length && timingSafeEqual(a, b) ? env_.payload : null;
}

export function redisConnection() {
  const u = new URL(env().REDIS_URL);
  return {
    host: u.hostname,
    port: Number(u.port || 6379),
    password: u.password ? decodeURIComponent(u.password) : undefined,
    db: u.pathname && u.pathname.length > 1 ? Number(u.pathname.slice(1)) : 0,
    maxRetriesPerRequest: null as null,
  };
}

/** Productores de colas BullMQ (los consumidores viven en apps/worker y apps/wa-gateway). */
@Injectable()
export class QueueService implements OnModuleDestroy {
  private readonly queues = new Map<string, Queue>();
  /** En pruebas no se encolan trabajos: se registran aquí. */
  readonly testJobs: Array<{ queue: string; name: string; data: unknown }> = [];

  queue(name: string) {
    let q = this.queues.get(name);
    if (!q) {
      q = new Queue(name, { connection: redisConnection(), defaultJobOptions: { removeOnComplete: 1000, removeOnFail: 5000, attempts: 3, backoff: { type: 'exponential', delay: 2000 } } });
      this.queues.set(name, q);
    }
    return q;
  }

  async add<T>(queue: string, name: string, payload: T, opts?: JobsOptions, signed = false) {
    const data = signed ? signEnvelope(payload) : payload;
    if (env().NODE_ENV === 'test') {
      // Misma restricción que BullMQ (que en pruebas no corre): un jobId personalizado no puede llevar ":".
      if (opts?.jobId?.includes(':')) throw new Error('Custom Id cannot contain :');
      this.testJobs.push({ queue, name, data });
      return;
    }
    await this.queue(queue).add(name, data, opts);
  }

  async onModuleDestroy() {
    await Promise.all([...this.queues.values()].map((q) => q.close().catch(() => undefined)));
  }
}

@Global()
@Module({ providers: [QueueService], exports: [QueueService] })
export class QueuesModule {}
