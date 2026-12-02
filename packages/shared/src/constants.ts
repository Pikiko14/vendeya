export const ROLES = ['OWNER', 'ADMIN', 'SELLER', 'WAREHOUSE', 'CHAT_AGENT', 'ACCOUNTANT', 'CASHIER', 'READONLY'] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  OWNER: 'Propietario',
  ADMIN: 'Administrador',
  SELLER: 'Vendedor',
  WAREHOUSE: 'Bodeguero',
  CHAT_AGENT: 'Agente de chat',
  ACCOUNTANT: 'Contador',
  CASHIER: 'Cajero',
  READONLY: 'Solo lectura',
};

export const PLAN_CODES = ['FREE', 'ENTREPRENEUR', 'PRO', 'DISTRIBUTOR'] as const;
export type PlanCode = (typeof PLAN_CODES)[number];

export const PLAN_LABELS: Record<PlanCode, string> = {
  FREE: 'Gratis',
  ENTREPRENEUR: 'Emprendedor',
  PRO: 'Pro',
  DISTRIBUTOR: 'Distribuidor',
};

/** Funciones de plan validadas en el backend (la tabla Plan guarda cuáles están activas). */
export const PLAN_FEATURES = [
  'bot',
  'whatsappBaileys',
  'whatsappCloud',
  'multiAgent',
  'sla',
  'campaigns',
  'ai',
  'transfers',
  'stockCounts',
  'onlinePayments',
  'customDomain',
  'offlinePresale',
  'privateCatalog',
  'unlimitedPriceLists',
  'watermark',
  /** Facturación electrónica DIAN (Pro y Distribuidor). */
  'eInvoicing',
  /** CSS personalizado de la tienda (Pro y Distribuidor). */
  'customCss',
  /** Punto de venta (POS) con cajas, arqueo y modo offline (Pro y Distribuidor). */
  'pos',
  /** Contabilidad (PUC, comprobantes, contabilización automática) (Pro y Distribuidor). */
  'accounting',
] as const;
export type PlanFeature = (typeof PLAN_FEATURES)[number];

export const ORDER_STATUSES = [
  'DRAFT',
  'PENDING',
  'CONFIRMED',
  'PREPARING',
  'READY',
  'SHIPPED',
  'DELIVERED',
  'CANCELLED',
  'RETURNED',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  DRAFT: 'Borrador',
  PENDING: 'Pendiente',
  CONFIRMED: 'Confirmado',
  PREPARING: 'En preparación',
  READY: 'Listo',
  SHIPPED: 'Enviado',
  DELIVERED: 'Entregado',
  CANCELLED: 'Cancelado',
  RETURNED: 'Devuelto',
};

/** Transiciones permitidas de estado de pedido. */
export const ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  DRAFT: ['PENDING', 'CANCELLED'],
  PENDING: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['PREPARING', 'READY', 'SHIPPED', 'CANCELLED'],
  PREPARING: ['READY', 'SHIPPED', 'CANCELLED'],
  READY: ['SHIPPED', 'DELIVERED', 'CANCELLED'],
  SHIPPED: ['DELIVERED', 'RETURNED'],
  DELIVERED: ['RETURNED'],
  CANCELLED: [],
  RETURNED: [],
};

export const ORDER_CHANNELS = ['CATALOG', 'WHATSAPP', 'PRESALE', 'COUNTER', 'CHAT'] as const;
export type OrderChannel = (typeof ORDER_CHANNELS)[number];

export const SALE_CHANNELS = ['CATALOG', 'B2B', 'BOT'] as const;
export type SaleChannel = (typeof SALE_CHANNELS)[number];

export const PAYMENT_METHODS = ['BRE_B', 'NEQUI', 'DAVIPLATA', 'TRANSFER', 'CASH_ON_DELIVERY', 'ONLINE'] as const;
export type PaymentMethodCode = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_METHOD_LABELS: Record<PaymentMethodCode, string> = {
  BRE_B: 'Bre-B',
  NEQUI: 'Nequi',
  DAVIPLATA: 'Daviplata',
  TRANSFER: 'Transferencia bancaria',
  CASH_ON_DELIVERY: 'Contraentrega',
  ONLINE: 'Pago en línea',
};

export const PRODUCT_STATUSES = ['ACTIVE', 'HIDDEN', 'SOLD_OUT', 'ON_DEMAND', 'PRESALE'] as const;
export type ProductStatus = (typeof PRODUCT_STATUSES)[number];

export const MOVEMENT_TYPES = [
  'PURCHASE',
  'SALE',
  'RETURN',
  'ADJUSTMENT',
  'TRANSFER_OUT',
  'TRANSFER_IN',
  'WASTE',
  'INITIAL',
] as const;
export type MovementType = (typeof MOVEMENT_TYPES)[number];

export const MOVEMENT_LABELS: Record<MovementType, string> = {
  PURCHASE: 'Entrada por compra',
  SALE: 'Venta',
  RETURN: 'Devolución',
  ADJUSTMENT: 'Ajuste',
  TRANSFER_OUT: 'Traslado (salida)',
  TRANSFER_IN: 'Traslado (entrada)',
  WASTE: 'Merma',
  INITIAL: 'Inventario inicial',
};

export const TAX_RATES = [0, 5, 19] as const;

export const BUSINESS_TYPES = ['RETAIL', 'RESTAURANT', 'FASHION', 'DISTRIBUTOR', 'SERVICES', 'OTHER'] as const;

export const TIMEZONE = 'America/Bogota';
