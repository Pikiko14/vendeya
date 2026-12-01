import { Global, Injectable, Logger, Module } from '@nestjs/common';
import { EventEmitter } from 'node:events';

export type DomainEvents = {
  'order.created': { merchantId: string; orderId: string; channel: string; conversationId?: string | null };
  'order.status': { merchantId: string; orderId: string; from: string | null; to: string; conversationId?: string | null };
  'payment.created': { merchantId: string; orderId: string; paymentId: string };
  'message.created': { merchantId: string; conversationId: string; messageId: string; direction: string };
  'conversation.updated': { merchantId: string; conversationId: string };
  'channel.status': { merchantId: string; channelId: string; status: string; qr?: string | null };
  'einvoice.status': { merchantId: string; documentId: string; status: string };
};

/** Bus de eventos de dominio en proceso (los manejadores nunca rompen el flujo principal). */
@Injectable()
export class EventBus {
  private readonly emitter = new EventEmitter();
  private readonly logger = new Logger('EventBus');

  constructor() {
    this.emitter.setMaxListeners(50);
  }

  emit<K extends keyof DomainEvents>(event: K, payload: DomainEvents[K]) {
    setImmediate(() => this.emitter.emit(event, payload));
  }

  on<K extends keyof DomainEvents>(event: K, handler: (payload: DomainEvents[K]) => unknown) {
    this.emitter.on(event, (payload: DomainEvents[K]) => {
      Promise.resolve()
        .then(() => handler(payload))
        .catch((e) => this.logger.warn(`Manejador de ${event} falló: ${(e as Error).message}`));
    });
  }
}

@Global()
@Module({ providers: [EventBus], exports: [EventBus] })
export class EventsModule {}
