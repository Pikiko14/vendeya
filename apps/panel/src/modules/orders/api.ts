import type { EDocStatus, OrderChannel, OrderStatus, PaymentMethodCode } from '@vendeya/shared';
import { api, http } from '@/lib/api';
import type { Paged } from '@/lib/types';

export type PaymentStatus = 'UNPAID' | 'PARTIAL' | 'PAID' | 'REFUNDED' | string;

export interface OrderListItem {
  id: string;
  number: number;
  status: OrderStatus;
  channel: OrderChannel;
  total: number;
  paidTotal: number;
  paymentStatus: PaymentStatus;
  paymentMethod: PaymentMethodCode | null;
  deliveryType: 'DELIVERY' | 'PICKUP';
  createdAt: string;
  scheduledFor: string | null;
  reservationExpiresAt: string | null;
  locationId: string;
  customerId: string | null;
  customer: { id: string; name: string; phone: string } | null;
  _count: { items: number };
  /** Factura electrónica del pedido (si ya se facturó). */
  invoiceId?: string | null;
  invoiceStatus?: EDocStatus | null;
}

export interface OrderPayment {
  id: string;
  method: PaymentMethodCode;
  amount: number;
  status: 'PENDING' | 'CONFIRMED' | 'REJECTED' | 'REVIEW';
  proofKey: string | null;
  reference: string | null;
  createdAt: string;
  confirmedAt: string | null;
}

export interface Order extends Omit<OrderListItem, '_count' | 'customer'> {
  publicToken: string;
  zoneId: string | null;
  address: string | null;
  neighborhood: string | null;
  deliveryCost: number;
  subtotal: number;
  taxTotal: number;
  discountTotal: number;
  notes: string | null;
  conversationId: string | null;
  priceListId: string | null;
  confirmedAt: string | null;
  balance: number;
  customer: { id: string; name: string; phone: string; neighborhood: string | null; priceListId: string | null } | null;
  items: { id: string; variantId: string; productName: string; variantTitle: string; saleUnitName: string; factor: number; quantity: number; unitPrice: number; taxRate: number; total: number }[];
  history: { id: string; fromStatus: string | null; toStatus: OrderStatus; note: string | null; createdAt: string; userId: string | null }[];
  payments: OrderPayment[];
}

export interface QuoteLine {
  variantId: string;
  productName: string;
  variantTitle: string;
  saleUnitId: string | null;
  saleUnitName: string;
  factor: number;
  quantity: number;
  unitPrice: number;
  total: number;
  available: boolean;
  availability: string;
  issue?: string;
}

export interface Quote {
  lines: QuoteLine[];
  subtotal: number;
  taxTotal: number;
  deliveryCost: number;
  total: number;
  locationId: string | null;
  zoneId: string | null;
  pickupOnly: boolean;
  minOrder: number;
  issues: string[];
}

export interface OrderItemInput {
  variantId: string;
  saleUnitId?: string;
  quantity: number;
}

export interface DeliveryInput {
  type: 'DELIVERY' | 'PICKUP';
  zoneId?: string;
  address?: string;
  neighborhood?: string;
  locationId?: string;
  scheduledFor?: string;
}

export interface CreateOrderInput {
  items: OrderItemInput[];
  customerId?: string;
  customer?: { name: string; phone: string };
  delivery: DeliveryInput;
  channel: OrderChannel;
  paymentMethod?: PaymentMethodCode;
  notes?: string;
  conversationId?: string;
  priceListId?: string;
  confirmNow?: boolean;
}

export const ordersApi = {
  list: (params: Record<string, unknown>) => http.get<Paged<OrderListItem>>('/orders', { params }),
  get: (id: string) => http.get<Order>(`/orders/${id}`),
  quote: (body: { items: OrderItemInput[]; delivery?: DeliveryInput; customerId?: string }) => http.post<Quote>('/orders/quote', body, { silent: true }),
  create: (body: CreateOrderInput, key: string) => http.post<Order>('/orders', body, { headers: { 'Idempotency-Key': key } }),
  transition: (id: string, status: OrderStatus, note?: string) => http.post<Order>(`/orders/${id}/status`, { status, note }),
  repeat: (id: string) => http.post<Order>(`/orders/${id}/repeat`),
  addPayment: async (id: string, body: { method: string; amount: number; reference?: string }, proof?: File | null) => {
    const fd = new FormData();
    fd.append('method', body.method);
    fd.append('amount', String(body.amount));
    if (body.reference) fd.append('reference', body.reference);
    if (proof) fd.append('proof', proof);
    return (await api.post<OrderPayment>(`/orders/${id}/payments`, fd)).data;
  },
  confirmPayment: (paymentId: string) => http.post(`/orders/payments/${paymentId}/confirm`),
  rejectPayment: (paymentId: string) => http.post(`/orders/payments/${paymentId}/reject`),
  proofUrl: (paymentId: string) => http.get<{ url: string; expiresIn: number }>(`/orders/payments/${paymentId}/proof`),
  checkout: (id: string) => http.post<{ url?: string; checkoutUrl?: string }>(`/orders/${id}/checkout`),
};

export const CHANNEL_LABELS: Record<OrderChannel, string> = {
  CATALOG: 'Catálogo',
  WHATSAPP: 'WhatsApp',
  PRESALE: 'Preventa',
  COUNTER: 'Mostrador',
  CHAT: 'Chat',
};

/** Canales que aún no están en ORDER_CHANNELS (p. ej. las ventas del punto de venta). */
const EXTRA_CHANNEL_LABELS: Record<string, string> = { POS: 'Mostrador (POS)' };

/** Etiqueta del canal de un pedido; tolera canales nuevos que el panel aún no conoce. */
export function channelLabel(channel: string | null | undefined): string {
  if (!channel) return 'Sin canal';
  return (CHANNEL_LABELS as Record<string, string>)[channel] ?? EXTRA_CHANNEL_LABELS[channel] ?? channel.charAt(0) + channel.slice(1).toLowerCase().replace(/_/g, ' ');
}

export const PAYMENT_STATUS_LABELS: Record<string, string> = {
  UNPAID: 'Sin pagar',
  PARTIAL: 'Pago parcial',
  PAID: 'Pagado',
  REFUNDED: 'Reembolsado',
  REVIEW: 'En revisión',
};

export const PAYMENT_ROW_LABELS: Record<OrderPayment['status'], string> = { PENDING: 'Por confirmar', CONFIRMED: 'Confirmado', REJECTED: 'Rechazado', REVIEW: 'En revisión' };

export function statusVariant(s: OrderStatus): 'default' | 'primary' | 'success' | 'warning' | 'danger' {
  if (s === 'DELIVERED') return 'success';
  if (s === 'CANCELLED' || s === 'RETURNED') return 'danger';
  if (s === 'PENDING' || s === 'DRAFT') return 'warning';
  return 'primary';
}
