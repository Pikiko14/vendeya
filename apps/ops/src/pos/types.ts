import type { CashMovementType, DenominationCount, PosPaymentInput, PosPaymentMethod, PosSaleInput, PosTotals, TaxCode } from '@vendeya/shared';

/** Tipos del punto de venta (contrato `/api/pos`, dinero en PESOS enteros). */

export interface PosRegister {
  id: string;
  name: string;
  code?: string | null;
  locationId: string;
  location?: { id: string; name: string } | null;
  locationName?: string | null;
  active?: boolean;
  /** Hay un turno abierto en esta caja. */
  busy?: boolean;
  /** Turno abierto (visible para su dueño o un supervisor). */
  openSession?: { id: string; clientId?: string; deviceId?: string | null; cashierName?: string | null; openedAt?: string; mine?: boolean } | null;
}

export interface PosSaleUnit {
  id: string;
  name: string;
  factor: number;
  price: number | null;
}

export interface PosProduct {
  productId: string;
  variantId: string;
  name: string;
  variantTitle: string | null;
  sku: string | null;
  barcode: string | null;
  price: number;
  saleUnits: PosSaleUnit[];
  taxCode: TaxCode;
  categoryId: string | null;
  imageUrl: string | null;
  stock: number | null;
  /** Bajo pedido: no controla existencias. */
  onDemand?: boolean;
}

export interface PosCatalogSettings {
  discountSupervisorPct: number;
  defaultDocument: 'NONE' | 'POS' | 'INVOICE';
  einvoicingReady: boolean;
  receiptFooter: string | null;
  /** "Permitir vender sin stock": advierte en vez de bloquear. */
  allowOversell?: boolean;
  /** Diferencia de efectivo (pesos) desde la cual cerrar caja exige PIN de supervisor y motivo. */
  cashDiffSupervisorThreshold?: number;
  /**
   * Impuesto a las bolsas plásticas activado en el comercio (Impuestos → Configuración). Opcional: el API aún no lo
   * envía en el catálogo; sin el dato, el POS usa la preferencia del dispositivo (Ajustes).
   */
  plasticBagsEnabled?: boolean;
  /** Tarifa por bolsa del año (opcional; sin el dato se usa la tarifa nacional compartida). */
  plasticBagRate?: number | null;
}

export interface PosLocationInfo {
  id: string;
  name: string;
  address?: string | null;
  city?: string | null;
  phone?: string | null;
}

export interface PosCatalogResponse {
  version: string | number;
  generatedAt: string;
  location: PosLocationInfo | null;
  categories: Array<{ id: string; name: string }>;
  products: PosProduct[];
  settings: PosCatalogSettings;
}

/** Instantánea del catálogo guardada en IndexedDB (una por sede). */
export interface PosCatalog extends PosCatalogResponse {
  locationId: string;
  savedAt: number;
}

export interface PosCustomer {
  id: string;
  name: string;
  phone: string | null;
  document: string | null;
  email: string | null;
  /** El servidor tiene sus datos fiscales (requisito de la factura electrónica). */
  hasFiscalData?: boolean;
  search: string;
}

export interface PosDocumentResult {
  id: string;
  type: string;
  status: string;
  fullNumber: string | null;
  cufe: string | null;
  qrData: string | null;
}

export interface PosSaleResult {
  saleId: string;
  orderId: string;
  orderNumber: number | string;
  total: number;
  change: number;
  warnings?: string[];
  document: PosDocumentResult | null;
  receipt?: unknown;
}

export interface PosCloseResult {
  expectedByMethod: Partial<Record<PosPaymentMethod, number>>;
  countedByMethod: Partial<Record<PosPaymentMethod, number>>;
  differenceByMethod: Partial<Record<PosPaymentMethod, number>>;
  cashExpected: number;
  cashCounted: number;
  cashDifference: number;
  zReportUrl: string | null;
  closeReason?: string | null;
  closeApprovedById?: string | null;
  /** Diferencia sobre el umbral cerrada sin aprobación (sin conexión): marcada para revisión. */
  closeUnapproved?: boolean;
}

export interface PosServerSession {
  id: string;
  clientId: string;
  registerId: string;
  openingFloat: number;
  openedAt: string;
  status?: string;
  registerName?: string;
  locationId?: string;
  register?: PosRegister | null;
  salesCount?: number;
  cashierName?: string;
}

export type PosOpKind = 'openSession' | 'movement' | 'sale' | 'closeSession';
export type PosOpStatus = 'pending' | 'sending' | 'failed' | 'synced';

/** Operación de la cola POS. `seq` fija el orden de envío; la idempotencia la da el clientId del payload. */
export interface PosOpEntry {
  seq: number;
  kind: PosOpKind;
  /** clientId de la entidad (venta, movimiento o sesión). */
  refId: string;
  sessionClientId: string;
  payload: Record<string, unknown>;
  label: string;
  status: PosOpStatus;
  attempts: number;
  createdAt: number;
  updatedAt: number;
  syncedAt?: number;
  lastError?: string;
  errorCode?: string;
  errorDetails?: unknown;
  result?: unknown;
}

export interface PosSessionRecord {
  clientId: string;
  serverId?: string;
  registerId: string;
  registerName: string;
  registerShort: string;
  locationId: string;
  locationName: string;
  openingFloat: number;
  openingCount?: DenominationCount;
  openedAt: string;
  cashierName: string;
  cashierEmail: string;
  deviceId: string;
  /** Contador del número provisional (persistido con cada venta). */
  saleCounter: number;
  status: 'OPEN' | 'CLOSED';
  /** Sesión retomada del servidor (abierta antes en este dispositivo): sus ventas previas no están aquí. */
  adopted?: boolean;
  closedAt?: string;
  closeLocal?: PosCloseSummary;
  closeServer?: PosCloseResult;
}

export interface PosCloseSummary {
  expectedByMethod: Record<PosPaymentMethod, number>;
  countedByMethod: Record<PosPaymentMethod, number>;
  differenceByMethod: Record<PosPaymentMethod, number>;
  cashExpected: number;
  cashCounted: number;
  cashDifference: number;
}

export interface CartLine {
  key: string;
  productId: string;
  variantId: string;
  saleUnitId?: string;
  /** Unidades base por unidad de venta (1 = unidad). */
  factor: number;
  name: string;
  variantTitle: string | null;
  unitName: string | null;
  sku: string | null;
  unitPrice: number;
  quantity: number;
  discount: number;
  taxCode: TaxCode;
}

export interface ReceiptLine {
  name: string;
  detail: string | null;
  quantity: number;
  unitPrice: number;
  discount: number;
  total: number;
  taxCode: TaxCode;
}

export interface PosSaleRecord {
  clientId: string;
  sessionClientId: string;
  provisionalNumber: string;
  createdAt: string;
  payload: PosSaleInput;
  lines: ReceiptLine[];
  totals: PosTotals;
  taxes: Array<{ label: string; base: number; tax: number }>;
  payments: PosPaymentInput[];
  byMethod: Record<PosPaymentMethod, number>;
  change: number;
  customer: { id: string; name: string; document: string | null } | null;
  document: 'NONE' | 'POS' | 'INVOICE';
  cashierName: string;
  registerName: string;
  status: 'queued' | 'synced' | 'failed' | 'voided';
  result?: PosSaleResult;
  error?: string;
  voidedAt?: string;
}

export interface PosMovementRecord {
  clientId: string;
  sessionClientId: string;
  type: CashMovementType;
  amount: number;
  reason: string;
  createdAt: string;
  receiptMediaKey?: string;
  status: 'queued' | 'synced' | 'failed';
}

export interface PosSyncOpResult {
  seq: number;
  ok: boolean;
  result?: unknown;
  error?: { code?: string; message?: string | string[]; status?: number; retryable?: boolean; details?: unknown } | string;
}
