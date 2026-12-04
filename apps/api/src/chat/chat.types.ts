import type { BotAction } from '@vendeya/shared';

export const BOT_HANDLER = Symbol('BOT_HANDLER');

export type InboundMessage = {
  from: string; // celular normalizado o id de sesión web
  name?: string | null;
  text: string;
  type?: 'TEXT' | 'IMAGE' | 'STICKER' | 'AUDIO' | 'VIDEO' | 'DOCUMENT' | 'INTERACTIVE';
  mediaKey?: string | null;
  externalId?: string | null;
  referral?: Record<string, unknown> | null;
  interactiveId?: string | null;
};

/** imageKey: foto del producto (clave del almacenamiento) que se envía antes del texto. */
export type BotReplyOut = { text: string; actions?: BotAction[]; handoff?: boolean; imageKey?: string };

/** Contrato del bot (asistente básico + IA): implementado en el módulo assistant (fase 7). */
export interface BotHandler {
  handle(input: {
    merchantId: string;
    conversationId: string;
    channelType: string;
    provider: string;
    text: string;
    mediaKey?: string | null;
    mediaType?: string | null;
    contactName?: string | null;
    contactPhone?: string | null;
  }): Promise<BotReplyOut[]>;
}
