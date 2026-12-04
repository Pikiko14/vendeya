import { uploadFile } from '@/lib/download';
import { http } from '@/lib/api';
import type { Paged } from '@/lib/types';

export type ConversationStatus = 'OPEN' | 'PENDING' | 'RESOLVED';
export type SlaState = 'none' | 'ok' | 'warning' | 'breached' | 'late';

export interface ConversationListItem {
  id: string;
  channelId: string;
  contactName: string | null;
  contactPhone: string | null;
  customerId: string | null;
  status: ConversationStatus;
  assignedToId: string | null;
  botActive: boolean;
  windowExpiresAt: string | null;
  lastMessageAt: string;
  lastInboundAt: string | null;
  createdAt: string;
  unreadCount: number;
  tags: string[];
  locationId: string | null;
  lastMessage: { content: string; direction: string; senderType: string; createdAt: string } | null;
  sla: { state: SlaState; minutes: number };
}

export type Conversation = Omit<ConversationListItem, 'lastMessage' | 'sla'>;

export interface ChatMessage {
  id: string;
  direction: 'IN' | 'OUT' | 'NOTE';
  type: string;
  content: string;
  interactive: { id: string; title: string; description?: string }[] | null;
  senderType: 'CUSTOMER' | 'BOT' | 'AGENT' | 'SYSTEM';
  senderUserId: string | null;
  deliveryStatus: string;
  error: string | null;
  /** Mensaje que este responde (cita). */
  replyToId?: string | null;
  /** Id del mensaje en WhatsApp (necesario para citarlo). */
  metaMessageId?: string | null;
  createdAt: string;
  hasMedia: boolean;
}

export interface QuickReply {
  id: string;
  shortcut: string;
  content: string;
}

export interface Tag {
  id: string;
  name: string;
  color: string;
}

export interface ChatMetrics {
  days: number;
  byChannel: { channel?: { id: string; name: string; type: string; provider: string }; conversations: number }[];
  resolvedByBot: number;
  resolvedByHuman: number;
  avgFirstResponseMinutes: number;
  ordersFromChat: number;
  salesFromChat: number;
}

export const chatApi = {
  list: (params: Record<string, unknown>) => http.get<Paged<ConversationListItem>>('/chat/conversations', { params }),
  get: (id: string) => http.get<Conversation>(`/chat/conversations/${id}`),
  messages: (id: string, params: { before?: string; limit?: number } = {}) => http.get<ChatMessage[]>(`/chat/conversations/${id}/messages`, { params }),
  send: (id: string, text: string, replyToId?: string) => http.post<ChatMessage>(`/chat/conversations/${id}/messages`, { text, replyToId }, { silent: true }),
  /** Foto o audio del asesor (solo WhatsApp). */
  sendMedia: (id: string, file: File, caption?: string) => uploadFile<ChatMessage>(`/chat/conversations/${id}/media`, file, 'file', caption ? { caption } : undefined),
  /** Borrador de pedido leyendo la conversación: "auto" (bot y mensajes) o "ai" (IA, plan Distribuidor). */
  orderDraft: (id: string, mode: 'auto' | 'ai') =>
    http.post<{
      mode: 'auto' | 'ai';
      source: 'BOT_CART' | 'MESSAGES' | 'LAST_PRODUCT' | 'AI' | 'NONE';
      items: Array<{ productId: string; variantId: string; saleUnitId: string | null; quantity: number; label: string }>;
      customer: { customerId: string | null; name: string; phone: string };
      delivery: { type: 'DELIVERY' | 'PICKUP' | null; address: string | null; neighborhood: string | null };
      paymentMethod: string | null;
      notes: string | null;
      warnings: string[];
    }>(`/chat/conversations/${id}/order-draft`, { mode }),
  /** Reenvía un mensaje que quedó con error. */
  retry: (id: string, messageId: string) => http.post<ChatMessage>(`/chat/conversations/${id}/messages/${messageId}/retry`),
  template: (id: string, templateId: string, variables: string[]) => http.post(`/chat/conversations/${id}/template`, { templateId, variables }),
  note: (id: string, text: string) => http.post(`/chat/conversations/${id}/notes`, { text }),
  read: (id: string) => http.post(`/chat/conversations/${id}/read`, undefined, { silent: true }),
  assign: (id: string, userId: string | null) => http.put(`/chat/conversations/${id}/assign`, { userId }),
  bot: (id: string, active: boolean) => http.put(`/chat/conversations/${id}/bot`, { active }),
  status: (id: string, status: ConversationStatus) => http.put(`/chat/conversations/${id}/status`, { status }),
  tags: (id: string, tags: string[]) => http.put(`/chat/conversations/${id}/tags`, { tags }),
  attachment: (id: string, messageId: string) => http.get<{ url: string }>(`/chat/conversations/${id}/messages/${messageId}/attachment`),
  quickReplies: () => http.get<QuickReply[]>('/chat/quick-replies'),
  createQuickReply: (b: { shortcut: string; content: string }) => http.post<QuickReply>('/chat/quick-replies', b),
  updateQuickReply: (id: string, b: { shortcut: string; content: string }) => http.patch(`/chat/quick-replies/${id}`, b),
  deleteQuickReply: (id: string) => http.delete(`/chat/quick-replies/${id}`),
  tagList: () => http.get<Tag[]>('/chat/tags'),
  createTag: (b: { name: string; color?: string }) => http.post<Tag>('/chat/tags', b),
  deleteTag: (id: string) => http.delete(`/chat/tags/${id}`),
  metrics: (days: number) => http.get<ChatMetrics>('/chat/metrics', { params: { days } }),
};

export const STATUS_LABELS: Record<ConversationStatus, string> = { OPEN: 'Abierta', PENDING: 'Pendiente', RESOLVED: 'Resuelta' };

export const SLA_STYLES: Record<SlaState, { label: string; variant: 'default' | 'success' | 'warning' | 'danger' }> = {
  none: { label: '', variant: 'default' },
  ok: { label: 'A tiempo', variant: 'success' },
  warning: { label: 'Por vencer', variant: 'warning' },
  breached: { label: 'SLA vencido', variant: 'danger' },
  late: { label: 'Respondida tarde', variant: 'warning' },
};

/** Sonido corto de notificación con Web Audio (sin archivos externos). */
export function playPing() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(880, ctx.currentTime);
    o.frequency.exponentialRampToValueAtTime(1320, ctx.currentTime + 0.12);
    g.gain.setValueAtTime(0.0001, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.2, ctx.currentTime + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.35);
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + 0.4);
    setTimeout(() => void ctx.close(), 600);
  } catch {
    /* audio no disponible */
  }
}
