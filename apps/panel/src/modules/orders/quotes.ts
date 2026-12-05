import { http } from '@/lib/api';
import type { Paged } from '@/lib/types';
import type { DeliveryInput, Order, OrderItemInput } from './api';

/** Cotizaciones (dentro de Pedidos). Precios, IVA y totales siempre los calcula el servidor. */
export type QuoteStatus = 'DRAFT' | 'SENT' | 'ACCEPTED' | 'REJECTED' | 'EXPIRED' | 'CONVERTED' | 'VOIDED';

export const QUOTE_STATUS_LABELS: Record<QuoteStatus, string> = {
  DRAFT: 'Borrador',
  SENT: 'Enviada',
  ACCEPTED: 'Aceptada',
  REJECTED: 'Rechazada',
  EXPIRED: 'Vencida',
  CONVERTED: 'Convertida en pedido',
  VOIDED: 'Anulada',
};

export function quoteStatusVariant(s: QuoteStatus): 'default' | 'primary' | 'success' | 'warning' | 'danger' | 'outline' {
  if (s === 'ACCEPTED' || s === 'CONVERTED') return 'success';
  if (s === 'REJECTED' || s === 'VOIDED') return 'danger';
  if (s === 'EXPIRED') return 'warning';
  if (s === 'SENT') return 'primary';
  return 'outline';
}

export interface QuoteListItem {
  id: string;
  number: number;
  status: QuoteStatus;
  total: number;
  validUntil: string;
  createdAt: string;
  customerId: string;
  orderId: string | null;
  sentAt: string | null;
  sentVia: 'EMAIL' | 'WHATSAPP' | null;
  customer: { id: string; name: string; phone: string } | null;
  _count: { items: number };
}

export interface QuoteItem {
  id: string;
  variantId: string;
  productName: string;
  variantTitle: string;
  saleUnitId: string | null;
  saleUnitName: string;
  quantity: number;
  unitPrice: number;
  taxRate: number;
  total: number;
}

export interface SalesQuote extends Omit<QuoteListItem, '_count' | 'customer'> {
  deliveryType: 'DELIVERY' | 'PICKUP';
  address: string | null;
  neighborhood: string | null;
  subtotal: number;
  taxTotal: number;
  deliveryCost: number;
  notes: string | null;
  terms: string | null;
  conversationId: string | null;
  duplicatedFromId: string | null;
  acceptedAt: string | null;
  rejectedAt: string | null;
  convertedAt: string | null;
  voidedAt: string | null;
  customer: { id: string; name: string; phone: string; email: string | null } | null;
  order: { id: string; number: number; status: string } | null;
  items: QuoteItem[];
}

export interface CreateQuoteInput {
  items: OrderItemInput[];
  customerId?: string;
  customer?: { name: string; phone: string; email?: string };
  delivery?: DeliveryInput;
  validUntil?: string;
  notes?: string;
  terms?: string;
  conversationId?: string;
}

export interface QuoteShare {
  text: string;
  link: string;
  waLink: string;
}

export type WhatsappResult =
  | { sent: true; conversationId: string; messageId: string; quote: SalesQuote }
  | { sent: false; reason: 'NO_CONVERSATION' | 'NOT_WHATSAPP' | 'WINDOW_CLOSED' | 'NOT_WRITTEN_FIRST' | 'CHANNEL_DOWN'; message: string; conversationId?: string; share: QuoteShare; quote: SalesQuote };

export interface PriceChange {
  productName: string;
  variantTitle: string;
  saleUnitName: string;
  before: number;
  after: number;
}

export const quotesApi = {
  list: (params: Record<string, unknown>) => http.get<Paged<QuoteListItem>>('/quotes', { params }),
  get: (id: string) => http.get<SalesQuote>(`/quotes/${id}`),
  create: (body: CreateQuoteInput) => http.post<SalesQuote>('/quotes', body),
  setStatus: (id: string, status: 'SENT' | 'ACCEPTED' | 'REJECTED') => http.post<SalesQuote>(`/quotes/${id}/status`, { status }),
  void: (id: string) => http.post<SalesQuote>(`/quotes/${id}/void`),
  duplicate: (id: string) => http.post<SalesQuote>(`/quotes/${id}/duplicate`),
  /** silent: el panel maneja el aviso de "los precios cambiaron". */
  convert: (id: string, acceptNewPrices = false) => http.post<{ order: Order; quote: SalesQuote; replayed: boolean }>(`/quotes/${id}/convert`, { acceptNewPrices }, { silent: true }),
  sendEmail: (id: string, body: { email?: string; message?: string }) => http.post<{ sent: true; to: string; quote: SalesQuote }>(`/quotes/${id}/send-email`, body),
  sendWhatsapp: (id: string, body: { message?: string } = {}) => http.post<WhatsappResult>(`/quotes/${id}/send-whatsapp`, body),
  share: (id: string) => http.get<QuoteShare>(`/quotes/${id}/share`),
};

/** Vencimiento sugerido (AAAA-MM-DD, hora de Colombia): hoy + días. */
export function defaultValidDay(days = 15, now = new Date()): string {
  const bogota = new Date(now.getTime() - 5 * 3600_000);
  bogota.setUTCDate(bogota.getUTCDate() + days);
  return bogota.toISOString().slice(0, 10);
}

/** Hoy en Colombia (AAAA-MM-DD), mínimo para el selector de fecha. */
export function todayBogota(now = new Date()): string {
  return defaultValidDay(0, now);
}

/** Acciones que tienen sentido según el estado (lo mismo valida el servidor). */
export function quoteActions(s: QuoteStatus) {
  const open = s === 'DRAFT' || s === 'SENT' || s === 'ACCEPTED';
  return {
    send: s !== 'EXPIRED' && s !== 'VOIDED' && s !== 'CONVERTED',
    convert: open,
    accept: s === 'DRAFT' || s === 'SENT' || s === 'REJECTED',
    reject: open,
    void: s !== 'CONVERTED' && s !== 'VOIDED',
  };
}

/** Condiciones por defecto (el comercio las puede cambiar en cada cotización). */
export const DEFAULT_TERMS = 'Precios con IVA incluido. Sujeto a disponibilidad de inventario al momento de confirmar el pedido.';
