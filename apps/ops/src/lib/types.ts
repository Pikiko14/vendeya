import type { PlanCode, PlanFeature, Role } from '@vendeya/shared';

export interface MeResponse {
  user: { id: string; email: string; name: string; emailVerifiedAt: string | null; mfaEnabled: boolean };
  merchants: Array<{ id: string; name: string; slug: string; role: Role }>;
  currentMerchantId: string | null;
  role: Role | null;
  plan: { id: string; code: PlanCode; name: string; features: PlanFeature[] } | null;
}

export interface TokenResponse {
  accessToken: string;
  expiresIn: number;
}

export type LoginResponse = TokenResponse | { mfaRequired: true; mfaToken: string };

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  pages: number;
}

/** Perfil mínimo guardado en IndexedDB para abrir la app sin conexión (NUNCA el token). */
export interface CachedProfile {
  userId: string;
  userName: string;
  email: string;
  merchantId: string;
  merchantName: string;
  role: Role;
  planCode: string | null;
  features: PlanFeature[];
}

export interface SaleUnit {
  id: string;
  name: string;
  factor: number;
  price: number | null;
  barcode?: string | null;
  isDefault?: boolean;
}

export interface Variant {
  id: string;
  sku: string;
  title: string;
  barcode: string | null;
  price: number;
  salePrice: number | null;
  active: boolean;
  available?: number;
}

export interface Product {
  id: string;
  name: string;
  brand: string | null;
  status: string;
  updatedAt: string;
  category: { id: string; name: string } | null;
  thumbUrl?: string | null;
  variants: Variant[];
  saleUnits: SaleUnit[];
  /** Texto normalizado (sin tildes, minúsculas) para búsqueda instantánea. */
  search: string;
  /** Si ya se descargó el detalle (unidades de venta). */
  detailAt?: string;
}

export interface PriceList {
  id: string;
  name: string;
  code: string;
  isDefault: boolean;
  /** variantId → precio por unidad base. */
  prices: Record<string, number>;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  neighborhood: string | null;
  tags: string[];
  ordersCount: number;
  totalSpent: number;
  lastOrderAt: string | null;
  priceListId: string | null;
  avgTicket: number;
  visitDays: number[];
  search: string;
}

export interface LocationLite {
  id: string;
  name: string;
  type: string;
  active: boolean;
  neighborhood?: string | null;
}

export interface OrderLine {
  variantId: string;
  saleUnitId?: string;
  quantity: number;
}

export interface PresaleOrderPayload {
  items: OrderLine[];
  customerId: string;
  delivery: { type: 'DELIVERY' | 'PICKUP'; locationId?: string; neighborhood?: string };
  channel: 'PRESALE';
  paymentMethod?: string;
  notes?: string;
  priceListId?: string;
}

/** Datos de presentación del pedido en la cola (no se envían al servidor). */
export interface PresaleOrderSummary {
  customerName: string;
  lines: Array<{ label: string; unitName: string; quantity: number; unitPrice: number; total: number }>;
  estimatedTotal: number;
}

export interface CountItem {
  id: string;
  variantId: string;
  expected: number;
  counted: number | null;
  difference: number | null;
  variant?: { id: string; sku: string; title: string; barcode: string | null; product: { id: string; name: string } };
}

export interface StockCount {
  id: string;
  locationId: string;
  status: 'OPEN' | 'CLOSED';
  notes: string | null;
  createdAt: string;
  closedAt: string | null;
  items?: CountItem[];
  _count?: { items: number };
}
