import sharp from 'sharp';
import { BadRequestException, ForbiddenException, HttpException, Inject, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { Prisma, type Channel, type Conversation } from '@prisma/client';
import { normalizeColombianPhone, renderTemplate, type BotAction } from '@vendeya/shared';
import { AuditService } from '../audit/audit.service';
import { ctx, requireMerchantId } from '../common/context';
import { EventBus } from '../common/events';
import { allowedLocations } from '../common/location-scope';
import { pageArgs, paged } from '../common/pagination';
import { RedisService } from '../common/redis.service';
import { PlansService } from '../plans/plans.service';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { detectType, processImage } from '../storage/images';
import { randomUUID } from 'node:crypto';
import { ChannelSenderService, OutboundContent } from './channel-sender.service';
import { BOT_HANDLER, BotHandler, BotReplyOut, InboundMessage } from './chat.types';
import { WaUsageService } from '../whatsapp/wa-usage.service';
import { QUEUES, QueueService } from '../common/queues';
import { MetaApiError } from '../whatsapp/meta.port';
import { classifyInbound, prepareAgentMedia, type InboundHint, type InboundKind } from './chat-media';
import { env } from '../config/env';

export type ConversationFilters = {
  channelId?: string;
  locationId?: string;
  status?: string;
  assigned?: 'me' | 'unassigned';
  mode?: 'bot' | 'human';
  tag?: string;
  unread?: boolean;
  q?: string;
  page?: number;
  pageSize?: number;
};

const OPT_OUT = /^\s*(salir|stop|baja|no\s+mas|cancelar\s+suscripcion)\s*[.!]*\s*$/i;

@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly sender: ChannelSenderService,
    private readonly events: EventBus,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly plans: PlansService,
    private readonly redis: RedisService,
    private readonly usage: WaUsageService,
    private readonly queues: QueueService,
    @Optional() @Inject(BOT_HANDLER) private readonly bot?: BotHandler,
  ) {}

  /** Filtro de visibilidad: comercio (automático) + sedes asignadas al agente. */
  private visibility(): Prisma.ConversationWhereInput {
    const allowed = allowedLocations();
    return allowed ? { OR: [{ locationId: null }, { locationId: { in: allowed } }] } : {};
  }

  async getVisible(id: string) {
    const c = await this.prisma.db.conversation.findFirst({ where: { id, ...this.visibility() } });
    if (!c) throw new NotFoundException('Conversación no encontrada');
    return c;
  }

  private notify(conv: { id: string }, messageId?: string, direction?: string) {
    const merchantId = requireMerchantId();
    if (messageId) this.events.emit('message.created', { merchantId, conversationId: conv.id, messageId, direction: direction ?? 'OUT' });
    this.events.emit('conversation.updated', { merchantId, conversationId: conv.id });
  }

  // ───────────── Entrada ─────────────

  /** Mensaje entrante (WhatsApp o chat web): registra, enruta al bot o al humano. */
  /**
   * Mensaje entrante. Candado por conversación (canal + contacto): si un cliente manda varios
   * mensajes seguidos, se procesan uno tras otro y en orden, aunque los workers trabajen en paralelo
   * con otros clientes.
   */
  async ingest(channel: Channel, msg: InboundMessage) {
    return this.redis.withLock(`lock:chat-in:${channel.id}:${msg.from}`, () => this.ingestNow(channel, msg));
  }

  private async ingestNow(channel: Channel, msg: InboundMessage) {
    const merchantId = requireMerchantId();
    if (msg.externalId) {
      const dup = await this.prisma.db.message.findFirst({ where: { metaMessageId: msg.externalId }, select: { id: true } });
      if (dup) return null; // idempotencia (reintentos de Meta / gateway)
    }
    const now = new Date();
    const isWeb = channel.type === 'WEBCHAT';
    const phone = isWeb ? null : normalizeColombianPhone(msg.from) ?? msg.from;
    let conv = isWeb
      ? await this.prisma.db.conversation.findFirst({ where: { id: msg.from } })
      : await this.prisma.db.conversation.findFirst({ where: { channelId: channel.id, contactPhone: phone }, orderBy: { createdAt: 'desc' } });
    const customer = phone ? await this.prisma.db.customer.findFirst({ where: { phone, deletedAt: null }, select: { id: true, name: true } }) : null;
    if (!conv) {
      if (isWeb) throw new NotFoundException('Sesión de chat no encontrada');
      conv = await this.prisma.db.conversation.create({
        data: {
          channelId: channel.id,
          contactPhone: phone,
          contactName: msg.name?.slice(0, 80) ?? customer?.name ?? null,
          customerId: customer?.id ?? null,
          locationId: channel.locationId,
          referral: (msg.referral as Prisma.InputJsonValue) ?? undefined,
          botActive: true,
        } as never,
      });
      if (msg.referral) await this.usage.record(channel.id, 'referral').catch(() => undefined);
    }
    const reopened = conv.status === 'RESOLVED';
    const message = await this.prisma.db.message.create({
      data: {
        conversationId: conv.id,
        direction: 'IN',
        type: msg.type ?? 'TEXT',
        content: msg.text.slice(0, 4096),
        mediaKey: msg.mediaKey ?? null,
        senderType: 'CUSTOMER',
        metaMessageId: msg.externalId ?? null,
        deliveryStatus: 'RECEIVED',
      } as never,
    });
    conv = await this.prisma.db.conversation.update({
      where: { id: conv.id },
      data: {
        lastMessageAt: now,
        lastInboundAt: now,
        unreadCount: { increment: 1 },
        windowExpiresAt: channel.provider === 'CLOUD' ? new Date(now.getTime() + 24 * 3600_000) : conv.windowExpiresAt,
        status: reopened ? 'OPEN' : conv.status,
        ...(reopened ? { resolvedBy: null, botActive: true, assignedToId: null } : {}),
        ...(customer && !conv.customerId ? { customerId: customer.id } : {}),
      },
    });
    this.notify(conv, message.id, 'IN');
    if (conv.customerId) {
      // Atribución de respuestas a campañas (ventana de 7 días).
      await this.prisma.db.campaignRecipient.updateMany({ where: { customerId: conv.customerId, repliedAt: null, sentAt: { gte: new Date(now.getTime() - 7 * 86_400_000) } }, data: { repliedAt: now } });
    }

    // Palabra de baja: actualiza el consentimiento de marketing automáticamente.
    if (OPT_OUT.test(msg.text) && conv.customerId) {
      await this.prisma.db.consent.create({
        data: { customerId: conv.customerId, type: 'MARKETING', granted: false, source: 'OPT_OUT', text: `El titular escribió "${msg.text.trim().slice(0, 20)}" para darse de baja.` } as never,
      });
      await this.prisma.db.campaignRecipient.updateMany({ where: { customerId: conv.customerId, status: { in: ['SENT', 'DELIVERED', 'READ'] } }, data: { status: 'OPTED_OUT' } });
      await this.reply(conv.id, { text: 'Listo, no te enviaremos más mensajes promocionales. Si necesitas algo, escríbenos cuando quieras. 🙌' }, 'BOT');
      return { conversationId: conv.id, messageId: message.id };
    }

    if (conv.botActive && this.bot && (await this.plans.hasFeature('bot', merchantId))) {
      const replies = await this.bot
        .handle({
          merchantId,
          conversationId: conv.id,
          channelType: channel.type,
          provider: channel.provider,
          text: msg.interactiveId ?? msg.text,
          mediaKey: msg.mediaKey,
          mediaType: msg.type,
          contactName: conv.contactName,
          contactPhone: conv.contactPhone,
        })
        .catch((e) => {
          this.logger.warn(`Bot falló: ${(e as Error).message}`);
          return [{ text: 'Tuvimos un inconveniente. Un asesor te atenderá en breve.', handoff: true }] as BotReplyOut[];
        });
      for (const r of replies) {
        if (r.imageKey) await this.sendImage(conv.id, r.imageKey).catch((e) => this.logger.warn(`Foto del bot no enviada: ${(e as Error).message}`));
        await this.reply(conv.id, { text: r.text, actions: r.actions }, 'BOT').catch((e) => this.logger.warn(`Respuesta del bot no enviada: ${(e as Error).message}`));
        if (r.handoff) await this.handoff(conv.id, 'El cliente pidió hablar con un asesor', false);
      }
    } else if (!conv.assignedToId) {
      await this.autoAssign(conv);
    }
    return { conversationId: conv.id, messageId: message.id };
  }

  // ───────────── Salida ─────────────

  /**
   * Canal por el que se responde un chat. Si el comercio eliminó ese canal y volvió a conectar el mismo
   * número (canal nuevo), el chat se pasa al canal activo; si no hay, explica cómo reconectarlo.
   */
  private async channelFor(conv: Conversation): Promise<Channel> {
    const ch = await this.prisma.db.channel.findFirstOrThrow({ where: { id: conv.channelId } });
    if (!ch.deletedAt) return ch;
    const active = ch.externalId ? await this.prisma.db.channel.findFirst({ where: { type: ch.type, externalId: ch.externalId, deletedAt: null } }) : null;
    if (!active) throw new BadRequestException('El número de este chat fue eliminado. Vuelve a conectarlo en Configuración → WhatsApp para poder responder.');
    await this.prisma.db.conversation.update({ where: { id: conv.id }, data: { channelId: active.id } });
    conv.channelId = active.id;
    return active;
  }

  /** Respuesta del bot o de un agente por el canal de la conversación. */
  async reply(conversationId: string, content: { text: string; actions?: BotAction[] }, senderType: 'BOT' | 'AGENT' | 'SYSTEM') {
    const conv = await this.prisma.db.conversation.findFirstOrThrow({ where: { id: conversationId } });
    const channel = await this.channelFor(conv);
    return this.send(conv, channel, { kind: 'text', text: content.text, actions: content.actions }, senderType);
  }

  /** Foto de producto: se convierte a JPEG (WhatsApp no acepta WebP en imágenes) y se envía por el canal. */
  async sendImage(conversationId: string, mediaKey: string, caption?: string) {
    const conv = await this.prisma.db.conversation.findFirstOrThrow({ where: { id: conversationId } });
    const channel = await this.channelFor(conv);
    if (channel.type === 'WEBCHAT') return null;
    const raw = await this.storage.get(mediaKey);
    if (!raw) return null;
    const image = await sharp(raw, { limitInputPixels: 40_000_000 }).rotate().resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' }).jpeg({ quality: 80, mozjpeg: true }).toBuffer();
    return this.send(conv, channel, { kind: 'image', image, mime: 'image/jpeg', caption, mediaKey }, 'BOT');
  }

  /** Texto guardado en el historial para un documento: "📄 archivo.pdf" y, debajo, el pie. */
  static documentContent(filename: string, caption?: string) {
    return `📄 ${filename}${caption ? `\n${caption}` : ''}`.slice(0, 4096);
  }

  static parseDocumentContent(content: string): { filename: string; caption?: string } {
    const [first, ...rest] = content.split('\n');
    const filename = first.replace(/^📄\s*/u, '').trim() || 'documento.pdf';
    const caption = rest.join('\n').trim();
    return { filename, caption: caption || undefined };
  }

  /**
   * Documento PDF que genera VendeYa (cotización, recibo) y un asesor envía al cliente por WhatsApp.
   * Queda en el historial como DOCUMENT con su archivo privado. Respeta la ventana de 24 h de Cloud API
   * y la regla del QR (solo a quien escribió primero): los errores se devuelven tal cual (WINDOW_CLOSED).
   */
  async sendDocument(conversationId: string, pdf: Buffer, filename: string, caption?: string) {
    const conv = await this.getVisible(conversationId);
    const channel = await this.channelFor(conv);
    if (channel.type !== 'WHATSAPP') throw new BadRequestException('Los documentos se envían solo por WhatsApp.');
    if (pdf.subarray(0, 5).toString('latin1') !== '%PDF-') throw new BadRequestException('El archivo no es un PDF válido');
    if (pdf.length > 10 * 1024 * 1024) throw new BadRequestException('El PDF es muy grande para WhatsApp (máx. 10 MB)');
    const safeName = filename.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9._ -]/g, '').slice(0, 80) || 'documento.pdf';
    const key = `m/${requireMerchantId()}/chat/out/${randomUUID()}.pdf`;
    await this.storage.put(key, pdf, 'application/pdf');
    const cap = caption?.trim().slice(0, 1024) || undefined;
    return this.send(conv, channel, { kind: 'document', document: pdf, mime: 'application/pdf', filename: safeName, caption: cap, mediaKey: key }, 'AGENT');
  }

  private async send(conv: Conversation, channel: Channel, content: OutboundContent, senderType: 'BOT' | 'AGENT' | 'SYSTEM', replyToId?: string) {
    // Asesores por Cloud API: el mensaje aparece al instante y se entrega por cola con reintentos
    // (si Meta frena por velocidad, se reintenta solo). Las validaciones se hacen antes de encolar.
    const queued = senderType === 'AGENT' && content.kind !== 'template' && channel.type === 'WHATSAPP' && channel.provider === 'CLOUD' && env().NODE_ENV !== 'test';
    if (queued) {
      if (!conv.contactPhone) throw new BadRequestException('La conversación no tiene número de contacto');
      if (!this.sender.windowOpen(conv)) throw new ForbiddenException({ message: 'La ventana de 24 horas está cerrada: usa una plantilla aprobada', code: 'WINDOW_CLOSED' });
      this.sender.cloudCreds(channel); // lanza si el canal no tiene credenciales
    }
    // Documento: el contenido guardado es el nombre del archivo (y el pie, si lo hay) para poder reenviarlo.
    const text = content.kind === 'text' ? content.text : content.kind === 'image' ? content.caption || '[Imagen]' : content.kind === 'audio' ? '[Audio]' : content.kind === 'document' ? ChatService.documentContent(content.filename, content.caption) : `📄 Plantilla: ${content.template.name}`;
    const msg = await this.prisma.db.message.create({
      data: {
        conversationId: conv.id,
        direction: 'OUT',
        type: content.kind === 'template' ? 'TEMPLATE' : content.kind === 'image' ? 'IMAGE' : content.kind === 'audio' ? 'AUDIO' : content.kind === 'document' ? 'DOCUMENT' : content.kind === 'text' && content.actions?.length ? 'INTERACTIVE' : 'TEXT',
        content: content.kind === 'text' ? ChannelSenderService.plain(content.text, content.actions).slice(0, 4096) : text,
        mediaKey: content.kind === 'image' || content.kind === 'audio' || content.kind === 'document' ? content.mediaKey : undefined,
        interactive: content.kind === 'text' && content.actions?.length ? (content.actions as unknown as Prisma.InputJsonValue) : undefined,
        replyToId: replyToId ?? undefined,
        senderType,
        senderUserId: senderType === 'AGENT' ? ctx().userId ?? null : null,
        deliveryStatus: 'QUEUED',
      } as never,
    });
    if (queued) {
      await this.enqueueOutbound(msg.id);
      await this.touchAfterSend(conv, senderType);
      this.notify(conv, msg.id, 'OUT');
      return this.prisma.db.message.findFirstOrThrow({ where: { id: msg.id } });
    }
    try {
      const r = await this.sender.deliver(channel, conv, content, { messageId: msg.id });
      await this.prisma.db.message.update({ where: { id: msg.id }, data: { deliveryStatus: r.status, metaMessageId: r.externalId } });
    } catch (e) {
      await this.prisma.db.message.update({ where: { id: msg.id }, data: { deliveryStatus: 'FAILED', error: (e as Error).message.slice(0, 300) } });
      throw e;
    }
    await this.touchAfterSend(conv, senderType);
    this.notify(conv, msg.id, 'OUT');
    return this.prisma.db.message.findFirstOrThrow({ where: { id: msg.id } });
  }

  private async touchAfterSend(conv: Conversation, senderType: 'BOT' | 'AGENT' | 'SYSTEM') {
    const now = new Date();
    await this.prisma.db.conversation.update({
      where: { id: conv.id },
      data: { lastMessageAt: now, ...(senderType === 'AGENT' && !conv.firstResponseAt ? { firstResponseAt: now } : {}), ...(senderType === 'BOT' && !conv.firstResponseAt ? { firstResponseAt: now } : {}) },
    });
  }

  /**
   * Trabajo de la cola chat-outbound (dentro del contexto del comercio). Entrega el mensaje del asesor
   * por Cloud API; si Meta frena o falla temporalmente, relanza para que BullMQ reintente con espera
   * creciente. En el último intento, o con un error definitivo, lo marca como fallido.
   */
  async processOutbound(messageId: string, attempt: number, maxAttempts: number) {
    const msg = await this.prisma.db.message.findFirst({ where: { id: messageId } });
    if (!msg || msg.deliveryStatus !== 'QUEUED') return; // ya enviado o cancelado
    const conv = await this.prisma.db.conversation.findFirstOrThrow({ where: { id: msg.conversationId } });
    const channel = await this.channelFor(conv);
    try {
      const r = await this.sender.deliver(channel, conv, await this.contentOf(msg), { messageId: msg.id });
      await this.prisma.db.message.update({ where: { id: msg.id }, data: { deliveryStatus: r.status, metaMessageId: r.externalId, error: null } });
    } catch (e) {
      const retry = (e instanceof MetaApiError ? e.retryable : !(e instanceof HttpException)) && attempt + 1 < maxAttempts;
      if (retry) {
        this.logger.warn(`Envío ${msg.id} se reintentará (${attempt + 1}/${maxAttempts}): ${(e as Error).message}`);
        throw e;
      }
      await this.prisma.db.message.update({ where: { id: msg.id }, data: { deliveryStatus: 'FAILED', error: (e as Error).message.slice(0, 300) } });
    }
    this.notify(conv, msg.id, 'OUT');
  }

  private enqueueOutbound(messageId: string) {
    // jobId único por intento (un reenvío crea un trabajo nuevo; BullMQ ignora ids repetidos).
    return this.queues.add(QUEUES.chatOutbound, 'send', { merchantId: requireMerchantId(), messageId }, { jobId: `${messageId}-${Date.now()}`, attempts: 6, backoff: { type: 'exponential', delay: 1500 } });
  }

  /** Reconstruye lo que se envía a partir del mensaje guardado (texto, botones, foto o audio). */
  /** Datos del mensaje citado para WhatsApp (id externo, si es nuestro y su texto). */
  private async replyTarget(messageId: string) {
    const t = await this.prisma.db.message.findFirst({ where: { id: messageId }, select: { metaMessageId: true, direction: true, content: true } });
    return t?.metaMessageId ? { externalId: t.metaMessageId, fromMe: t.direction === 'OUT', text: t.content.slice(0, 200) } : undefined;
  }

  private async contentOf(msg: { type: string; content: string; mediaKey: string | null; interactive: unknown; replyToId?: string | null }): Promise<OutboundContent> {
    if (msg.type === 'DOCUMENT' && msg.mediaKey) {
      const data = await this.storage.get(msg.mediaKey);
      if (!data) throw new BadRequestException('El archivo de este mensaje ya no está disponible');
      const { filename, caption } = ChatService.parseDocumentContent(msg.content);
      return { kind: 'document', document: data, mime: 'application/pdf', filename, caption, mediaKey: msg.mediaKey };
    }
    if ((msg.type === 'IMAGE' || msg.type === 'AUDIO') && msg.mediaKey) {
      const data = await this.storage.get(msg.mediaKey);
      if (!data) throw new BadRequestException('El archivo de este mensaje ya no está disponible');
      if (msg.type === 'IMAGE') return { kind: 'image', image: data, mime: 'image/jpeg', caption: msg.content && msg.content !== '[Imagen]' ? msg.content : undefined, mediaKey: msg.mediaKey };
      const ogg = msg.mediaKey.endsWith('.ogg');
      const mime = ogg ? 'audio/ogg' : msg.mediaKey.endsWith('.mp3') ? 'audio/mpeg' : msg.mediaKey.endsWith('.amr') ? 'audio/amr' : msg.mediaKey.endsWith('.aac') ? 'audio/aac' : 'audio/mp4';
      return { kind: 'audio', audio: data, mime, voice: ogg, mediaKey: msg.mediaKey };
    }
    const actions = Array.isArray(msg.interactive) ? (msg.interactive as BotAction[]) : undefined;
    const replyTo = msg.replyToId ? await this.replyTarget(msg.replyToId) : undefined;
    // Con botones se guarda el texto con las opciones numeradas al final; se quitan para reenviar con botones.
    let text = msg.content;
    if (actions?.length) {
      const cut = msg.content.lastIndexOf('\n\n');
      const candidate = cut > 0 ? msg.content.slice(0, cut) : msg.content;
      if (ChannelSenderService.plain(candidate, actions) === msg.content) text = candidate;
    }
    return { kind: 'text', text, actions, replyTo };
  }

  /**
   * Foto o audio que envía un asesor (WhatsApp por QR o Cloud API). Se valida por su firma, la foto
   * pasa a JPEG y el audio a nota de voz OGG/Opus; queda guardado para verlo en el Chat Center.
   */
  async sendAgentMedia(conversationId: string, file: Buffer, caption?: string) {
    const conv = await this.getVisible(conversationId);
    const channel = await this.channelFor(conv);
    if (channel.type !== 'WHATSAPP') throw new BadRequestException('Las fotos y audios se envían solo por WhatsApp.');
    const media = await prepareAgentMedia(file);
    const key = `m/${requireMerchantId()}/chat/out/${randomUUID()}.${media.ext}`;
    await this.storage.put(key, media.data, media.mime);
    if (conv.botActive || !conv.assignedToId) {
      await this.prisma.db.conversation.update({ where: { id: conv.id }, data: { botActive: false, assignedToId: conv.assignedToId ?? ctx().userId } });
    }
    await this.prisma.db.conversation.update({ where: { id: conv.id }, data: { unreadCount: 0 } });
    const cap = caption?.trim().slice(0, 1024) || undefined;
    const content: OutboundContent = media.kind === 'image' ? { kind: 'image', image: media.data, mime: media.mime, caption: cap, mediaKey: key } : { kind: 'audio', audio: media.data, mime: media.mime, voice: media.voice, mediaKey: key };
    return this.send({ ...conv, botActive: false }, channel, content, 'AGENT');
  }

  /** Reenvía un mensaje que falló (texto, botones, foto o audio). */
  async retryMessage(conversationId: string, messageId: string) {
    const conv = await this.getVisible(conversationId);
    const msg = await this.prisma.db.message.findFirst({ where: { id: messageId, conversationId: conv.id } });
    if (!msg || msg.direction !== 'OUT') throw new NotFoundException('Mensaje no encontrado');
    if (msg.deliveryStatus !== 'FAILED') throw new BadRequestException('Este mensaje no tiene error: no hace falta reenviarlo.');
    if (!['TEXT', 'INTERACTIVE', 'IMAGE', 'AUDIO', 'DOCUMENT'].includes(msg.type)) throw new BadRequestException('Este tipo de mensaje no se puede reenviar. Escríbelo de nuevo.');
    const channel = await this.channelFor(conv);
    if (channel.type === 'WHATSAPP' && channel.provider === 'CLOUD') {
      if (!this.sender.windowOpen(conv)) throw new ForbiddenException({ message: 'Pasaron más de 24 horas desde el último mensaje del cliente: usa una plantilla aprobada', code: 'WINDOW_CLOSED' });
      this.sender.cloudCreds(channel);
    }
    await this.prisma.db.message.update({ where: { id: msg.id }, data: { deliveryStatus: 'QUEUED', error: null } });
    await this.audit.log('chat.message_retry', 'Message', msg.id, null, { conversationId: conv.id });
    if (channel.type === 'WHATSAPP' && channel.provider === 'CLOUD' && env().NODE_ENV !== 'test') {
      await this.enqueueOutbound(msg.id);
    } else {
      try {
        const r = await this.sender.deliver(channel, conv, await this.contentOf(msg), { messageId: msg.id });
        await this.prisma.db.message.update({ where: { id: msg.id }, data: { deliveryStatus: r.status, metaMessageId: r.externalId } });
      } catch (e) {
        await this.prisma.db.message.update({ where: { id: msg.id }, data: { deliveryStatus: 'FAILED', error: (e as Error).message.slice(0, 300) } });
        this.notify(conv, msg.id, 'OUT');
        throw e;
      }
    }
    this.notify(conv, msg.id, 'OUT');
    return this.prisma.db.message.findFirstOrThrow({ where: { id: msg.id } });
  }

  async sendAgentMessage(conversationId: string, text: string, replyToId?: string) {
    const conv = await this.getVisible(conversationId);
    const channel = await this.channelFor(conv);
    // El agente toma el control: el bot se pausa en esta conversación.
    if (conv.botActive || !conv.assignedToId) {
      await this.prisma.db.conversation.update({ where: { id: conv.id }, data: { botActive: false, assignedToId: conv.assignedToId ?? ctx().userId } });
    }
    const merchant = await this.prisma.db.merchant.findFirstOrThrow({ select: { name: true } });
    const rendered = renderTemplate(text, { nombre: conv.contactName ?? '', comercio: merchant.name });
    await this.prisma.db.conversation.update({ where: { id: conv.id }, data: { unreadCount: 0 } });
    // Responder (citar) un mensaje de esta misma conversación.
    let replyTo: { externalId: string; fromMe: boolean; text: string } | undefined;
    if (replyToId) {
      const target = await this.prisma.db.message.findFirst({ where: { id: replyToId, conversationId: conv.id, direction: { in: ['IN', 'OUT'] } }, select: { id: true } });
      if (!target) throw new BadRequestException('El mensaje que quieres responder no está en esta conversación');
      replyTo = await this.replyTarget(target.id);
    }
    return this.send({ ...conv, botActive: false }, channel, { kind: 'text', text: rendered, replyTo }, 'AGENT', replyToId);
  }

  /** Plantilla aprobada (Cloud API) — única opción con la ventana de 24 h cerrada. */
  async sendTemplate(conversationId: string, templateId: string, variables: string[]) {
    const conv = await this.getVisible(conversationId);
    const channel = await this.channelFor(conv);
    if (channel.provider !== 'CLOUD') throw new ForbiddenException('Las plantillas solo están disponibles con WhatsApp Cloud API');
    const t = await this.prisma.db.template.findFirst({ where: { id: templateId, status: 'APPROVED', deletedAt: null } });
    if (!t) throw new BadRequestException('Plantilla no aprobada');
    if (variables.length !== t.variables.length) throw new BadRequestException(`La plantilla requiere ${t.variables.length} variables`);
    return this.send(conv, channel, { kind: 'template', template: { name: t.name, language: t.language, category: t.category, variables } }, 'AGENT');
  }

  async addNote(conversationId: string, text: string) {
    const conv = await this.getVisible(conversationId);
    const msg = await this.prisma.db.message.create({
      data: { conversationId: conv.id, direction: 'NOTE', type: 'TEXT', content: text.slice(0, 2000), senderType: 'AGENT', senderUserId: ctx().userId, deliveryStatus: 'INTERNAL' } as never,
    });
    this.notify(conv, msg.id, 'NOTE');
    return msg;
  }

  // ───────────── Gestión ─────────────

  async list(f: ConversationFilters) {
    const { skip, take, page, pageSize } = pageArgs(f);
    const where: Prisma.ConversationWhereInput = {
      AND: [
        this.visibility(),
        f.channelId ? { channelId: f.channelId } : {},
        f.locationId ? { locationId: f.locationId } : {},
        f.status ? { status: f.status } : {},
        f.assigned === 'me' ? { assignedToId: ctx().userId } : f.assigned === 'unassigned' ? { assignedToId: null } : {},
        f.mode === 'bot' ? { botActive: true } : f.mode === 'human' ? { botActive: false } : {},
        f.tag ? { tags: { has: f.tag } } : {},
        f.unread ? { unreadCount: { gt: 0 } } : {},
        f.q
          ? { OR: [{ contactName: { contains: f.q, mode: 'insensitive' } }, { contactPhone: { contains: f.q.replace(/\D/g, '') || '___' } }] }
          : {},
      ],
    };
    const [rows, total] = await Promise.all([
      this.prisma.db.conversation.findMany({
        where,
        skip,
        take,
        orderBy: { lastMessageAt: 'desc' },
        select: {
          id: true,
          channelId: true,
          contactName: true,
          contactPhone: true,
          customerId: true,
          status: true,
          assignedToId: true,
          botActive: true,
          windowExpiresAt: true,
          lastMessageAt: true,
          lastInboundAt: true,
          firstResponseAt: true,
          createdAt: true,
          unreadCount: true,
          tags: true,
          locationId: true,
          referral: true,
          messages: { orderBy: { createdAt: 'desc' }, take: 1, select: { content: true, direction: true, senderType: true, createdAt: true } },
        },
      }),
      this.prisma.db.conversation.count({ where }),
    ]);
    const merchant = await this.prisma.db.merchant.findFirstOrThrow({ select: { settings: true } });
    const slaMinutes = Number((merchant.settings as { slaMinutes?: number }).slaMinutes ?? 15);
    return paged(
      rows.map(({ messages, ...c }) => ({ ...c, lastMessage: messages[0] ?? null, sla: this.sla(c, slaMinutes) })),
      total,
      page,
      pageSize,
    );
  }

  /** SLA de primera respuesta: verde / amarillo / rojo. */
  sla(c: { lastInboundAt: Date | null; firstResponseAt: Date | null; createdAt: Date; status: string }, slaMinutes: number) {
    if (!c.lastInboundAt || c.status === 'RESOLVED') return { state: 'none' as const, minutes: 0 };
    const end = c.firstResponseAt ?? new Date();
    const minutes = Math.round((end.getTime() - c.createdAt.getTime()) / 60_000);
    const state = c.firstResponseAt ? (minutes <= slaMinutes ? 'ok' : 'late') : minutes <= slaMinutes / 2 ? 'ok' : minutes <= slaMinutes ? 'warning' : 'breached';
    return { state, minutes };
  }

  async messages(conversationId: string, q: { before?: Date; limit?: number }) {
    await this.getVisible(conversationId);
    const rows = await this.prisma.db.message.findMany({
      where: { conversationId, ...(q.before ? { createdAt: { lt: q.before } } : {}) },
      orderBy: { createdAt: 'desc' },
      take: Math.min(q.limit ?? 50, 100),
    });
    return rows.reverse().map((m) => ({ ...m, hasMedia: !!m.mediaKey, mediaKey: undefined }));
  }

  async markRead(conversationId: string) {
    const c = await this.getVisible(conversationId);
    await this.prisma.db.conversation.update({ where: { id: c.id }, data: { unreadCount: 0 } });
    this.notify(c);
  }

  /**
   * Guarda un adjunto ENTRANTE (comprobante, foto, PDF) recibido por WhatsApp. Las imágenes se
   * re-procesan con sharp (sin metadatos, a WebP) y los PDF se validan por magic bytes; cualquier otro
   * tipo se descarta. Se guarda en almacenamiento privado; el panel lo ve con URL firmada.
   */
  /**
   * Adjunto que envía un cliente (foto, sticker, audio, video o documento), validado por su firma.
   * Fotos y stickers se guardan en WebP; el resto tal cual (máx. 16 MB). null si no se acepta.
   */
  async storeInboundMedia(buf: Buffer, hint: InboundHint = {}): Promise<{ key: string; type: InboundKind; filename?: string } | null> {
    const merchantId = requireMerchantId();
    try {
      const c = classifyInbound(buf, hint);
      if (!c) return null;
      const data = c.needsImage ? (await processImage(buf, c.type === 'STICKER' ? 512 : 1600)).main : buf;
      const key = `m/${merchantId}/chat/${randomUUID()}.${c.ext}`;
      await this.storage.put(key, data, c.mime);
      return { key, type: c.type, filename: c.filename };
    } catch (e) {
      this.logger.warn(`Adjunto entrante descartado: ${(e as Error).message}`);
      return null;
    }
  }

  /** Adjuntos con URL firmada de corta duración. */
  async attachmentUrl(conversationId: string, messageId: string) {
    await this.getVisible(conversationId);
    const m = await this.prisma.db.message.findFirst({ where: { id: messageId, conversationId }, select: { mediaKey: true } });
    if (!m?.mediaKey) throw new NotFoundException('Adjunto no encontrado');
    return { url: await this.storage.signedUrl(m.mediaKey, 'private'), expiresIn: 300 };
  }

  private async assertAssignee(userId: string, conv: Conversation) {
    const m = await this.prisma.db.membership.findFirst({ where: { userId, active: true, role: { in: ['OWNER', 'ADMIN', 'CHAT_AGENT', 'SELLER'] } } });
    if (!m) throw new BadRequestException('El usuario no puede atender conversaciones');
    if (conv.locationId && !m.allLocations && !['OWNER', 'ADMIN'].includes(m.role) && !m.locationIds.includes(conv.locationId)) {
      throw new BadRequestException('El agente no tiene acceso a la sede de esta conversación');
    }
  }

  async assign(conversationId: string, userId: string | null) {
    const conv = await this.getVisible(conversationId);
    if (userId) await this.assertAssignee(userId, conv);
    const updated = await this.prisma.db.conversation.update({ where: { id: conv.id }, data: { assignedToId: userId } });
    await this.systemNote(conv.id, userId ? 'Conversación asignada' : 'Conversación sin asignar');
    this.notify(updated);
    return updated;
  }

  /** Tomar el control (pausa el bot) o devolverlo al bot. */
  async setBot(conversationId: string, active: boolean) {
    const conv = await this.getVisible(conversationId);
    const updated = await this.prisma.db.conversation.update({
      where: { id: conv.id },
      data: { botActive: active, ...(active ? {} : { assignedToId: conv.assignedToId ?? ctx().userId }) },
    });
    if (active) await this.redis.del(`bot-session:${conv.id}`);
    await this.systemNote(conv.id, active ? 'El bot retomó la conversación' : 'Un agente tomó el control');
    this.notify(updated);
    return updated;
  }

  async setStatus(conversationId: string, status: 'OPEN' | 'PENDING' | 'RESOLVED') {
    const conv = await this.getVisible(conversationId);
    const updated = await this.prisma.db.conversation.update({
      where: { id: conv.id },
      data: { status, ...(status === 'RESOLVED' ? { resolvedBy: conv.botActive ? 'BOT' : 'HUMAN', unreadCount: 0 } : { resolvedBy: null }) },
    });
    this.notify(updated);
    return updated;
  }

  async setTags(conversationId: string, tags: string[]) {
    const conv = await this.getVisible(conversationId);
    const clean = [...new Set(tags.map((t) => t.trim().toLowerCase()).filter(Boolean))].slice(0, 20);
    const updated = await this.prisma.db.conversation.update({ where: { id: conv.id }, data: { tags: clean } });
    this.notify(updated);
    return updated;
  }

  /** Paso a humano (petición, baja confianza, reclamo): pausa el bot y asigna. */
  async handoff(conversationId: string, reason: string, notifyCustomer = true) {
    const conv = await this.prisma.db.conversation.update({ where: { id: conversationId }, data: { botActive: false, status: 'OPEN' } });
    await this.systemNote(conv.id, `Paso a humano: ${reason}`);
    if (notifyCustomer) await this.reply(conv.id, { text: 'Te comunico con un asesor 👩‍💼. Te responderemos en breve.' }, 'BOT').catch(() => undefined);
    await this.autoAssign(conv);
    this.notify(conv);
  }

  /** Asignación automática round-robin por sede (multi-agente). */
  async autoAssign(conv: Conversation) {
    const merchantId = requireMerchantId();
    const merchant = await this.prisma.db.merchant.findFirstOrThrow({ select: { settings: true } });
    if (!(merchant.settings as { autoAssignConversations?: boolean }).autoAssignConversations) return;
    if (!(await this.plans.hasFeature('multiAgent', merchantId))) return;
    const agents = await this.prisma.db.membership.findMany({
      where: { active: true, role: { in: ['CHAT_AGENT', 'SELLER', 'ADMIN'] } },
      orderBy: { createdAt: 'asc' },
      select: { userId: true, role: true, allLocations: true, locationIds: true },
    });
    const eligible = agents.filter((a) => !conv.locationId || a.allLocations || a.role === 'ADMIN' || a.locationIds.includes(conv.locationId));
    if (!eligible.length) return;
    const n = await this.redis.client.incr(`rr:${merchantId}:${conv.locationId ?? 'all'}`).catch(() => 0);
    const pick = eligible[n % eligible.length];
    await this.prisma.db.conversation.update({ where: { id: conv.id }, data: { assignedToId: pick.userId } });
  }

  private async systemNote(conversationId: string, text: string) {
    await this.prisma.db.message.create({
      data: { conversationId, direction: 'NOTE', type: 'SYSTEM', content: text, senderType: 'SYSTEM', senderUserId: ctx().userId ?? null, deliveryStatus: 'INTERNAL' } as never,
    });
  }

  // ───────────── Respuestas rápidas y etiquetas ─────────────

  quickReplies() {
    return this.prisma.db.quickReply.findMany({ where: { deletedAt: null }, orderBy: { shortcut: 'asc' } });
  }
  createQuickReply(shortcut: string, content: string) {
    return this.prisma.db.quickReply.create({ data: { shortcut, content } as never });
  }
  async updateQuickReply(id: string, data: { shortcut?: string; content?: string }) {
    const r = await this.prisma.db.quickReply.updateMany({ where: { id, deletedAt: null }, data });
    if (!r.count) throw new NotFoundException('Respuesta rápida no encontrada');
  }
  async deleteQuickReply(id: string) {
    await this.prisma.db.quickReply.updateMany({ where: { id }, data: { deletedAt: new Date(), shortcut: `deleted-${id}` } });
  }
  tags() {
    return this.prisma.db.tag.findMany({ orderBy: { name: 'asc' } });
  }
  createTag(name: string, color: string) {
    return this.prisma.db.tag.create({ data: { name: name.trim().toLowerCase(), color } as never });
  }
  async deleteTag(id: string) {
    await this.prisma.db.tag.deleteMany({ where: { id } });
  }

  // ───────────── Métricas ─────────────

  async metrics(days = 30) {
    const since = new Date(Date.now() - days * 86_400_000);
    const [byChannel, resolved, firstResponse, chatSales] = await Promise.all([
      this.prisma.db.conversation.groupBy({ by: ['channelId'], where: { createdAt: { gte: since } }, _count: { _all: true } }),
      this.prisma.db.conversation.groupBy({ by: ['resolvedBy'], where: { createdAt: { gte: since }, status: 'RESOLVED' }, _count: { _all: true } }),
      this.prisma.tx((tx) =>
        tx.$queryRaw<Array<{ avg: number | null }>>`
          SELECT AVG(EXTRACT(EPOCH FROM ("firstResponseAt" - "createdAt")) / 60)::float AS avg
          FROM "Conversation" WHERE "createdAt" >= ${since} AND "firstResponseAt" IS NOT NULL`,
      ),
      this.prisma.db.order.aggregate({
        where: { createdAt: { gte: since }, conversationId: { not: null }, status: { notIn: ['CANCELLED', 'DRAFT'] } },
        _count: { _all: true },
        _sum: { total: true },
      }),
    ]);
    const channels = await this.prisma.db.channel.findMany({ select: { id: true, name: true, type: true, provider: true } });
    return {
      days,
      byChannel: byChannel.map((b) => ({ channel: channels.find((c) => c.id === b.channelId), conversations: b._count._all })),
      resolvedByBot: resolved.find((r) => r.resolvedBy === 'BOT')?._count._all ?? 0,
      resolvedByHuman: resolved.find((r) => r.resolvedBy === 'HUMAN')?._count._all ?? 0,
      avgFirstResponseMinutes: Math.round((firstResponse[0]?.avg ?? 0) * 10) / 10,
      ordersFromChat: chatSales._count._all,
      salesFromChat: chatSales._sum.total ?? 0,
    };
  }

  /** Retención configurable: borra el contenido de mensajes más antiguos que N días. */
  async applyRetention() {
    const m = await this.prisma.db.merchant.findFirstOrThrow({ select: { settings: true } });
    const days = Number((m.settings as { conversationRetentionDays?: number }).conversationRetentionDays ?? 365);
    const before = new Date(Date.now() - days * 86_400_000);
    const r = await this.prisma.db.message.updateMany({
      where: { createdAt: { lt: before }, content: { not: '[eliminado por retención]' } },
      data: { content: '[eliminado por retención]', mediaKey: null, interactive: Prisma.DbNull },
    });
    if (r.count) await this.audit.log('chat.retention', 'Message', null, null, { purged: r.count, days });
    return r.count;
  }
}
