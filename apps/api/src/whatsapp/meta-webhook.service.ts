import { Injectable, Logger } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { runAsMerchant } from '../common/context';
import { env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { ChatService } from '../chat/chat.service';
import { ChannelSenderService } from '../chat/channel-sender.service';

type MetaMessage = {
  id: string;
  from: string;
  type: string;
  text?: { body?: string };
  interactive?: { button_reply?: { id?: string; title?: string }; list_reply?: { id?: string; title?: string } };
  button?: { payload?: string; text?: string };
  image?: { id?: string; caption?: string; mime_type?: string };
  audio?: { id?: string; mime_type?: string; voice?: boolean };
  document?: { id?: string; filename?: string; caption?: string; mime_type?: string };
  video?: { id?: string; caption?: string; mime_type?: string };
  sticker?: { id?: string; mime_type?: string; animated?: boolean };
  referral?: Record<string, unknown>;
};

type MetaStatus = { id: string; status: 'sent' | 'delivered' | 'read' | 'failed'; recipient_id?: string; errors?: Array<{ title?: string }> };

type MetaChange = {
  field?: string;
  value?: {
    metadata?: { phone_number_id?: string };
    contacts?: Array<{ wa_id?: string; profile?: { name?: string } }>;
    messages?: MetaMessage[];
    statuses?: MetaStatus[];
    event?: string;
    message_template_id?: string | number;
    reason?: string;
  };
};

/** Webhook de WhatsApp Cloud API: firma X-Hub-Signature-256 + procesamiento idempotente. */
@Injectable()
export class MetaWebhookService {
  private readonly logger = new Logger(MetaWebhookService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly chat: ChatService,
    private readonly sender: ChannelSenderService,
  ) {}

  /** Firma HMAC-SHA256 del cuerpo crudo con el App Secret (comparación en tiempo constante). */
  validSignature(rawBody: Buffer | undefined, header: string | undefined) {
    const secret = env().META_APP_SECRET;
    if (!secret || !rawBody || !header?.startsWith('sha256=')) return false;
    const expected = createHmac('sha256', secret).update(rawBody).digest('hex');
    const a = Buffer.from(expected);
    const b = Buffer.from(header.slice(7));
    return a.length === b.length && timingSafeEqual(a, b);
  }

  verifyChallenge(mode?: string, token?: string) {
    const expected = env().META_VERIFY_TOKEN;
    if (mode !== 'subscribe' || !expected || !token) return false;
    const a = Buffer.from(expected);
    const b = Buffer.from(token);
    return a.length === b.length && timingSafeEqual(a, b);
  }

  private async once(externalId: string) {
    try {
      await this.prisma.system.webhookEvent.create({ data: { provider: 'meta', externalId } });
      return true;
    } catch {
      return false; // ya procesado (idempotencia)
    }
  }

  async process(body: unknown) {
    const entries = (body as { entry?: Array<{ changes?: MetaChange[] }> })?.entry ?? [];
    let processed = 0;
    for (const entry of entries.slice(0, 50)) {
      for (const change of (entry.changes ?? []).slice(0, 50)) {
        const v = change.value;
        if (!v) continue;
        if (change.field === 'message_template_status_update' && v.message_template_id) {
          await this.prisma.system.template.updateMany({
            where: { metaTemplateId: String(v.message_template_id) },
            data: { status: String(v.event ?? 'PENDING').toUpperCase(), rejectionReason: v.reason ?? null },
          });
          continue;
        }
        const phoneNumberId = v.metadata?.phone_number_id;
        if (!phoneNumberId) continue;
        const channel = await this.prisma.system.channel.findFirst({ where: { externalId: phoneNumberId, provider: 'CLOUD', deletedAt: null } });
        if (!channel) {
          this.logger.warn('Webhook para un número no registrado');
          continue;
        }
        await runAsMerchant(channel.merchantId, async () => {
          for (const m of (v.messages ?? []).slice(0, 100)) {
            if (!(await this.once(`msg:${m.id}`))) continue;
            const name = v.contacts?.find((c) => c.wa_id === m.from)?.profile?.name;
            const interactiveId = m.interactive?.button_reply?.id ?? m.interactive?.list_reply?.id ?? m.button?.payload ?? null;
            const text =
              m.text?.body ??
              m.interactive?.button_reply?.title ??
              m.interactive?.list_reply?.title ??
              m.button?.text ??
              m.image?.caption ??
              m.video?.caption ??
              m.document?.caption ??
              (m.type === 'image'
                ? '[Imagen]'
                : m.type === 'audio'
                  ? m.audio?.voice ? '[Nota de voz]' : '[Audio]'
                  : m.type === 'video'
                    ? '[Video]'
                    : m.type === 'sticker'
                      ? '[Sticker]'
                      : m.type === 'document'
                        ? `[Documento${m.document?.filename ? ` ${m.document.filename.slice(0, 120)}` : ''}]`
                        : `[${m.type}]`);
            let mediaKey: string | undefined;
            let mediaType: string | undefined;
            const media = m.type === 'image' ? m.image : m.type === 'audio' ? m.audio : m.type === 'video' ? m.video : m.type === 'sticker' ? m.sticker : m.type === 'document' ? m.document : undefined;
            if (media?.id) {
              try {
                const buf = await this.sender.meta.downloadMedia(this.sender.cloudCreds(channel), media.id);
                const kind = ({ image: 'IMAGE', audio: 'AUDIO', video: 'VIDEO', sticker: 'STICKER', document: 'DOCUMENT' } as const)[m.type as 'image'];
                const stored = buf ? await this.chat.storeInboundMedia(buf, { kind, mime: media.mime_type, filename: m.document?.filename }) : null;
                mediaKey = stored?.key;
                mediaType = stored?.type;
              } catch (e) {
                this.logger.warn(`No se pudo descargar el adjunto de Meta: ${(e as Error).message}`);
              }
            }
            await this.chat.ingest(channel, {
              from: m.from,
              name,
              text,
              mediaKey,
              type: (mediaType as 'IMAGE') ?? (m.type === 'image' ? 'IMAGE' : m.type === 'audio' ? 'AUDIO' : m.type === 'video' ? 'VIDEO' : m.type === 'sticker' ? 'STICKER' : m.type === 'document' ? 'DOCUMENT' : interactiveId ? 'INTERACTIVE' : 'TEXT'),
              externalId: m.id,
              referral: m.referral ?? null,
              interactiveId,
            });
            processed++;
          }
          for (const s of (v.statuses ?? []).slice(0, 200)) {
            if (!(await this.once(`st:${s.id}:${s.status}`))) continue;
            const status = s.status.toUpperCase();
            await this.prisma.db.message.updateMany({ where: { metaMessageId: s.id }, data: { deliveryStatus: status, error: s.errors?.[0]?.title?.slice(0, 200) ?? null } });
            const now = new Date();
            await this.prisma.db.campaignRecipient.updateMany({
              where: { metaMessageId: s.id },
              data: {
                ...(s.status === 'delivered' ? { status: 'DELIVERED', deliveredAt: now } : {}),
                ...(s.status === 'read' ? { status: 'READ', readAt: now } : {}),
                ...(s.status === 'failed' ? { status: 'FAILED', error: s.errors?.[0]?.title?.slice(0, 200) ?? 'Falló' } : {}),
              },
            });
            processed++;
          }
        });
      }
    }
    return processed;
  }
}
