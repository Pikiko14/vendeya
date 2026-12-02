import { Global, Injectable, Logger, Module, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { env } from '../config/env';

export type DomainEvents = {
  'order.created': { merchantId: string; orderId: string; channel: string; conversationId?: string | null };
  'order.status': { merchantId: string; orderId: string; from: string | null; to: string; conversationId?: string | null };
  'payment.created': { merchantId: string; orderId: string; paymentId: string };
  'message.created': { merchantId: string; conversationId: string; messageId: string; direction: string };
  'conversation.updated': { merchantId: string; conversationId: string };
  'channel.status': { merchantId: string; channelId: string; status: string; qr?: string | null };
  'einvoice.status': { merchantId: string; documentId: string; status: string };
  /** Documento de origen que puede requerir contabilización automática (POS, inventario, pagos). */
  'accounting.source': { merchantId: string; sourceType: string; sourceId: string };
  /** Compras registró una compra a partir de una factura electrónica recibida (lo emite Compras; lo escucha Facturación). */
  'einvoice.received.linked': { merchantId: string; receivedDocumentId: string; purchaseInvoiceId: string };
  /** Se emitió un documento soporte para una compra (lo emite Facturación; Compras puede mostrarlo). */
  'einvoice.support_document.issued': { merchantId: string; supportDocumentId: string; purchaseInvoiceId: string };
};

const CHANNEL = 'vy:events';
type Envelope = { origin: string; event: keyof DomainEvents; payload: unknown };

/**
 * Bus de eventos de dominio.
 * - `on`: manejadores de negocio, SOLO en el proceso que emitió (no se duplican efectos entre API y worker).
 * - `onRealtime`: para difusión (Socket.IO): recibe los eventos de este proceso y, por Redis pub/sub,
 *   los de los demás (p. ej. mensajes de WhatsApp que procesa el worker). Los eventos solo llevan IDs.
 * Los manejadores nunca rompen el flujo principal.
 */
@Injectable()
export class EventBus implements OnModuleDestroy {
  private readonly local = new EventEmitter();
  private readonly realtime = new EventEmitter();
  private readonly logger = new Logger('EventBus');
  private readonly origin = randomUUID();
  private pub?: Redis;
  private sub?: Redis;

  constructor() {
    this.local.setMaxListeners(50);
    this.realtime.setMaxListeners(50);
  }

  emit<K extends keyof DomainEvents>(event: K, payload: DomainEvents[K]) {
    setImmediate(() => {
      this.local.emit(event, payload);
      this.realtime.emit(event, payload);
    });
    this.publish(event, payload);
  }

  on<K extends keyof DomainEvents>(event: K, handler: (payload: DomainEvents[K]) => unknown) {
    this.local.on(event, this.safe(event, handler));
  }

  onRealtime<K extends keyof DomainEvents>(event: K, handler: (payload: DomainEvents[K]) => unknown) {
    this.ensureSubscriber();
    this.realtime.on(event, this.safe(event, handler));
  }

  private safe<K extends keyof DomainEvents>(event: K, handler: (payload: DomainEvents[K]) => unknown) {
    return (payload: DomainEvents[K]) => {
      Promise.resolve()
        .then(() => handler(payload))
        .catch((e) => this.logger.warn(`Manejador de ${event} falló: ${(e as Error).message}`));
    };
  }

  private publish(event: keyof DomainEvents, payload: unknown) {
    try {
      this.pub ??= this.connect();
      void this.pub.publish(CHANNEL, JSON.stringify({ origin: this.origin, event, payload } satisfies Envelope)).catch(() => undefined);
    } catch {
      /* sin Redis: solo eventos locales */
    }
  }

  private ensureSubscriber() {
    if (this.sub) return;
    try {
      this.sub = this.connect();
      void this.sub.subscribe(CHANNEL).catch((e) => this.logger.warn(`No se pudo suscribir a ${CHANNEL}: ${(e as Error).message}`));
      this.sub.on('message', (_ch: string, raw: string) => {
        if (raw.length > 8_192) return;
        try {
          const msg = JSON.parse(raw) as Envelope;
          if (msg.origin === this.origin || typeof msg.event !== 'string' || !msg.payload || typeof msg.payload !== 'object') return;
          this.realtime.emit(msg.event, msg.payload);
        } catch {
          /* mensaje inválido: se ignora */
        }
      });
    } catch {
      /* sin Redis: solo eventos locales */
    }
  }

  private connect() {
    const c = new Redis(env().REDIS_URL, { maxRetriesPerRequest: null, enableOfflineQueue: true, lazyConnect: false });
    c.on('error', () => undefined);
    return c;
  }

  async onModuleDestroy() {
    await Promise.all([this.pub?.quit().catch(() => undefined), this.sub?.quit().catch(() => undefined)]);
  }
}

@Global()
@Module({ providers: [EventBus], exports: [EventBus] })
export class EventsModule {}
