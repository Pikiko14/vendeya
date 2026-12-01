import { Logger, OnModuleInit } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { OnGatewayConnection, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import type { AccessPayload } from '../common/access.guard';
import { EventBus } from '../common/events';
import { RedisService } from '../common/redis.service';
import { env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';

const origins = () => env().CORS_ORIGINS.split(',').map((o) => o.trim());

/**
 * Tiempo real (Socket.IO) para Chat Center, pedidos y estado de WhatsApp.
 * Salas por comercio, por sede y por agente. Los eventos solo llevan IDs: el cliente vuelve a
 * consultar por REST, donde se aplican todos los permisos.
 */
@WebSocketGateway({ path: '/api/socket.io', cors: { origin: (o: string | undefined, cb: (e: Error | null, ok?: boolean) => void) => cb(null, !o || origins().includes(o)), credentials: true }, maxHttpBufferSize: 10_000 })
export class RealtimeGateway implements OnGatewayConnection, OnModuleInit {
  private readonly logger = new Logger(RealtimeGateway.name);
  @WebSocketServer() server: Server;

  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    private readonly events: EventBus,
    private readonly redis: RedisService,
  ) {}

  onModuleInit() {
    this.events.onRealtime('message.created', (e) => this.emitConversation(e.merchantId, e.conversationId, 'message.created', { conversationId: e.conversationId, messageId: e.messageId, direction: e.direction }));
    this.events.onRealtime('conversation.updated', (e) => this.emitConversation(e.merchantId, e.conversationId, 'conversation.updated', { conversationId: e.conversationId }));
    this.events.onRealtime('order.created', (e) => this.emitOrder(e.merchantId, e.orderId, 'order.created', { orderId: e.orderId, channel: e.channel }));
    this.events.onRealtime('order.status', (e) => this.emitOrder(e.merchantId, e.orderId, 'order.status', { orderId: e.orderId, to: e.to }));
    this.events.onRealtime('payment.created', (e) => this.emitOrder(e.merchantId, e.orderId, 'payment.created', { orderId: e.orderId }));
    this.events.onRealtime('einvoice.status', (e) => this.server?.to(`m:${e.merchantId}:all`).emit('einvoice.status', { documentId: e.documentId, status: e.status }));
    this.events.onRealtime('channel.status', (e) => this.server?.to(`m:${e.merchantId}:all`).emit('channel.status', { channelId: e.channelId, status: e.status }));
  }

  async handleConnection(socket: Socket) {
    try {
      const token = String(socket.handshake.auth?.token ?? '');
      const p = await this.jwt.verifyAsync<AccessPayload>(token, { algorithms: ['HS256'], issuer: 'vendeya', audience: 'vendeya-api' });
      if (p.typ !== 'access' || !p.mid) throw new Error('sin comercio');
      if (await this.redis.client.exists(`revoked-session:${p.sid}`).catch(() => 0)) throw new Error('revocada');
      const m = await this.prisma.system.membership.findFirst({
        where: { userId: p.sub, merchantId: p.mid, active: true },
        select: { role: true, allLocations: true, locationIds: true },
      });
      if (!m || m.role === 'WAREHOUSE' || m.role === 'CASHIER') throw new Error('sin acceso');
      const all = m.allLocations || m.role === 'OWNER' || m.role === 'ADMIN' || m.role === 'ACCOUNTANT';
      const rooms = [`u:${p.sub}`, `m:${p.mid}:any`, ...(all ? [`m:${p.mid}:all`] : m.locationIds.map((l) => `m:${p.mid}:loc:${l}`))];
      await socket.join(rooms);
      // Expira con el token de acceso: el cliente reconecta con uno nuevo.
      const exp = (p as unknown as { exp?: number }).exp;
      if (exp) setTimeout(() => socket.disconnect(true), Math.max(exp * 1000 - Date.now(), 0)).unref();
    } catch {
      socket.emit('error', { message: 'No autorizado' });
      socket.disconnect(true);
    }
  }

  private async emitConversation(merchantId: string, conversationId: string, event: string, payload: object) {
    if (!this.server) return;
    const c = await this.prisma.system.conversation.findUnique({ where: { id: conversationId }, select: { locationId: true } });
    if (!c) return;
    const target = c.locationId ? [`m:${merchantId}:all`, `m:${merchantId}:loc:${c.locationId}`] : [`m:${merchantId}:any`];
    this.server.to(target).emit(event, payload);
  }

  private async emitOrder(merchantId: string, orderId: string, event: string, payload: object) {
    if (!this.server) return;
    const o = await this.prisma.system.order.findUnique({ where: { id: orderId }, select: { locationId: true } });
    if (!o) return;
    this.server.to([`m:${merchantId}:all`, `m:${merchantId}:loc:${o.locationId}`]).emit(event, payload);
  }
}
