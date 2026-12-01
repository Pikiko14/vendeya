/** Formas de las respuestas del API público (ver apps/api/src/store y apps/api/src/orders). */
import type { StoreSection as SharedStoreSection } from '@vendeya/shared';

export type { SectionBackground, SectionType, BenefitIcon } from '@vendeya/shared';

export type Availability = 'AVAILABLE' | 'LAST_UNITS' | 'SOLD_OUT' | 'ON_DEMAND' | 'PRESALE';

/** Elemento de una sección (testimonio, beneficio, foto de galería, marca, pregunta). */
export type StoreSectionItem = NonNullable<SharedStoreSection['items']>[number] & {
  /** URL firmada por el API para `mediaKey` (galería, marcas). */
  mediaUrl?: string | null;
};

/**
 * Banner de imagen tal como lo entrega el API: datos validados + URL firmada de cada imagen.
 * `mediaWidth`/`mediaHeight` (opcionales) evitan saltos de diseño si el API conoce las dimensiones.
 */
export type StoreBannerSlide = Omit<NonNullable<SharedStoreSection['slides']>[number], 'mediaKey'> & {
  mediaKey?: string;
  mediaUrl?: string | null;
  mediaUrlMobile?: string | null;
  mediaWidth?: number | null;
  mediaHeight?: number | null;
};

/** Sección tal como la entrega el API público: datos validados + URLs firmadas (nunca la clave). */
export interface StoreSection extends Omit<SharedStoreSection, 'enabled' | 'items' | 'mediaKey' | 'slides'> {
  enabled?: boolean;
  mediaKey?: string;
  mediaUrl?: string | null;
  /** Imagen del hero solo para móvil (hero.mediaKeyMobile firmada). */
  mediaUrlMobile?: string | null;
  /** Imagen de fondo de la sección (style.bgMediaKey firmada). */
  bgMediaUrl?: string | null;
  items?: StoreSectionItem[];
  slides?: StoreBannerSlide[];
}

export interface StoreCategory {
  id: string;
  name: string;
  slug: string;
  parentId: string | null;
  /** Imagen opcional (firmada): WebP hasta 800 px, miniatura cuadrada de 480 px y blur diminuto. null = sin imagen. */
  imageUrl?: string | null;
  imageThumbUrl?: string | null;
  imageBlur?: string | null;
}

export interface DeliveryZone {
  id: string;
  name: string;
  type?: string;
  neighborhoods: string[];
  cost: number;
  minOrder: number;
  etaMinutes: number | null;
}

export interface Schedule {
  weekday: number; // 0 = domingo
  opensAt: number; // minutos desde medianoche
  closesAt: number;
}

export interface StoreLocation {
  id: string;
  name: string;
  address: string | null;
  city?: string | null;
  neighborhood: string | null;
  phone?: string | null;
  schedules: Schedule[];
  openNow: boolean;
}

export interface PaymentMethod {
  code: 'BRE_B' | 'NEQUI' | 'DAVIPLATA' | 'TRANSFER' | 'CASH_ON_DELIVERY' | 'ONLINE';
  label: string;
  accountName?: string;
  accountKey?: string;
  instructions?: string;
}

export interface StoreInfo {
  name: string;
  slug: string;
  city?: string | null;
  businessType?: string;
  logoUrl: string | null;
  whatsappPhone: string | null;
  theme: { tokens: Record<string, unknown>; palette?: Record<string, string> };
  sections: StoreSection[];
  /** Textos globales del comercio (claves de GLOBAL_TEXTS; texto plano). */
  copy?: Record<string, string>;
  categories: StoreCategory[];
  zones: DeliveryZone[];
  locations: StoreLocation[];
  paymentMethods: PaymentMethod[];
  closedBehavior: 'SCHEDULED' | 'CLOSED' | string;
  features: { watermark: boolean; webChat: boolean; bot: boolean; whatsappOrder: boolean };
  botName: string;
  /** CSS personalizado publicado (ya saneado y con alcance .vy-store por el API; el catálogo lo re-sanea). */
  customCss?: string | null;
}

export interface ProductImage {
  url: string;
  blurDataUrl: string | null;
  width: number | null;
  height: number | null;
}

export interface ProductCard {
  id: string;
  name: string;
  slug: string;
  brand: string | null;
  categoryId?: string | null;
  featured?: boolean;
  price: number;
  compareAtPrice: number | null;
  hasVariants: boolean;
  availability: Availability;
  waitlist: boolean;
  onDemandDays?: number | null;
  image: ProductImage | null;
}

export interface ProductList {
  items: ProductCard[];
  total: number;
  page: number;
  pageSize?: number;
  pages: number;
}

export interface ProductVariant {
  id: string;
  title: string;
  attributes: Record<string, string>;
  price: number;
  compareAtPrice: number | null;
  saleEndsAt: string | null;
  availability: Availability;
}

export interface SaleUnit {
  id: string;
  name: string;
  factor: number;
  price: number | null;
  isDefault?: boolean;
}

export interface ProductDetail {
  id: string;
  name: string;
  slug: string;
  brand: string | null;
  description: string | null;
  category: { id: string; name: string; slug: string } | null;
  taxRate: number;
  attributes: Array<{ name: string; values: string[] }>;
  availability: Availability;
  waitlist: boolean;
  onDemandDays: number | null;
  presaleUntil: string | null;
  images: Array<ProductImage & { id: string; thumbUrl: string }>;
  saleUnits: SaleUnit[];
  variants: ProductVariant[];
}

export interface QuoteLine {
  variantId: string;
  productId: string;
  productName: string;
  variantTitle: string;
  saleUnitId: string | null;
  saleUnitName: string;
  factor: number;
  quantity: number;
  unitPrice: number;
  taxRate: number;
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
  scheduled: boolean;
  pickupOnly: boolean;
  minOrder: number;
  issues: string[];
}

export interface DeliveryInput {
  type: 'DELIVERY' | 'PICKUP';
  zoneId?: string;
  neighborhood?: string;
  address?: string;
  locationId?: string;
  scheduledFor?: string;
}

export interface CreatedOrder {
  token: string;
  number: number | string;
  total: number;
  status: string;
  reservationExpiresAt: string | null;
}

export interface OrderStatusData {
  number: number | string;
  status: string;
  createdAt: string;
  store: { name: string; slug: string; whatsappPhone: string | null };
  customerName: string | null;
  deliveryType: 'DELIVERY' | 'PICKUP' | string;
  items: Array<{ productName: string; variantTitle: string; saleUnitName: string | null; quantity: number; unitPrice: number; total: number }>;
  subtotal: number;
  deliveryCost: number;
  total: number;
  paidTotal: number;
  paymentStatus: string;
  paymentMethod: PaymentMethod['code'] | null;
  paymentInstructions: { accountName?: string; accountKey?: string; instructions?: string } | null;
  reservationExpiresAt: string | null;
  history: Array<{ status: string; at: string }>;
  proofUploaded: boolean;
}

export interface ChatMessage {
  id: string;
  direction: 'IN' | 'OUT';
  content: string;
  senderType: 'CUSTOMER' | 'BOT' | 'AGENT';
  createdAt: string;
  actions?: Array<{ id: string; title: string }>;
}
