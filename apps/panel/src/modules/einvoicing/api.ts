import {
  computeInvoice,
  formatCOP,
  NUMBERING_ALERT_USED_PCT,
  RESOLUTION_ALERT_DAYS,
  type EDocStatus,
  type EDocumentType,
  type EnablementStep,
  type FiscalMissingItem,
  type FiscalParty,
  type FiscalResponsibility,
  type InvoiceLineInput,
  type InvoiceTotals,
  type PlanFeature,
  type RetentionInput,
  type Role,
  type TaxCode,
  type TaxRegime,
  type TaxSubtotal,
  type WithholdingResult,
} from '@vendeya/shared';
import { http } from '@/lib/api';
import type { Paged } from '@/lib/types';

/**
 * Facturación electrónica DIAN (planes Pro y Distribuidor).
 * Contrato: prefijo `/api/einvoicing`. Todo el dinero viaja en CENTAVOS enteros.
 */

// ───────────────────────── Tipos del contrato ─────────────────────────

export type EnablementStatus = 'PENDING' | 'IN_PROGRESS' | 'DONE';
export type ProviderMode = 'simulated' | 'live';
export type ProviderEnvironment = 'HABILITACION' | 'PRODUCCION';
export type PaymentMeans = 'CASH' | 'TRANSFER' | 'CARD' | 'CREDIT';

export interface RetentionDefaults {
  retefuenteBp: number;
  reteivaBp: number;
  reteicaPerMilThousandths: number;
}

export interface EnablementItem {
  step: EnablementStep;
  status: EnablementStatus;
  notes: string | null;
  updatedAt: string | null;
}

export interface EInvoicingSettings {
  party: (FiscalParty & { dv?: number }) | null;
  regime: TaxRegime | null;
  responsibilities: FiscalResponsibility[];
  retentionYears: number;
  retentionDefaults: RetentionDefaults;
  provider: { mode: ProviderMode; name: string; environment: ProviderEnvironment; configured: boolean };
  enablement: EnablementItem[];
  ready: boolean;
  readinessIssues: string[];
  /** Datos fiscales que faltan (se completan en Configuración › Datos fiscales). */
  fiscalMissing?: FiscalMissingItem[];
}

export interface ProviderInput {
  mode: ProviderMode;
  environment: ProviderEnvironment;
  apiKey?: string;
  apiSecret?: string;
  softwareId?: string;
  softwarePin?: string;
  testSetId?: string;
}

export interface Resolution {
  id: string;
  documentType: EDocumentType;
  resolutionNumber: string;
  prefix: string;
  rangeFrom: number;
  rangeTo: number;
  nextNumber: number;
  validFrom: string;
  validTo: string;
  active: boolean;
  usedPct: number;
  daysToExpire: number;
  technicalKeyConfigured: boolean;
}

export interface TestSetResult {
  passed?: boolean;
  accepted?: number;
  rejected?: number;
  message?: string;
  testSetId?: string;
  results?: { type?: string; fullNumber?: string; status?: string; documentKey?: string; errors?: { code: string; message: string }[]; message?: string }[];
}

export interface InvoiceLineDraft {
  description: string;
  quantity: number;
  /** Centavos, IVA incluido. */
  unitPriceGross: number;
  discountGross?: number;
  taxCode: TaxCode;
  sku?: string;
}

export interface InvoiceRequest {
  orderIds?: string[];
  customerId?: string;
  finalConsumer?: boolean;
  lines?: InvoiceLineDraft[];
  retentions?: RetentionInput;
  paymentMeans: PaymentMeans;
  dueDate?: string;
  notes?: string;
}

export interface PreviewParty {
  name: string;
  idType?: string;
  idNumber?: string;
  dv?: number | null;
  email?: string | null;
  finalConsumer?: boolean;
}

export interface InvoicePreview {
  customer: PreviewParty | null;
  lines: (InvoiceLineDraft & { lineNumber: number; base: number; tax: number; gross: number; rate: number; scheme: 'IVA' | 'INC' | null })[];
  taxSubtotals: TaxSubtotal[];
  withholdings: WithholdingResult[];
  lineExtension: number;
  taxTotal: number;
  ivaTotal: number;
  incTotal: number;
  payable: number;
  withholdingTotal: number;
  netAfterWithholdings: number;
  warnings: string[];
}

export interface EDocListItem {
  id: string;
  type: EDocumentType;
  status: EDocStatus;
  prefix?: string | null;
  number?: number | string | null;
  fullNumber?: string | null;
  issuedAt?: string | null;
  createdAt: string;
  customerName?: string | null;
  customer?: PartyView | null;
  payable: number;
}

/** Datos fiscales tal como los devuelve el backend (todo opcional para degradar con gracia). */
export type PartyView = Partial<Omit<FiscalParty, 'dv'>> & { id?: string; dv?: number | null };

export interface EDocEvent {
  id?: string;
  type?: string;
  status?: EDocStatus | string;
  message?: string | null;
  createdAt: string;
}

export interface EDocLine extends InvoiceLineDraft {
  lineNumber: number;
  base: number;
  tax: number;
  gross?: number;
  rate?: number;
  scheme?: 'IVA' | 'INC' | null;
  /** Unidades ya devueltas con notas crédito (si el backend lo informa). */
  creditedQuantity?: number;
}

export interface EDocument extends EDocListItem {
  cufe: string | null;
  qrData: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  paymentMeans?: PaymentMeans | null;
  dueDate?: string | null;
  notes?: string | null;
  environment?: ProviderEnvironment | null;
  seller?: PartyView | null;
  lines: EDocLine[];
  taxSubtotals: TaxSubtotal[];
  withholdings: WithholdingResult[];
  lineExtension: number;
  taxTotal: number;
  ivaTotal: number;
  incTotal: number;
  withholdingTotal?: number;
  netAfterWithholdings?: number;
  events: EDocEvent[];
  /** Notas crédito/débito asociadas (en una factura) o factura de referencia (en una nota). */
  relatedNotes?: EDocListItem[];
  reference?: EDocListItem | null;
  /** Saldo que aún se puede acreditar (centavos). */
  balance?: number | null;
  orderIds?: string[];
  reason?: string | null;
  description?: string | null;
}

export interface CreditNoteInput {
  reason: string;
  description: string;
  full?: boolean;
  lines?: { lineNumber: number; quantity: number }[];
}

export interface DebitNoteInput {
  reason: string;
  description: string;
  lines: { description: string; quantity: number; unitPriceGross: number; taxCode: TaxCode }[];
}

export interface EInvoicingReport {
  invoicedTotal: number;
  documents: number;
  ivaTotal: number;
  incTotal: number;
  creditNotesTotal: number;
  debitNotesTotal: number;
  rejected: number;
  byDay: { date: string; total: number; documents?: number }[];
  byTax: { scheme: string; rate: number; base: number; tax: number }[];
}

const P = '/einvoicing';

export const einvoicingApi = {
  settings: (silent = false) => http.get<EInvoicingSettings>(`${P}/settings`, { silent }),
  /** Sin `party`: solo conservación y retenciones (los datos del emisor se editan en Configuración › Datos fiscales). */
  saveSettings: (body: { party?: FiscalParty; retentionYears?: number; retentionDefaults?: RetentionDefaults }) => http.put<EInvoicingSettings>(`${P}/settings`, body),
  saveProvider: (body: ProviderInput) => http.put<EInvoicingSettings>(`${P}/settings/provider`, body),
  setEnablement: (step: EnablementStep, body: { status: EnablementStatus; notes?: string }) => http.patch<EnablementItem>(`${P}/enablement/${step}`, body),
  runTestSet: () => http.post<TestSetResult>(`${P}/enablement/test-set`),
  resolutions: (silent = false) => http.get<Resolution[]>(`${P}/resolutions`, { silent }),
  createResolution: (body: unknown) => http.post<Resolution>(`${P}/resolutions`, body),
  activateResolution: (id: string) => http.post<Resolution>(`${P}/resolutions/${id}/activate`),
  fiscalYears: () => http.get<unknown[]>(`${P}/fiscal-years`),
  customerFiscal: (id: string) => http.get<(FiscalParty & { dv?: number }) | null>(`${P}/customers/${id}/fiscal`, { silent: true }),
  saveCustomerFiscal: (id: string, body: FiscalParty) => http.put<FiscalParty>(`${P}/customers/${id}/fiscal`, body),
  preview: (body: InvoiceRequest) => http.post<InvoicePreview>(`${P}/invoices/preview`, body),
  create: (body: InvoiceRequest, key: string) => http.post<EDocument>(`${P}/invoices`, body, { headers: { 'Idempotency-Key': key } }),
  list: (params: Record<string, unknown>) => http.get<Paged<EDocListItem>>(`${P}/invoices`, { params }),
  get: (id: string, silent = false) => http.get<EDocument>(`${P}/invoices/${id}`, { silent }),
  retry: (id: string) => http.post<EDocument>(`${P}/invoices/${id}/retry`),
  pdf: (id: string) => http.get<{ url: string }>(`${P}/invoices/${id}/pdf`),
  xml: (id: string) => http.get<{ url: string }>(`${P}/invoices/${id}/xml`),
  send: (id: string, body: { email?: string; chat?: boolean }) => http.post<unknown>(`${P}/invoices/${id}/send`, body),
  creditNote: (id: string, body: CreditNoteInput) => http.post<EDocument>(`${P}/invoices/${id}/credit-notes`, body),
  debitNote: (id: string, body: DebitNoteInput) => http.post<EDocument>(`${P}/invoices/${id}/debit-notes`, body),
  report: (from: string, to: string) => http.get<EInvoicingReport>(`${P}/reports`, { params: { from, to } }),
};

// ───────────────────────── Acceso por rol y plan ─────────────────────────

export const EINVOICE_VIEWERS: Role[] = ['OWNER', 'ADMIN', 'ACCOUNTANT', 'READONLY'];
export const EINVOICE_EMITTERS: Role[] = ['OWNER', 'ADMIN', 'ACCOUNTANT'];

/**
 * Nivel de acceso al módulo:
 *  - hidden: el rol no ve facturación.
 *  - locked: el rol la vería, pero el plan no la incluye (se muestra la invitación a mejorar).
 *  - view: solo consulta (Solo lectura).
 *  - emit: puede emitir facturas y notas.
 */
export type EInvoiceAccess = 'hidden' | 'locked' | 'view' | 'emit';
export function einvoiceAccess(role: Role | null | undefined, features: readonly PlanFeature[] | null | undefined): EInvoiceAccess {
  if (!role || !EINVOICE_VIEWERS.includes(role)) return 'hidden';
  if (!features?.includes('eInvoicing')) return 'locked';
  return EINVOICE_EMITTERS.includes(role) ? 'emit' : 'view';
}

// ───────────────────────── Dinero ─────────────────────────

/** Centavos → "$12.345" (o "$12.345,50" si hay centavos). */
export function formatCents(value: number | null | undefined): string {
  const n = Math.round(Number(value ?? 0));
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(n);
  const cents = abs % 100;
  return `${sign}${formatCOP(Math.floor(abs / 100))}${cents ? `,${String(cents).padStart(2, '0')}` : ''}`;
}

/** Pesos escritos por el usuario (admite "12.345,5" o 12345.5) → centavos enteros. */
export function pesosToCents(value: number | string | null | undefined): number {
  if (value === null || value === undefined || value === '') return 0;
  const n = typeof value === 'number' ? value : Number(String(value).replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

// ───────────────────────── Estados y documentos ─────────────────────────

export function edocVariant(s: EDocStatus | string): 'default' | 'primary' | 'success' | 'warning' | 'danger' {
  if (s === 'ACCEPTED') return 'success';
  if (s === 'REJECTED') return 'danger';
  if (s === 'QUEUED' || s === 'SENT') return 'warning';
  if (s === 'VOIDED') return 'default';
  return 'primary';
}

/** Estados en los que el documento todavía puede cambiar (se consulta periódicamente). */
export const PENDING_STATUSES: EDocStatus[] = ['QUEUED', 'SENT'];
export const isPending = (s: EDocStatus | string | null | undefined) => !!s && (PENDING_STATUSES as string[]).includes(s);

export function docNumber(d: Pick<EDocListItem, 'fullNumber' | 'prefix' | 'number'>): string {
  if (d.fullNumber) return d.fullNumber;
  if (d.number === null || d.number === undefined || d.number === '') return 'Sin número';
  return `${d.prefix ?? ''}${d.number}`;
}

export const PAYMENT_MEANS_LABELS: Record<PaymentMeans, string> = {
  CASH: 'Efectivo',
  TRANSFER: 'Transferencia',
  CARD: 'Tarjeta',
  CREDIT: 'Crédito (a plazo)',
};

export const ENABLEMENT_STATUS_LABELS: Record<EnablementStatus, string> = { PENDING: 'Pendiente', IN_PROGRESS: 'En curso', DONE: 'Listo' };

// ───────────────────────── Resoluciones ─────────────────────────

export interface ResolutionAlert {
  id: string;
  kind: 'range' | 'expiry' | 'expired';
  message: string;
}

/** Alertas de una resolución activa: rango usado ≥ 90 % o vigencia ≤ 30 días. */
export function resolutionAlerts(list: Resolution[]): ResolutionAlert[] {
  const out: ResolutionAlert[] = [];
  for (const r of list) {
    if (!r.active) continue;
    const name = `${r.prefix ? `${r.prefix} · ` : ''}resolución ${r.resolutionNumber}`;
    if (r.usedPct >= NUMBERING_ALERT_USED_PCT) {
      out.push({ id: `${r.id}-range`, kind: 'range', message: `La numeración ${name} ya usó el ${Math.round(r.usedPct)} % del rango. Solicita una nueva resolución en la DIAN.` });
    }
    if (r.daysToExpire < 0) out.push({ id: `${r.id}-expired`, kind: 'expired', message: `La ${name} está vencida. No podrás emitir con ella.` });
    else if (r.daysToExpire <= RESOLUTION_ALERT_DAYS) {
      out.push({ id: `${r.id}-expiry`, kind: 'expiry', message: `La ${name} vence ${r.daysToExpire === 0 ? 'hoy' : `en ${r.daysToExpire} día${r.daysToExpire === 1 ? '' : 's'}`}.` });
    }
  }
  return out;
}

// ───────────────────────── Idempotencia ─────────────────────────

/**
 * Clave de idempotencia por envío de formulario: se reutiliza en los reintentos del MISMO cuerpo
 * (p. ej. si se cayó la red) y se renueva cuando cambia el contenido o después de un envío exitoso.
 */
export function createIdempotencyKeeper(generate: () => string = () => crypto.randomUUID()) {
  let key: string | null = null;
  let signature: string | null = null;
  return {
    keyFor(body: unknown): string {
      const sig = JSON.stringify(body);
      if (!key || sig !== signature) {
        key = generate();
        signature = sig;
      }
      return key;
    },
    /** Llamar cuando el servidor confirmó el documento: el siguiente envío será uno nuevo. */
    done() {
      key = null;
      signature = null;
    },
    get current() {
      return key;
    },
  };
}

// ───────────────────────── Notas ─────────────────────────

/** Unidades que aún se pueden devolver de una línea. */
export const remainingQty = (l: Pick<EDocLine, 'quantity' | 'creditedQuantity'>) => Math.max(0, l.quantity - (l.creditedQuantity ?? 0));

/** Acota la cantidad de una línea de nota crédito entre 0 y lo que queda por devolver. */
export function clampCreditQty(value: number | null | undefined, line: Pick<EDocLine, 'quantity' | 'creditedQuantity'>): number {
  const n = Math.floor(Number(value ?? 0));
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(n, remainingQty(line));
}

/** Totales estimados de una nota crédito parcial (el descuento de la línea se prorratea). */
export function creditNoteEstimate(lines: EDocLine[], qty: Record<number, number>): InvoiceTotals | null {
  const input: InvoiceLineInput[] = [];
  for (const l of lines) {
    const q = clampCreditQty(qty[l.lineNumber], l);
    if (!q) continue;
    const discount = l.discountGross ? Math.round((l.discountGross * q) / l.quantity) : 0;
    input.push({ description: l.description, quantity: q, unitPriceGross: l.unitPriceGross, discountGross: discount, taxCode: l.taxCode });
  }
  return input.length ? computeInvoice(input) : null;
}

/** Estimado local (instantáneo) mientras se edita; la confirmación siempre usa la vista previa del servidor. */
export function safeEstimate(lines: InvoiceLineInput[], retentions?: RetentionInput): InvoiceTotals | null {
  const valid = lines.filter((l) => l.description.trim() && l.quantity > 0);
  if (!valid.length) return null;
  try {
    return computeInvoice(valid, { retentions });
  } catch {
    return null;
  }
}

// ───────────────────────── Municipios (DANE) ─────────────────────────

export const DANE_CITIES: { code: string; name: string; department: string }[] = [
  { code: '11001', name: 'Bogotá D.C.', department: 'Bogotá' },
  { code: '05001', name: 'Medellín', department: 'Antioquia' },
  { code: '76001', name: 'Cali', department: 'Valle del Cauca' },
  { code: '08001', name: 'Barranquilla', department: 'Atlántico' },
  { code: '13001', name: 'Cartagena', department: 'Bolívar' },
  { code: '68001', name: 'Bucaramanga', department: 'Santander' },
  { code: '66001', name: 'Pereira', department: 'Risaralda' },
  { code: '17001', name: 'Manizales', department: 'Caldas' },
  { code: '54001', name: 'Cúcuta', department: 'Norte de Santander' },
  { code: '73001', name: 'Ibagué', department: 'Tolima' },
  { code: '47001', name: 'Santa Marta', department: 'Magdalena' },
  { code: '50001', name: 'Villavicencio', department: 'Meta' },
  { code: '52001', name: 'Pasto', department: 'Nariño' },
  { code: '23001', name: 'Montería', department: 'Córdoba' },
  { code: '41001', name: 'Neiva', department: 'Huila' },
  { code: '63001', name: 'Armenia', department: 'Quindío' },
  { code: '19001', name: 'Popayán', department: 'Cauca' },
  { code: '20001', name: 'Valledupar', department: 'Cesar' },
  { code: '70001', name: 'Sincelejo', department: 'Sucre' },
  { code: '15001', name: 'Tunja', department: 'Boyacá' },
];

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

export function searchDaneCities(q: string) {
  const t = fold(q.trim());
  if (!t) return DANE_CITIES;
  return DANE_CITIES.filter((c) => c.code.startsWith(t) || fold(c.name).includes(t) || fold(c.department).includes(t));
}

export const daneCityName = (code: string | null | undefined) => DANE_CITIES.find((c) => c.code === code)?.name ?? null;

/** Ruta del módulo para un pedido facturado. */
export const invoiceRoute = (id: string) => ({ name: 'einvoice', params: { id } });
