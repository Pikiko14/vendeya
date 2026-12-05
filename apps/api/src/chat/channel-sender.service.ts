import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import type { Channel, Conversation } from '@prisma/client';
import { formatReplyWithActions, type BotAction } from '@vendeya/shared';
import { requireMerchantId } from '../common/context';
import { CryptoService } from '../common/crypto.service';
import { QUEUES, QueueService } from '../common/queues';
import { env } from '../config/env';
import { CloudCreds, GraphMeta, MetaPort, SimulatedMeta } from '../whatsapp/meta.port';
import { WaUsageService } from '../whatsapp/wa-usage.service';

export type OutboundContent =
  | { kind: 'text'; text: string; actions?: BotAction[]; replyTo?: { externalId: string; fromMe: boolean; text: string } }
  | { kind: 'image'; image: Buffer; mime: string; caption?: string; mediaKey: string }
  | { kind: 'audio'; audio: Buffer; mime: string; voice: boolean; mediaKey: string }
  | { kind: 'document'; document: Buffer; mime: 'application/pdf'; filename: string; caption?: string; mediaKey: string }
  | { kind: 'template'; template: { name: string; language: string; category: string; variables: string[]; buttonUrlSuffix?: string } };

/**
 * Puerto de canales (ChannelPort): WhatsApp Baileys, WhatsApp Cloud API y chat web.
 * Diseñado para agregar Instagram DM y correo después.
 */
@Injectable()
export class ChannelSenderService {
  readonly meta: MetaPort;

  constructor(
    private readonly crypto: CryptoService,
    private readonly queues: QueueService,
    private readonly usage: WaUsageService,
  ) {
    this.meta = env().META_MODE === 'live' ? new GraphMeta() : new SimulatedMeta();
  }

  cloudCreds(channel: Pick<Channel, 'credentialsEnc' | 'externalId' | 'wabaId'>): CloudCreds {
    const raw = this.crypto.decrypt(channel.credentialsEnc);
    if (!raw || !channel.externalId) throw new BadRequestException('El número de WhatsApp Cloud no está configurado');
    const c = JSON.parse(raw) as { accessToken: string };
    return { phoneNumberId: channel.externalId, accessToken: c.accessToken, wabaId: channel.wabaId ?? undefined };
  }

  windowOpen(conv: Pick<Conversation, 'windowExpiresAt'>) {
    return !!conv.windowExpiresAt && conv.windowExpiresAt.getTime() > Date.now();
  }

  /** Envía por el canal de la conversación. Devuelve el id externo (si aplica). */
  async deliver(
    channel: Channel,
    conv: Conversation,
    content: OutboundContent,
    meta: { messageId: string },
  ): Promise<{ externalId: string | null; status: string }> {
    if (channel.type === 'WEBCHAT') return { externalId: null, status: 'SENT' };
    if (channel.type !== 'WHATSAPP') throw new BadRequestException('Canal no soportado');
    if (!conv.contactPhone) throw new BadRequestException('La conversación no tiene número de contacto');

    if (channel.provider === 'BAILEYS') {
      // Baileys SOLO responde a quien escribió primero: nunca inicia conversaciones ni envía masivos.
      if (!conv.lastInboundAt) throw new ForbiddenException('Con conexión por QR solo puedes responder a clientes que te escribieron primero');
      if (content.kind === 'template') throw new ForbiddenException('Las plantillas solo están disponibles con WhatsApp Cloud API');
      if (channel.status !== 'CONNECTED') throw new BadRequestException('WhatsApp (QR) no está conectado');
      await this.queues.add(
        QUEUES.gatewayCommands,
        'send',
        content.kind === 'image'
          ? { type: 'send', merchantId: requireMerchantId(), channelId: channel.id, to: conv.contactPhone, text: content.caption ?? '', actions: [], image: content.image.toString('base64'), messageId: meta.messageId }
          : content.kind === 'document'
            ? { type: 'send', merchantId: requireMerchantId(), channelId: channel.id, to: conv.contactPhone, text: content.caption ?? '', actions: [], document: content.document.toString('base64'), documentMime: content.mime, fileName: content.filename, messageId: meta.messageId }
          : content.kind === 'audio'
            ? { type: 'send', merchantId: requireMerchantId(), channelId: channel.id, to: conv.contactPhone, text: '', actions: [], audio: content.audio.toString('base64'), audioMime: content.mime, voice: content.voice, messageId: meta.messageId }
            : { type: 'send', merchantId: requireMerchantId(), channelId: channel.id, to: conv.contactPhone, text: content.text, actions: content.actions ?? [], quoted: content.replyTo, messageId: meta.messageId },
        { attempts: 2 },
        true,
      );
      return { externalId: null, status: 'QUEUED' };
    }

    // CLOUD API
    const creds = this.cloudCreds(channel);
    if (content.kind === 'template') {
      const r = await this.meta.sendTemplate(creds, conv.contactPhone, content.template);
      await this.usage.record(channel.id, content.template.category === 'MARKETING' ? 'marketing' : 'utility');
      return { externalId: r.messageId, status: 'SENT' };
    }
    if (!this.windowOpen(conv)) {
      throw new ForbiddenException({ message: 'La ventana de 24 horas está cerrada: usa una plantilla aprobada', code: 'WINDOW_CLOSED' });
    }
    if (content.kind === 'document') {
      const rd = await this.meta.sendDocument(creds, conv.contactPhone, content.document, content.mime, content.filename, content.caption);
      await this.usage.record(channel.id, 'service');
      return { externalId: rd.messageId, status: 'SENT' };
    }
    if (content.kind === 'image' || content.kind === 'audio') {
      const ri = content.kind === 'image' ? await this.meta.sendImage(creds, conv.contactPhone, content.image, content.mime, content.caption) : await this.meta.sendAudio(creds, conv.contactPhone, content.audio, content.mime);
      await this.usage.record(channel.id, 'service');
      return { externalId: ri.messageId, status: 'SENT' };
    }
    const r = content.actions?.length
      ? await this.meta.sendInteractive(creds, conv.contactPhone, content.text, content.actions)
      : await this.meta.sendText(creds, conv.contactPhone, content.text, content.replyTo?.externalId);
    await this.usage.record(channel.id, 'service');
    return { externalId: r.messageId, status: 'SENT' };
  }

  /** Texto plano equivalente (para guardar en el historial y para canales sin botones). */
  static plain(text: string, actions?: BotAction[]) {
    return formatReplyWithActions(text, actions);
  }
}
