import { randomInt } from 'node:crypto';
import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { ctx, requireMerchantId, runAsMerchant } from '../common/context';
import { CryptoService } from '../common/crypto.service';
import { EventBus } from '../common/events';
import { QUEUES, QueueService } from '../common/queues';
import { RedisService } from '../common/redis.service';
import { PlansService } from '../plans/plans.service';
import { PrismaService } from '../prisma/prisma.service';
import { ChannelSenderService } from '../chat/channel-sender.service';
import { ChatService } from '../chat/chat.service';

export const BAILEYS_RISK_TEXT =
  'Entiendo que la conexión por QR (no oficial) puede causar el bloqueo del número por parte de WhatsApp. Se recomienda usar un número secundario. VendeYa solo responderá a clientes que escriban primero y no enviará mensajes masivos.';

/** Eventos que publica wa-gateway (firmados) hacia el API/worker. */
export type GatewayEvent =
  | { type: 'status'; merchantId: string; channelId: string; status: 'CONNECTED' | 'QR' | 'CONNECTING' | 'DISCONNECTED'; phone?: string; error?: string }
  | { type: 'inbound'; merchantId: string; channelId: string; from: string; name?: string; text: string; externalId: string; kind?: string; media?: { data: string; kind?: string; mime?: string; filename?: string } }
  | { type: 'ack'; merchantId: string; channelId: string; messageId: string; status: 'SENT' | 'FAILED'; externalId?: string; error?: string };

@Injectable()
export class WhatsappService {
  private readonly logger = new Logger(WhatsappService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly plans: PlansService,
    private readonly queues: QueueService,
    private readonly redis: RedisService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
    private readonly sender: ChannelSenderService,
    private readonly chat: ChatService,
    private readonly events: EventBus,
  ) {}

  async channels() {
    const rows = await this.prisma.db.channel.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: 'asc' },
      select: { id: true, type: true, provider: true, name: true, locationId: true, phoneNumber: true, externalId: true, wabaId: true, status: true, riskAcceptedAt: true, lastError: true, createdAt: true },
    });
    return Promise.all(rows.map(async (c) => ({ ...c, qr: c.provider === 'BAILEYS' && c.status === 'QR' ? await this.redis.client.get(`wa:qr:${c.id}`).catch(() => null) : null })));
  }

  async channel(id: string) {
    const c = await this.prisma.db.channel.findFirst({ where: { id, deletedAt: null } });
    if (!c) throw new NotFoundException('Canal no encontrado');
    return c;
  }

  // ───────────── Baileys (QR) — plan Emprendedor ─────────────

  async createBaileys(dto: { name: string; locationId?: string; acceptRisk: boolean }) {
    await this.plans.assertFeature('whatsappBaileys');
    if (!dto.acceptRisk) throw new BadRequestException('Debes aceptar el aviso de riesgo de la conexión por QR');
    await this.plans.assertLimit('whatsappNumbers');
    const c = await this.prisma.db.channel.create({
      data: { type: 'WHATSAPP', provider: 'BAILEYS', name: dto.name, locationId: dto.locationId ?? null, status: 'DISCONNECTED', riskAcceptedAt: new Date(), riskAcceptedById: ctx().userId } as never,
    });
    await this.audit.log('whatsapp.baileys_risk_accepted', 'Channel', c.id, null, { text: BAILEYS_RISK_TEXT, acceptedAt: c.riskAcceptedAt });
    return c;
  }

  async connect(id: string) {
    const c = await this.channel(id);
    if (c.provider !== 'BAILEYS') throw new BadRequestException('Solo los canales por QR se conectan así');
    await this.plans.assertFeature('whatsappBaileys');
    await this.prisma.db.channel.update({ where: { id }, data: { status: 'CONNECTING', lastError: null } });
    await this.queues.add(QUEUES.gatewayCommands, 'connect', { type: 'connect', merchantId: requireMerchantId(), channelId: id }, undefined, true);
    await this.audit.log('whatsapp.connect', 'Channel', id);
    return { status: 'CONNECTING' };
  }

  async disconnect(id: string, logout: boolean) {
    const c = await this.channel(id);
    if (c.provider === 'BAILEYS') {
      await this.queues.add(QUEUES.gatewayCommands, logout ? 'logout' : 'disconnect', { type: logout ? 'logout' : 'disconnect', merchantId: requireMerchantId(), channelId: id }, undefined, true);
    }
    await this.prisma.db.channel.update({ where: { id }, data: { status: 'DISCONNECTED', ...(logout && c.provider === 'CLOUD' ? { credentialsEnc: null } : {}) } });
    await this.audit.log(logout ? 'whatsapp.logout' : 'whatsapp.disconnect', 'Channel', id);
    return { status: 'DISCONNECTED' };
  }

  async updateChannel(id: string, dto: { name?: string; locationId?: string | null }) {
    const c = await this.channel(id);
    if (dto.locationId && !(await this.prisma.db.location.findFirst({ where: { id: dto.locationId, deletedAt: null } }))) throw new BadRequestException('Sede no encontrada');
    const updated = await this.prisma.db.channel.update({
      where: { id: c.id },
      data: { ...(dto.name !== undefined ? { name: dto.name.trim() } : {}), ...(dto.locationId !== undefined ? { locationId: dto.locationId } : {}) },
    });
    await this.audit.log('whatsapp.channel_updated', 'Channel', id, { name: c.name, locationId: c.locationId }, dto);
    const { credentialsEnc: _x, ...safe } = updated;
    return safe;
  }

  async remove(id: string) {
    const c = await this.channel(id);
    if (c.type === 'WEBCHAT') throw new BadRequestException('El chat web no se puede eliminar');
    await this.disconnect(id, true);
    await this.prisma.db.channel.update({ where: { id }, data: { deletedAt: new Date(), credentialsEnc: null } });
    await this.audit.log('whatsapp.channel_deleted', 'Channel', id);
  }

  /** Procesa eventos firmados de wa-gateway (estado, QR, mensajes entrantes, acuses). */
  async handleGatewayEvent(evt: GatewayEvent) {
    return runAsMerchant(evt.merchantId, async () => {
      const channel = await this.prisma.db.channel.findFirst({ where: { id: evt.channelId, provider: 'BAILEYS', deletedAt: null } });
      if (!channel) return;
      if (evt.type === 'status') {
        await this.prisma.db.channel.update({
          where: { id: channel.id },
          data: { status: evt.status, phoneNumber: evt.phone ?? channel.phoneNumber, lastError: evt.error?.slice(0, 200) ?? null },
        });
        this.events.emit('channel.status', { merchantId: evt.merchantId, channelId: channel.id, status: evt.status });
      } else if (evt.type === 'inbound') {
        // Adjunto (foto, sticker, audio, video o documento) en base64 dentro del sobre firmado; tope de 16 MB.
        let stored: { key: string; type: string } | null = null;
        if (evt.media?.data && evt.media.data.length <= 22 * 1024 * 1024) {
          const kind = ['IMAGE', 'STICKER', 'AUDIO', 'VIDEO', 'DOCUMENT'].includes(evt.media.kind ?? '') ? (evt.media.kind as 'IMAGE') : undefined;
          stored = await this.chat.storeInboundMedia(Buffer.from(evt.media.data, 'base64'), { kind, mime: evt.media.mime?.slice(0, 100), filename: evt.media.filename?.slice(0, 200) });
        }
        await this.chat.ingest(
          { ...channel, status: 'CONNECTED' },
          { from: evt.from, name: evt.name, text: evt.text, externalId: evt.externalId, mediaKey: stored?.key, type: stored?.type as 'IMAGE' | undefined },
        );
      } else if (evt.type === 'ack') {
        await this.prisma.db.message.updateMany({ where: { id: evt.messageId }, data: { deliveryStatus: evt.status, metaMessageId: evt.externalId ?? null, error: evt.error?.slice(0, 200) ?? null } });
      }
    });
  }

  // ───────────── Cloud API — planes Pro y Distribuidor ─────────────

  /** Embedded Signup: el comercio conecta su propio número y cuenta (Meta le factura directamente). */
  async embeddedSignup(dto: { code: string; phoneNumberId: string; wabaId: string; phoneNumber?: string; name?: string; locationId?: string }) {
    await this.plans.assertFeature('whatsappCloud');
    // Reconectar el mismo número no cuenta como número nuevo del plan.
    const existing = await this.prisma.db.channel.findFirst({ where: { externalId: dto.phoneNumberId, deletedAt: null } });
    if (!existing) await this.plans.assertLimit('whatsappNumbers');
    const { accessToken } = await this.sender.meta.exchangeCode(dto.code);
    const creds = { phoneNumberId: dto.phoneNumberId, wabaId: dto.wabaId, accessToken };
    // El comercio no escribe su número ni su nombre: se leen de Meta.
    const info = await this.sender.meta.phoneInfo(creds).catch((e) => {
      this.logger.warn(`phoneInfo: ${(e as Error).message}`);
      return {} as { displayPhoneNumber?: string; verifiedName?: string };
    });
    // Registro del número en Cloud API (obligatorio tras el Embedded Signup). PIN de verificación en dos pasos
    // generado aquí y guardado cifrado con las credenciales.
    const pin = String(randomInt(0, 1_000_000)).padStart(6, '0');
    let lastError: string | null = null;
    await this.sender.meta.registerPhone(creds, pin).catch((e) => {
      this.logger.warn(`registerPhone: ${(e as Error).message}`);
      lastError = 'Meta no terminó de activar el número. Si tiene verificación en dos pasos, desactívala en WhatsApp Manager y vuelve a tocar "Conectar con Meta".';
    });
    return this.saveCloud(
      { ...dto, accessToken, pin, lastError, phoneNumber: dto.phoneNumber ?? info.displayPhoneNumber, name: dto.name ?? (info.verifiedName ? `WhatsApp ${info.verifiedName}`.slice(0, 60) : undefined) },
      'whatsapp.cloud_embedded_signup',
    );
  }

  /** Configuración manual (token permanente de usuario del sistema). Solo propietario. */
  async manualCloud(dto: { phoneNumberId: string; wabaId: string; accessToken: string; phoneNumber?: string; name?: string; locationId?: string }) {
    await this.plans.assertFeature('whatsappCloud');
    const existing = await this.prisma.db.channel.findFirst({ where: { externalId: dto.phoneNumberId, deletedAt: null } });
    if (!existing) await this.plans.assertLimit('whatsappNumbers');
    return this.saveCloud(dto, 'whatsapp.cloud_manual');
  }

  private async saveCloud(dto: { phoneNumberId: string; wabaId: string; accessToken: string; pin?: string; lastError?: string | null; phoneNumber?: string; name?: string; locationId?: string }, action: string) {
    const taken = await this.prisma.system.channel.findFirst({ where: { externalId: dto.phoneNumberId, deletedAt: null, merchantId: { not: requireMerchantId() } } });
    if (taken) throw new ForbiddenException('Ese número ya está conectado a otro comercio');
    const credentialsEnc = this.crypto.encrypt(JSON.stringify(dto.pin ? { accessToken: dto.accessToken, pin: dto.pin } : { accessToken: dto.accessToken }));
    const existing = await this.prisma.db.channel.findFirst({ where: { externalId: dto.phoneNumberId, deletedAt: null } });
    const data = {
      type: 'WHATSAPP',
      provider: 'CLOUD',
      name: dto.name ?? `WhatsApp ${dto.phoneNumber ?? ''}`.trim(),
      externalId: dto.phoneNumberId,
      wabaId: dto.wabaId,
      phoneNumber: dto.phoneNumber ?? null,
      locationId: dto.locationId ?? null,
      credentialsEnc,
      status: 'CONNECTED',
      lastError: dto.lastError ?? null,
    };
    const c = existing
      ? await this.prisma.db.channel.update({ where: { id: existing.id }, data })
      : await this.prisma.db.channel.create({ data: data as never });
    await this.sender.meta.subscribeApp(this.sender.cloudCreds(c)).catch((e) => this.logger.warn(`subscribeApp: ${(e as Error).message}`));
    // Si este número ya estuvo conectado (canal eliminado), sus chats pasan al canal nuevo.
    const old = await this.prisma.db.channel.findMany({ where: { externalId: dto.phoneNumberId, deletedAt: { not: null }, id: { not: c.id } }, select: { id: true } });
    const moved = old.length ? (await this.prisma.db.conversation.updateMany({ where: { channelId: { in: old.map((o) => o.id) } }, data: { channelId: c.id } })).count : 0;
    await this.audit.log(action, 'Channel', c.id, null, { phoneNumberId: dto.phoneNumberId, wabaId: dto.wabaId, conversationsMoved: moved });
    const { credentialsEnc: _x, ...safe } = c;
    return safe;
  }

  // ───────────── Plantillas ─────────────

  templates() {
    return this.prisma.db.template.findMany({ where: { deletedAt: null }, orderBy: { createdAt: 'desc' } });
  }

  async createTemplate(dto: { name: string; category: string; language?: string; body: string; buttons?: unknown[]; channelId?: string }) {
    await this.plans.assertFeature('whatsappCloud');
    const variables = [...dto.body.matchAll(/\{\{(\d+)\}\}/g)].map((m) => m[1]);
    const unique = [...new Set(variables)];
    if (unique.some((v, i) => Number(v) !== i + 1)) throw new BadRequestException('Las variables deben ser {{1}}, {{2}}, … en orden');
    const t = await this.prisma.db.template.create({
      data: { name: dto.name, category: dto.category, language: dto.language ?? 'es', body: dto.body, buttons: (dto.buttons ?? []) as never, variables: unique, channelId: dto.channelId ?? null, status: 'DRAFT' } as never,
    });
    return t;
  }

  async submitTemplate(id: string) {
    const t = await this.prisma.db.template.findFirst({ where: { id, deletedAt: null } });
    if (!t) throw new NotFoundException('Plantilla no encontrada');
    const channel = await this.prisma.db.channel.findFirst({ where: { provider: 'CLOUD', deletedAt: null, ...(t.channelId ? { id: t.channelId } : {}) } });
    if (!channel) throw new BadRequestException('Conecta primero un número de WhatsApp Cloud API');
    const r = await this.sender.meta.createTemplate(this.sender.cloudCreds(channel), { name: t.name, category: t.category, language: t.language, body: t.body, buttons: t.buttons as unknown[] });
    const updated = await this.prisma.db.template.update({ where: { id }, data: { metaTemplateId: r.id, status: r.status, channelId: channel.id, rejectionReason: r.status === 'REJECTED' ? 'Rechazada por la revisión de Meta' : null } });
    await this.audit.log('whatsapp.template_submitted', 'Template', id, null, { status: r.status });
    return updated;
  }

  async syncTemplate(id: string) {
    const t = await this.prisma.db.template.findFirst({ where: { id, deletedAt: null } });
    if (!t?.metaTemplateId || !t.channelId) throw new BadRequestException('La plantilla no se ha enviado a Meta');
    const channel = await this.channel(t.channelId);
    const s = await this.sender.meta.templateStatus(this.sender.cloudCreds(channel), t.metaTemplateId);
    return this.prisma.db.template.update({ where: { id }, data: { status: s.status, rejectionReason: s.reason ?? null } });
  }

  async deleteTemplate(id: string) {
    await this.prisma.db.template.updateMany({ where: { id }, data: { deletedAt: new Date(), name: `deleted-${id}` } });
  }
}
