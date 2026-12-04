import { Injectable, Logger, Module, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { Cron } from '@nestjs/schedule';
import { Worker } from 'bullmq';
import { AppModule } from '../app.module';
import { AlertService } from '../audit/audit.service';
import { runAsMerchant } from '../common/context';
import { env } from '../config/env';
import { QUEUES, redisConnection, verifyEnvelope, type SignedEnvelope } from '../common/queues';
import { RedisService } from '../common/redis.service';
import { ChatService } from '../chat/chat.service';
import { InventoryService } from '../inventory/inventory.service';
import { OrdersService } from '../orders/orders.service';
import { PrismaService } from '../prisma/prisma.service';
import { MetaWebhookService } from '../whatsapp/meta-webhook.service';
import { GatewayEvent, WhatsappService } from '../whatsapp/whatsapp.service';
import { WORKER_EXTENSIONS, WorkerExtension } from './worker-extensions';

/**
 * Worker: consumidores de colas BullMQ y tareas programadas (zona horaria America/Bogota).
 * Las tareas usan candado distribuido en Redis para no duplicarse con varias réplicas.
 */
@Injectable()
export class WorkerJobs implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger('Worker');
  private readonly workers: Worker[] = [];

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly orders: OrdersService,
    private readonly inventory: InventoryService,
    private readonly chat: ChatService,
    private readonly whatsapp: WhatsappService,
    private readonly metaHooks: MetaWebhookService,
    private readonly alerts: AlertService,
    private readonly moduleRef: ModuleRef,
  ) {}

  private extensions(): WorkerExtension[] {
    return WORKER_EXTENSIONS.map((t) => this.moduleRef.get(t, { strict: false })).filter(Boolean);
  }

  onModuleInit() {
    const connection = redisConnection();
    this.workers.push(
      new Worker(
        QUEUES.gatewayEvents,
        async (job) => {
          const evt = verifyEnvelope<GatewayEvent>(job.data as SignedEnvelope<GatewayEvent>);
          if (!evt) {
            this.logger.warn('Evento de wa-gateway con firma inválida descartado');
            return;
          }
          await this.whatsapp.handleGatewayEvent(evt);
        },
        { connection, concurrency: env().GATEWAY_EVENTS_CONCURRENCY },
      ),
      new Worker(QUEUES.metaWebhooks, async (job) => this.metaHooks.process(job.data), { connection, concurrency: env().META_WEBHOOK_CONCURRENCY }),
      new Worker(
        QUEUES.chatOutbound,
        async (job) => {
          const { merchantId, messageId } = job.data as { merchantId: string; messageId: string };
          await runAsMerchant(merchantId, () => this.chat.processOutbound(messageId, job.attemptsMade, job.opts.attempts ?? 1));
        },
        { connection, concurrency: env().CHAT_OUTBOUND_CONCURRENCY },
      ),
    );
    for (const ext of this.extensions()) this.workers.push(...ext.workers(connection));
    for (const w of this.workers) w.on('failed', (job, err) => this.logger.warn(`Trabajo ${job?.queueName}/${job?.name} falló: ${err.message}`));
    this.logger.log(`Worker listo (${this.workers.length} colas)`);
  }

  async onApplicationShutdown() {
    await Promise.all(this.workers.map((w) => w.close()));
  }

  /** Candado distribuido simple para tareas programadas. */
  async locked(name: string, ttlSec: number, fn: () => Promise<unknown>) {
    const ok = await this.redis.client.set(`cron-lock:${name}`, String(process.pid), 'EX', ttlSec, 'NX');
    if (ok !== 'OK') return;
    try {
      await fn();
    } catch (e) {
      this.logger.error(`Tarea ${name} falló: ${(e as Error).message}`);
    }
  }

  private async merchants() {
    return this.prisma.system.merchant.findMany({ where: { deletedAt: null, status: 'ACTIVE' }, select: { id: true } });
  }

  @Cron('*/1 * * * *', { timeZone: 'America/Bogota' })
  expireReservations() {
    return this.locked('expire-reservations', 55, async () => {
      const n = await this.orders.expireReservations();
      if (n) this.logger.log(`Reservas vencidas liberadas: ${n}`);
    });
  }

  /** Conciliación nocturna stock vs. suma del kardex. */
  @Cron('0 3 * * *', { timeZone: 'America/Bogota' })
  reconcile() {
    return this.locked('reconcile', 3000, async () => {
      for (const m of await this.merchants()) {
        const diff = await runAsMerchant(m.id, () => this.inventory.reconcile());
        if (diff.length) await this.alerts.raise('inventory.reconcile_mismatch', 'HIGH', { count: diff.length, sample: diff.slice(0, 5) }, m.id);
      }
    });
  }

  /** Retención configurable de conversaciones. */
  @Cron('15 3 * * *', { timeZone: 'America/Bogota' })
  retention() {
    return this.locked('retention', 3000, async () => {
      for (const m of await this.merchants()) await runAsMerchant(m.id, () => this.chat.applyRetention());
    });
  }

  @Cron('30 2 * * *', { timeZone: 'America/Bogota' })
  nightly() {
    return this.locked('nightly-extensions', 3000, async () => {
      for (const ext of this.extensions()) await ext.nightly?.();
    });
  }

  @Cron('*/5 * * * *', { timeZone: 'America/Bogota' })
  frequent() {
    return this.locked('frequent-extensions', 280, async () => {
      for (const ext of this.extensions()) await ext.every5min?.();
    });
  }

  @Cron('0 4 1 * *', { timeZone: 'America/Bogota' })
  monthly() {
    return this.locked('monthly-extensions', 3000, async () => {
      for (const ext of this.extensions()) await ext.monthly?.();
    });
  }
}

@Module({ imports: [AppModule], providers: [WorkerJobs] })
export class WorkerModule {}
