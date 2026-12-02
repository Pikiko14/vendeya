import {
  allowedRadianEvents,
  baseQuantity,
  computePurchaseLine,
  fractionalQuantityMessage,
  quantityMilli,
  EXPENSE_CATEGORIES,
  PURCHASE_TAX_CODES,
  RADIAN_EVENT_CODES,
  RADIAN_EVENTS,
  thirdPartyDocFromIdType,
  type FiscalMissingItem,
  type ExpenseCategory,
  type PaymentMethodOut,
  type PaymentStatus,
  type PlanFeature,
  type PurchaseTaxCode,
  type RadianClaimReason,
  type RadianEventCode,
  type ReteIvaAgentType,
  type ReteIvaDecision,
  type ReceivedStatus,
  type Role,
  type SupportAdjustmentReason,
  type WithholdingConcept,
  type WithholdingKind,
} from '@vendeya/shared';
import { api, http } from '@/lib/api';
import { downloadFile, idempotencyKey } from '@/lib/download';
import { ApiError, toApiError } from '@/lib/errors';
import type { Paged } from '@/lib/types';

/**
 * Compras y gastos (contabilidad fase 2, planes Pro y Distribuidor).
 * Contrato: `/api/purchases` (pesos enteros), `/api/einvoicing/received` (pesos y centavos) y
 * `/api/einvoicing/support-documents` (CENTAVOS).
 */

// ───────────────────────── Roles y acceso ─────────────────────────

/** Registran y pagan. */
export const PUR_WRITERS: Role[] = ['OWNER', 'ADMIN', 'ACCOUNTANT'];
/** Consultan (incluye solo lectura). */
export const PUR_VIEWERS: Role[] = ['OWNER', 'ADMIN', 'ACCOUNTANT', 'READONLY'];
/** Ven compras (el bodeguero sin costos). */
export const PUR_INVOICE_VIEWERS: Role[] = [...PUR_VIEWERS, 'WAREHOUSE'];
/** Confirman la recepción de la mercancía. */
export const PUR_RECEIVERS: Role[] = [...PUR_WRITERS, 'WAREHOUSE'];
/** Caja menor (los que no consultan solo ven y operan los fondos a su cargo). */
export const PUR_PETTY_CASH: Role[] = [...PUR_VIEWERS, 'WAREHOUSE', 'CASHIER', 'SELLER'];
/** Todos los que pueden entrar a la sección. */
export const PUR_ALL: Role[] = PUR_PETTY_CASH;

/**
 * hidden: no aparece · locked: fuera del plan · manage: registra y paga · view: solo consulta ·
 * receive: bodeguero (recibe mercancía, sin costos) · pettyCash: solo su caja menor.
 */
export type PurchasesAccess = 'hidden' | 'locked' | 'manage' | 'view' | 'receive' | 'pettyCash';

export function purchasesAccess(role: Role | null | undefined, features: readonly PlanFeature[] | null | undefined): PurchasesAccess {
  if (!role || !PUR_ALL.includes(role)) return 'hidden';
  const inPlan = !!features?.includes('accounting');
  if (!inPlan) return PUR_VIEWERS.includes(role) ? 'locked' : 'hidden';
  if (PUR_WRITERS.includes(role)) return 'manage';
  if (role === 'READONLY') return 'view';
  if (role === 'WAREHOUSE') return 'receive';
  return 'pettyCash';
}

// ───────────────────────── Tipos ─────────────────────────

export interface QuickSupplier {
  docType: string;
  docNumber: string;
  name: string;
  personType?: 'NATURAL' | 'JURIDICA';
  regime?: 'RESPONSABLE_IVA' | 'NO_RESPONSABLE_IVA' | 'SIMPLE';
  responsibilities?: string[];
  email?: string;
  phone?: string;
  /** Declara renta (null = no sabemos). */
  declarant?: boolean | null;
}

export interface PurchaseSettings {
  withholdingAgent: boolean;
  reteIvaAgent: boolean;
  /** Por qué practicas ReteIVA (null = según el RUT). */
  reteIvaAgentType?: ReteIvaAgentType | null;
  effectiveReteIvaAgentType?: ReteIvaAgentType | null;
  reteIvaAgentTypes?: { value: ReteIvaAgentType; label: string; help: string }[];
  reteIcaPerMil: number;
  reteIcaMinGoodsUvt?: number;
  reteIcaMinServicesUvt?: number;
  ivaDeductible: boolean;
  accountingConfigured: boolean;
  /** Datos fiscales que faltan (se completan en Configuración › Datos fiscales). */
  fiscalMissing?: FiscalMissingItem[];
  expenseCategories: {
    category: ExpenseCategory;
    label: string;
    defaultAccountCode: string;
    withholdingConcept: WithholdingConcept;
    account: { id: string; code: string; name: string; friendlyName?: string | null } | null;
  }[];
  withholdingYear?: {
    year: number;
    uvt: number;
    reteivaRate: number;
    verified: boolean;
    period?: { from: string; label: string; source: string; verified: boolean };
    concepts: { concept: WithholdingConcept; label: string; baseUvt: number; basePesos: number; rate: number; naturalRate?: number; nonDeclarantRate?: number; highAmountUvt?: number; highAmountRate?: number; aiu?: boolean; verified: boolean }[];
  };
}

export interface PurchaseLineInput {
  variantId?: string;
  description?: string;
  expenseCategory?: ExpenseCategory;
  accountId?: string;
  /** Cantidad en la unidad de compra (hasta 3 decimales con `saleUnitId`, p. ej. 12,5 kg). */
  quantity: number;
  /** Unidad de compra del producto (de GET /purchases/units). Unidades de inventario = cantidad × factor. */
  saleUnitId?: string;
  /** Costo por unidad de compra, sin IVA. */
  unitCost: number;
  discount?: number;
  taxCode: PurchaseTaxCode;
  withholdingConcept?: WithholdingConcept;
  /** Vigilancia, aseo y temporales: valor del AIU (base de la retención). */
  aiuBase?: number;
  supplierCode?: string;
  barcode?: string;
}

export interface WithholdingInput {
  kind: WithholdingKind;
  concept?: WithholdingConcept | null;
  base: number;
  rate: number;
}

export interface PurchaseInvoiceInput {
  thirdPartyId?: string;
  supplier?: QuickSupplier;
  supplierInvoiceNumber: string;
  issueDate: string;
  dueDate?: string;
  locationId: string;
  cufe?: string;
  receivedDocumentId?: string;
  pendingReception?: boolean;
  notes?: string;
  lines: PurchaseLineInput[];
  withholdings?: WithholdingInput[];
}

export interface WithholdingView {
  kind: WithholdingKind;
  concept: WithholdingConcept | null;
  label: string;
  base: number;
  rate: number;
  amount: number;
}

export interface PurchasePreview {
  lines: { base: number; tax: number; deductibleIva: number; nonDeductibleTax: number; total: number; withholdingConcept?: WithholdingConcept | null }[];
  withholdings: WithholdingView[];
  totals: { subtotal: number; discount: number; tax: number; deductibleIva: number; nonDeductibleTax: number; total: number; withholding: number; payable: number };
  suggestSupportDocument: boolean;
  /** Por qué se sugiere (o no) la ReteIVA. */
  reteIva?: ReteIvaDecision;
  /** Avisos de las retenciones (declarante desconocido, AIU, art. 383). */
  notes?: string[];
  period?: { from: string; label: string; source: string; verified: boolean };
}

/** Unidades de compra de un producto (GET /purchases/units). */
export interface PurchaseUnits {
  variantId: string;
  productId: string;
  baseUnitName: string;
  units: { id: string; name: string; factor: number; isDefault: boolean }[];
}

/** Persona del equipo para la caja menor (GET /purchases/team). */
export interface TeamMember {
  id: string;
  name: string;
  role: Role;
}

export interface PurchaseListItem {
  id: string;
  type: 'INVOICE' | 'EXPENSE';
  status: string;
  statusLabel?: string;
  paymentStatus?: PaymentStatus;
  paymentStatusLabel?: string;
  supplier: { id: string; name: string } | null;
  supplierInvoiceNumber: string | null;
  issueDate: string;
  dueDate?: string | null;
  expenseCategory?: ExpenseCategory | null;
  total?: number;
  payable?: number;
  balance?: number;
  locationId: string | null;
  /** Número de líneas (o las líneas, en la vista del bodeguero). */
  lines?: number | WarehouseLine[];
  receivedAt?: string | null;
  suggestSupportDocument?: boolean;
}

export interface WarehouseLine {
  id: string;
  lineNo: number;
  variantId: string | null;
  description: string | null;
  /** Cantidad en la unidad de compra (puede tener decimales). */
  quantity: number;
  /** Unidades del inventario. */
  baseQuantity?: number;
  unitName?: string | null;
  unitFactor?: number;
  supplierCode?: string | null;
  barcode?: string | null;
}

export interface PurchaseLineView extends WarehouseLine {
  expenseCategory?: ExpenseCategory | null;
  expenseCategoryLabel?: string | null;
  accountId?: string | null;
  unitCost?: number;
  discount?: number;
  taxCode?: PurchaseTaxCode;
  base?: number;
  tax?: number;
  deductibleIva?: number;
  nonDeductibleTax?: number;
  total?: number;
  withholdingConcept?: WithholdingConcept | null;
  /** Devuelto, en la unidad de compra. */
  returnedQty?: number;
  returnedBaseQty?: number;
  creditedBase?: number;
}

export interface Attachment {
  name: string;
  contentType?: string;
  uploadedAt?: string;
  url?: string | null;
}

export interface PurchaseInvoice {
  id: string;
  type: 'INVOICE' | 'EXPENSE';
  typeLabel?: string;
  status: string;
  statusLabel?: string;
  paymentStatus?: PaymentStatus;
  paymentStatusLabel?: string;
  supplier: { id: string; name: string; docType?: string; docNumber?: string; displayDocument?: string; personType?: string | null; regime?: string | null; responsibilities?: string[] } | null;
  supplierInvoiceNumber: string | null;
  issueDate: string;
  dueDate?: string | null;
  locationId: string | null;
  cufe?: string | null;
  receivedDocumentId?: string | null;
  stockEntryId?: string | null;
  convertedFromEntry?: boolean;
  expenseCategory?: ExpenseCategory | null;
  expenseCategoryLabel?: string | null;
  notes?: string | null;
  subtotal?: number;
  discountTotal?: number;
  taxTotal?: number;
  deductibleIva?: number;
  nonDeductibleTax?: number;
  total?: number;
  withholdings?: WithholdingView[];
  withholdingTotal?: number;
  payable?: number;
  paidTotal?: number;
  creditedTotal?: number;
  balance?: number;
  paidAtRegistration?: boolean;
  receivedAt?: string | null;
  voidedAt?: string | null;
  voidReason?: string | null;
  suggestSupportDocument?: boolean;
  attachments?: Attachment[];
  lines: PurchaseLineView[];
  payments?: { paymentId: string; date: string; amount: number; status: string; reference?: string | null }[];
  creditNotes?: { id: string; supplierNoteNumber: string; issueDate: string; total: number; payableReduction: number }[];
  accounting?: { kind: string; status: string; voucherId: string | null; reason: string | null }[];
}

export interface UnlinkedEntry {
  id: string;
  date: string;
  reference: string | null;
  locationId: string | null;
  supplierId: string | null;
  total: number;
  items: number;
  accountingStatus: string | null;
  provisionalVoucherId: string | null;
}

export interface CreditNoteInput {
  invoiceId: string;
  supplierNoteNumber: string;
  issueDate: string;
  reason: string;
  cufe?: string;
  returnStock: boolean;
  lines: { invoiceLineId: string; quantity?: number; amount?: number }[];
}

export interface ExpenseInput {
  date: string;
  category: ExpenseCategory;
  amount: number;
  iva?: number;
  description: string;
  thirdPartyId?: string;
  supplier?: QuickSupplier;
  supplierInvoiceNumber?: string;
  locationId?: string;
  accountId?: string;
  onCredit: boolean;
  dueDate?: string;
  fromAccountId?: string;
  method?: PaymentMethodOut;
}

export interface AiDraft {
  draft: { date?: string | null; amount?: number | null; iva?: number | null; category?: ExpenseCategory | null; description?: string | null; supplierName?: string | null; supplierDocument?: string | null; supplierInvoiceNumber?: string | null };
  confidence?: number | null;
  note?: string | null;
}

export interface PayablesSupplierRow {
  thirdPartyId: string;
  supplier: { id: string; name: string; docType?: string; docNumber?: string; dv?: number | null; displayDocument?: string } | null;
  balance: number;
  dueThisWeek: number;
  overdue: number;
  invoices: number;
  nextDueDate: string | null;
  link?: string;
}

export interface PayablesView {
  date: string;
  totals: { total: number; dueThisWeek: number; overdue: number; suppliers: number; invoices: number };
  message: string;
  suppliers: PayablesSupplierRow[];
}

export interface OpenInvoice {
  id: string;
  type: 'INVOICE' | 'EXPENSE';
  supplierInvoiceNumber: string | null;
  issueDate: string;
  dueDate: string;
  total: number;
  payable: number;
  paid: number;
  credited: number;
  balance: number;
  paymentStatus: PaymentStatus;
  paymentStatusLabel?: string;
}

export interface SupplierPayables {
  supplier: { id: string; name: string; docType?: string; displayDocument?: string; email?: string | null; phone?: string | null };
  balance: number;
  invoices: OpenInvoice[];
  payments: { id: string; date: string; amount: number; status: string; method?: string | null; reference?: string | null; invoices?: { invoiceId: string; amount: number }[] }[];
  creditNotes: { id: string; invoiceId?: string; number?: string; supplierNoteNumber?: string; issueDate: string; total: number; payableReduction: number }[];
}

export interface PaymentInput {
  thirdPartyId: string;
  date: string;
  fromAccountId?: string;
  method?: PaymentMethodOut;
  reference?: string;
  notes?: string;
  amount?: number;
  allocations?: { invoiceId: string; amount: number }[];
}

export interface AgingReport {
  date: string;
  buckets: { key: string; label: string }[];
  rows: ({ thirdPartyId: string; supplier: string; document: string; total: number; invoices: number } & Record<string, number | string>)[];
  totals: Record<string, number>;
}

export interface PettyCashFund {
  id: string;
  locationId: string;
  name: string;
  custodianUserId: string;
  custodianName: string | null;
  amount: number;
  balance: number;
  accountCode: string | null;
  active: boolean;
  pendingExpenses: { count: number; total: number };
}
export interface PettyCashMovement {
  id: string;
  type: string;
  typeLabel?: string;
  date: string;
  amount: number;
  iva?: number | null;
  category?: ExpenseCategory | null;
  categoryLabel?: string | null;
  description?: string | null;
  reimbursed?: boolean;
  counted?: number | null;
  expected?: number | null;
  attachments?: Attachment[];
}
export interface PettyCashFundDetail extends PettyCashFund {
  movements: PettyCashMovement[];
}

// Recepción de facturas electrónicas
export interface RadianEventView {
  id: string;
  code: RadianEventCode;
  name: string;
  short: string;
  explanation: string;
  reasonCode: string | null;
  reason: string | null;
  note: string | null;
  status: string;
  issuedAt?: string | null;
  createdAt: string;
}

export interface ReceivedLine {
  lineNumber: number;
  description: string;
  quantity: number;
  unitCode?: string;
  unitPrice: number;
  discount: number;
  subtotal: number;
  taxCode: string;
  ivaRate: number | null;
  iva: number;
  supplierCode: string | null;
  barcode: string | null;
  variantId: string | null;
  matchedBy: 'EQUIVALENCE' | 'BARCODE' | 'SKU' | null;
  variant: { id: string; sku: string; name: string } | null;
}

export interface ReceivedDocument {
  id: string;
  cufe: string;
  number: string;
  prefix?: string | null;
  issueDate: string;
  dueDate: string | null;
  currency: string;
  status: ReceivedStatus;
  statusLabel: string;
  supplier: {
    docType: string;
    docNumber: string;
    dv: number | null;
    name: string;
    tradeName?: string | null;
    personType?: 'NATURAL' | 'JURIDICA' | null;
    regime?: 'RESPONSABLE_IVA' | 'NO_RESPONSABLE_IVA' | 'SIMPLE' | null;
    responsibilities?: string[];
    email?: string | null;
    phone?: string | null;
    thirdPartyId?: string | null;
  };
  lines: ReceivedLine[];
  totals: { subtotal: number; iva: number; inc?: number; total: number; withholdings?: number; discounts?: number };
  withholdings?: { scheme: string; rate: number; base: number; amount: number }[];
  events: RadianEventView[];
  allowedEvents?: { code: RadianEventCode; name: string; short: string; explanation: string }[];
  decisionDeadline: string | null;
  purchaseInvoiceId: string | null;
  linked: boolean;
  warnings?: string[];
  duplicate?: boolean;
  dianValidated?: boolean | null;
  createdAt?: string;
  /** INVOICE (por defecto) | CREDIT_NOTE | DEBIT_NOTE. */
  kind?: ReceivedKind;
  kindLabel?: string;
  /** CUFE (factura) o CUDE (nota); el valor viene en `cufe`. */
  keyName?: 'CUFE' | 'CUDE';
  /** false en notas: los eventos RADIAN son solo para facturas. */
  radianApplies?: boolean;
  /** Notas: factura que corrigen (y su compra si ya está registrada). */
  reference?: ReceivedReference | null;
  discrepancy?: ReceivedDiscrepancy | null;
  purchaseCreditNoteId?: string | null;
  creditNoteDraft?: ReceivedCreditNoteDraft | null;
  debitNoteDraft?: ReceivedDebitNoteDraft | null;
}

export type ReceivedKind = 'INVOICE' | 'CREDIT_NOTE' | 'DEBIT_NOTE';

export interface ReceivedReference {
  number: string | null;
  cufe: string | null;
  issueDate: string | null;
  /** true si la factura ya está cargada en Facturas recibidas. */
  found: boolean;
  receivedDocumentId: string | null;
  /** Compra que registró la factura original (si ya se registró). */
  purchaseInvoiceId: string | null;
  total: number | null;
  status: string | null;
}

export interface ReceivedDiscrepancy {
  referenceId: string | null;
  code: string | null;
  label: string | null;
  description: string | null;
}

export interface ReceivedCreditNoteDraftLine {
  lineNumber: number;
  description: string;
  quantity: number;
  /** Valor sin IVA de la línea de la nota (pesos). */
  amount: number;
  invoiceLineId: string | null;
  invoiceLineDescription: string | null;
  mode: 'QUANTITY' | 'AMOUNT' | null;
  matchedBy: 'SUPPLIER_CODE' | 'BARCODE' | 'DESCRIPTION' | 'ONLY_LINE' | null;
  available: number | null;
  problem: string | null;
}

/** Borrador del API para `POST /purchases/credit-notes` (sobre la compra de la factura original). */
export interface ReceivedCreditNoteDraft {
  ready: boolean;
  blockers: string[];
  warnings: string[];
  invoiceId: string | null;
  returnStock: boolean;
  lines: ReceivedCreditNoteDraftLine[];
  body: CreditNoteInput | null;
}

/** Borrador del API para registrar la nota débito como compra nueva (`POST /purchases/invoices`). */
export interface ReceivedDebitNoteDraft {
  ready: boolean;
  blockers: string[];
  originalPurchaseInvoiceId: string | null;
  supplierInvoiceNumber: string;
  cufe: string;
  receivedDocumentId: string;
  issueDate: string;
  notes: string;
}

export interface ReceivedListItem {
  id: string;
  kind?: ReceivedKind;
  kindLabel?: string;
  referencedNumber?: string | null;
  purchaseCreditNoteId?: string | null;
  cufe: string;
  number: string;
  issueDate: string;
  dueDate: string | null;
  supplier: { docType: string; docNumber: string; dv: number | null; name: string };
  totals: { subtotal: number; iva: number; total: number };
  status: ReceivedStatus;
  statusLabel: string;
  purchaseInvoiceId: string | null;
  linked: boolean;
  createdAt?: string;
}

export interface BulkUploadResult {
  total: number;
  created: number;
  existing: number;
  failed: number;
  results: { fileName: string; ok: boolean; status: 'CREATED' | 'EXISTING' | 'ERROR'; document?: ReceivedDocument; error?: { message: string; code: string } }[];
}

export interface RadianEventInput {
  code: RadianEventCode;
  reason?: RadianClaimReason;
  note?: string;
}

// Documento soporte (CENTAVOS)
export interface SupportDocumentInput {
  thirdPartyId?: string;
  supplier?: { personType: 'NATURAL' | 'JURIDICA'; idType: string; idNumber: string; dv?: number; name: string; address?: string; cityCode?: string; email?: string; phone?: string; residency: 'RESIDENT' | 'NON_RESIDENT' };
  lines: { description: string; quantity: number; unitPrice: number; discount?: number; taxCode: string }[];
  purchaseDate?: string;
  paymentMeans: 'CASH' | 'TRANSFER' | 'CARD' | 'CREDIT';
  dueDate?: string;
  notes?: string;
  purchaseInvoiceId?: string;
}

export interface SupportDocumentItem {
  id: string;
  type: 'SUPPORT_DOCUMENT' | 'SUPPORT_ADJUSTMENT_NOTE';
  typeLabel?: string;
  status: string;
  statusLabel?: string;
  fullNumber: string | null;
  issueDate: string | null;
  supplier: { name: string; idType?: string; idNumber?: string } | null;
  payable: number;
  ivaTotal?: number;
  withholdingTotal?: number;
  cufe: string | null;
  relatedDocumentId?: string | null;
  purchaseInvoiceId?: string | null;
  thirdPartyId?: string | null;
  lastErrorCode?: string | null;
  lastErrorMessage?: string | null;
  createdAt?: string;
  lines?: { lineNumber?: number; description: string; quantity: number }[];
  warnings?: string[];
}

export interface AdjustmentNoteInput {
  reason: SupportAdjustmentReason;
  description: string;
  full?: boolean;
  lines?: { lineNumber: number; quantity: number }[];
}

// ───────────────────────── Cliente ─────────────────────────

const P = '/purchases';
const R = '/einvoicing/received';
const S = '/einvoicing/support-documents';
const clean = (f: Record<string, unknown>) => Object.fromEntries(Object.entries(f).filter(([, v]) => v !== '' && v !== undefined && v !== null));

function paged<T>(r: T[] | Partial<Paged<T>>, pageSize = 20): Paged<T> {
  if (Array.isArray(r)) return { items: r, total: r.length, page: 1, pageSize, pages: 1 };
  const items = r.items ?? [];
  const size = r.pageSize ?? pageSize;
  const total = r.total ?? items.length;
  return { items, total, page: r.page ?? 1, pageSize: size, pages: r.pages ?? Math.max(1, Math.ceil(total / size)) };
}

async function upload<T>(url: string, files: File[], field: string) {
  const fd = new FormData();
  for (const f of files) fd.append(field, f);
  const r = await api.post<T>(url, fd);
  return r.data;
}

export const purchasesApi = {
  settings: () => http.get<PurchaseSettings>(`${P}/settings`, { silent: true }),
  saveSettings: (b: Partial<Pick<PurchaseSettings, 'withholdingAgent' | 'reteIvaAgent' | 'reteIvaAgentType' | 'reteIcaPerMil' | 'reteIcaMinGoodsUvt' | 'reteIcaMinServicesUvt' | 'ivaDeductible'>> & { expenseAccounts?: { category: ExpenseCategory; accountId: string }[] }) =>
    http.put<PurchaseSettings>(`${P}/settings`, b),
  /** Unidades de compra (kg, litro, caja…) de los productos. */
  units: (variantIds: string[]) => (variantIds.length ? http.get<PurchaseUnits[]>(`${P}/units`, { params: { variantIds: variantIds.join(',') }, silent: true }) : Promise.resolve([] as PurchaseUnits[])),
  /** Personas activas del equipo (responsable de caja menor): id, nombre y rol. */
  team: () => http.get<TeamMember[]>(`${P}/team`),

  invoices: (params: Record<string, unknown>) => http.get<Paged<PurchaseListItem>>(`${P}/invoices`, { params: clean(params) }).then((r) => paged(r)),
  invoice: (id: string) => http.get<PurchaseInvoice>(`${P}/invoices/${id}`),
  preview: (b: PurchaseInvoiceInput) => http.post<PurchasePreview>(`${P}/invoices/preview`, b, { silent: true }),
  create: (b: PurchaseInvoiceInput) => http.post<PurchaseInvoice>(`${P}/invoices`, b),
  receive: (id: string) => http.post<PurchaseInvoice>(`${P}/invoices/${id}/receive`),
  void: (id: string, reason: string) => http.post<PurchaseInvoice>(`${P}/invoices/${id}/void`, { reason }),
  attach: (id: string, file: File) => upload<{ attachments: Attachment[] }>(`${P}/invoices/${id}/attachments`, [file], 'file'),
  unlinkedEntries: () => http.get<UnlinkedEntry[]>(`${P}/unlinked-entries`),
  convertEntry: (entryId: string, b: Record<string, unknown>) => http.post<PurchaseInvoice>(`${P}/invoices/from-entry/${entryId}`, b),

  creditNotes: (params: { invoiceId?: string; thirdPartyId?: string }) => http.get<unknown>(`${P}/credit-notes`, { params: clean(params) }),
  createCreditNote: (b: CreditNoteInput) => http.post<{ id: string; total: number; payableReduction: number }>(`${P}/credit-notes`, b),
  /** Una nota crédito (para llegar a su compra desde los enlaces de Impuestos). */
  creditNote: (id: string) => http.get<{ id: string; invoiceId: string | null }>(`${P}/credit-notes/${encodeURIComponent(id)}`),

  expenses: (params: Record<string, unknown>) => http.get<Paged<PurchaseListItem>>(`${P}/expenses`, { params: clean(params) }).then((r) => paged(r)),
  createExpense: (b: ExpenseInput) => http.post<PurchaseInvoice>(`${P}/expenses`, b),
  aiDraft: (file: File) => upload<AiDraft>(`${P}/expenses/ai-draft`, [file], 'file'),

  payables: (estado?: string) => http.get<PayablesView>(`${P}/payables`, { params: clean({ estado }) }),
  supplierPayables: (thirdPartyId: string) => http.get<SupplierPayables>(`${P}/payables/${thirdPartyId}`),
  pay: (b: PaymentInput) => http.post<{ id: string; amount: number }>(`${P}/payments`, b),
  voidPayment: (id: string, reason: string) => http.post(`${P}/payments/${id}/void`, { reason }),
  aging: (date: string) => http.get<AgingReport>(`${P}/aging`, { params: { date } }),
  downloadAging: (date: string) => downloadFile(`${P}/aging`, `cuentas-por-pagar-${date}.xlsx`, { date, format: 'xlsx' }),

  funds: () => http.get<PettyCashFund[]>(`${P}/petty-cash/funds`),
  fund: (id: string) => http.get<PettyCashFundDetail>(`${P}/petty-cash/funds/${id}`),
  createFund: (b: { locationId: string; name: string; custodianUserId: string; amount: number; date?: string; fromAccountId?: string; method?: PaymentMethodOut }) => http.post<PettyCashFund>(`${P}/petty-cash/funds`, b),
  updateFund: (id: string, b: { name?: string; custodianUserId?: string; active?: boolean }) => http.patch<PettyCashFund>(`${P}/petty-cash/funds/${id}`, b),
  fundExpense: (id: string, b: { date: string; category: ExpenseCategory; amount: number; iva?: number; description: string; thirdPartyId?: string }) => http.post<PettyCashMovement>(`${P}/petty-cash/funds/${id}/expenses`, b),
  attachMovement: (movementId: string, file: File) => upload<{ attachments: Attachment[] }>(`${P}/petty-cash/movements/${movementId}/attachments`, [file], 'file'),
  reimburse: (id: string, b: { date?: string; fromAccountId?: string; method?: PaymentMethodOut }) => http.post<{ reimbursementId: string; total: number; expenses: number; fund: PettyCashFundDetail }>(`${P}/petty-cash/funds/${id}/reimburse`, b),
  count: (id: string, b: { counted: number; date?: string; notes?: string }) => http.post<{ countId: string; expected: number; counted: number; difference: number; message: string }>(`${P}/petty-cash/funds/${id}/count`, b),
};

export const receptionApi = {
  upload: (file: File) => upload<ReceivedDocument>(`${R}/upload`, [file], 'file'),
  uploadBulk: (files: File[]) => upload<BulkUploadResult>(`${R}/upload/bulk`, files, 'files'),
  list: (params: Record<string, unknown>) => http.get<Paged<ReceivedListItem>>(R, { params: clean(params) }).then((r) => paged(r)),
  get: (id: string) => http.get<ReceivedDocument>(`${R}/${id}`),
  original: (id: string) => http.get<{ url: string; expiresIn: number; fileName: string; format: string }>(`${R}/${id}/original`),
  sendEvent: (id: string, b: RadianEventInput) => http.post<ReceivedDocument>(`${R}/${id}/events`, b),
};

export const supportDocsApi = {
  readiness: () => http.get<{ ready: boolean; issues: string[] }>(`${S}/readiness`, { silent: true }),
  list: (params: Record<string, unknown>) => http.get<Paged<SupportDocumentItem>>(S, { params: clean(params) }).then((r) => paged(r)),
  get: (id: string) => http.get<SupportDocumentItem>(`${S}/${id}`),
  create: (b: SupportDocumentInput, key = idempotencyKey()) => http.post<SupportDocumentItem>(S, b, { headers: { 'Idempotency-Key': key } }),
  adjust: (id: string, b: AdjustmentNoteInput, key = idempotencyKey()) => http.post<SupportDocumentItem>(`${S}/${id}/adjustment-notes`, b, { headers: { 'Idempotency-Key': key } }),
  retry: (id: string) => http.post<SupportDocumentItem>(`${S}/${id}/retry`),
  fileUrl: (id: string, kind: 'pdf' | 'xml') => http.get<{ url: string; expiresIn: number }>(`${S}/${id}/${kind}`),
};

// ───────────────────────── Utilidades ─────────────────────────

/** Fecha local de Colombia (AAAA-MM-DD). */
export function todayISO(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
/** Días entre hoy y el vencimiento (negativo = vencida). */
export function daysUntil(day: string | null | undefined, today = todayISO()): number | null {
  if (!day) return null;
  return Math.round((Date.parse(`${day.slice(0, 10)}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

export const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);
export const num = (v: unknown): number => (v === null || v === undefined || v === '' ? NaN : Number(v));

/** Medios de pago de salida con nombre amigable. */
export const METHOD_OUT_LABELS: Record<PaymentMethodOut, string> = {
  CASH: 'Efectivo (caja)',
  TRANSFER: 'Transferencia bancaria',
  CARD: 'Tarjeta',
  NEQUI: 'Nequi',
  DAVIPLATA: 'Daviplata',
  BRE_B: 'Bre-B',
};

export const TAX_OPTIONS = (['IVA_19', 'IVA_5', 'IVA_0', 'EXENTO', 'EXCLUIDO', 'INC_8'] as PurchaseTaxCode[]).map((k) => ({ value: k, label: PURCHASE_TAX_CODES[k].label }));
export const CATEGORY_OPTIONS = (Object.keys(EXPENSE_CATEGORIES) as ExpenseCategory[]).map((k) => ({ value: k, label: EXPENSE_CATEGORIES[k].label }));

export type BadgeVariant = 'default' | 'primary' | 'success' | 'warning' | 'danger' | 'outline';
export function paymentStatusVariant(s: string | null | undefined): BadgeVariant {
  if (s === 'PAID') return 'success';
  if (s === 'OVERDUE') return 'danger';
  if (s === 'DUE_SOON') return 'warning';
  return 'default';
}
export function receivedStatusVariant(s: string): BadgeVariant {
  if (s === 'ACCEPTED') return 'success';
  if (s === 'CLAIMED') return 'danger';
  if (s === 'RECEIVED') return 'warning';
  return 'primary';
}
export function dianStatusVariant(s: string): BadgeVariant {
  if (s === 'ACCEPTED') return 'success';
  if (s === 'REJECTED') return 'danger';
  if (s === 'VOIDED') return 'outline';
  return 'warning';
}

/** Explicación sencilla del vencimiento. */
export function dueText(day: string | null | undefined, balance = 1, today = todayISO()): string {
  if (!balance) return 'Pagada';
  const d = daysUntil(day, today);
  if (d === null) return '';
  if (d < 0) return `Vencida hace ${-d} día${d === -1 ? '' : 's'}`;
  if (d === 0) return 'Vence hoy';
  return `Vence en ${d} día${d === 1 ? '' : 's'}`;
}

// ── Formulario de compra ──

export interface DraftPurchaseLine {
  key: string;
  kind: 'product' | 'expense';
  variantId: string | null;
  variantLabel: string;
  description: string;
  expenseCategory: ExpenseCategory | '';
  quantity: number | null;
  unitCost: number | null;
  discount: number | null;
  taxCode: PurchaseTaxCode;
  supplierCode: string;
  barcode: string;
  /** Cantidad original (decimal) de la factura electrónica, si no es entera. */
  sourceQuantity?: number | null;
  /** Unidad de compra elegida (null = unidad del inventario) y su factor. */
  saleUnitId?: string | null;
  unitName?: string | null;
  unitFactor?: number;
  /** Unidades disponibles del producto (se cargan al elegirlo). */
  units?: PurchaseUnits | null;
}

let lineSeq = 0;
export function emptyPurchaseLine(kind: 'product' | 'expense' = 'product'): DraftPurchaseLine {
  lineSeq += 1;
  return { key: `pl${lineSeq}`, kind, variantId: null, variantLabel: '', description: '', expenseCategory: kind === 'expense' ? 'OTHER' : '', quantity: 1, unitCost: null, discount: null, taxCode: 'IVA_19', supplierCode: '', barcode: '', saleUnitId: null, unitName: null, unitFactor: 1, units: null };
}

/** Opciones del selector de unidad de una línea: la del inventario y las unidades del producto con su factor. */
export function unitOptions(l: Pick<DraftPurchaseLine, 'units'>): { value: string; label: string }[] {
  const u = l.units;
  const base = { value: '', label: u?.baseUnitName ?? 'Unidad' };
  return [base, ...(u?.units ?? []).filter((x) => x.factor > 1).map((x) => ({ value: x.id, label: `${x.name} (${x.factor.toLocaleString('es-CO')} ${u?.baseUnitName ?? 'und.'})` }))];
}

/** Aplica la unidad elegida (id de la unidad o '' para la del inventario). */
export function applyUnit(l: DraftPurchaseLine, saleUnitId: string | null) {
  const unit = saleUnitId ? l.units?.units.find((x) => x.id === saleUnitId) : null;
  l.saleUnitId = unit && unit.factor > 1 ? unit.id : null;
  l.unitName = unit && unit.factor > 1 ? unit.name : null;
  l.unitFactor = unit && unit.factor > 1 ? unit.factor : 1;
}

/** Cantidad válida: positiva y con máximo 3 decimales. */
export const isQty = (v: unknown): v is number => typeof v === 'number' && quantityMilli(v) !== null;

export function lineError(l: DraftPurchaseLine): string | null {
  const factor = l.unitFactor ?? 1;
  if (l.sourceQuantity && l.kind === 'product' && (!isQty(l.quantity) || baseQuantity(l.quantity, factor) === null))
    return `La factura trae ${l.sourceQuantity.toLocaleString('es-CO', { maximumFractionDigits: 3 })}: elige la unidad de compra (kg, litro…) o regístrala como gasto por el total`;
  if (l.kind === 'product' && !l.variantId) return 'Elige el producto del catálogo o cámbialo a gasto';
  if (l.kind === 'expense' && !l.description.trim()) return 'Escribe qué compraste';
  if (l.kind === 'expense' && !l.expenseCategory) return 'Elige la categoría';
  if (l.kind === 'expense') {
    if (!isInt(l.quantity) || l.quantity < 1) return 'En gastos la cantidad va entera: escribe 1 y el valor total';
  } else {
    if (!isQty(l.quantity)) return 'Escribe la cantidad (máximo 3 decimales)';
    if (baseQuantity(l.quantity, factor) === null) return fractionalQuantityMessage(l.quantity, l.unitName ?? l.units?.baseUnitName ?? 'unidades', factor);
  }
  if (!isInt(l.unitCost) || l.unitCost < 0) return l.unitName ? `Escribe el costo por ${l.unitName} en pesos enteros` : 'Escribe el costo por unidad en pesos enteros';
  const disc = l.discount ?? 0;
  if (!isInt(disc) || disc < 0) return 'El descuento va en pesos enteros';
  if (disc > Math.round(l.quantity * l.unitCost)) return 'El descuento supera el valor de la línea';
  return null;
}

/** Totales en vivo de una línea (o null si aún está incompleta). */
export function lineTotals(l: DraftPurchaseLine, ivaDeductible = true) {
  if (!isQty(l.quantity) || !isInt(l.unitCost) || l.unitCost < 0) return null;
  try {
    return computePurchaseLine({ quantity: l.quantity, unitCost: l.unitCost, discount: l.discount ?? 0, taxCode: l.taxCode }, ivaDeductible);
  } catch {
    return null;
  }
}

export function toLineInput(l: DraftPurchaseLine): PurchaseLineInput {
  const out: PurchaseLineInput = { quantity: Number(l.quantity), unitCost: Number(l.unitCost), discount: l.discount ?? 0, taxCode: l.taxCode };
  if (l.kind === 'product' && l.variantId) {
    out.variantId = l.variantId;
    if (l.saleUnitId) out.saleUnitId = l.saleUnitId;
    if (l.supplierCode.trim()) out.supplierCode = l.supplierCode.trim();
    if (l.barcode.trim()) out.barcode = l.barcode.trim();
  } else {
    out.description = l.description.trim();
    if (l.expenseCategory) out.expenseCategory = l.expenseCategory;
  }
  return out;
}

export interface PurchaseFormState {
  thirdPartyId: string | null;
  supplier: QuickSupplier | null;
  supplierInvoiceNumber: string;
  issueDate: string;
  dueDate: string;
  locationId: string;
  cufe: string;
  receivedDocumentId: string | null;
  pendingReception: boolean;
  notes: string;
  noWithholdings: boolean;
  lines: DraftPurchaseLine[];
}

export function purchaseFormErrors(f: PurchaseFormState): Record<string, string> {
  const e: Record<string, string> = {};
  if (!f.thirdPartyId && !f.supplier) e.supplier = 'Elige o crea el proveedor';
  if (!/^[0-9A-Za-z\-/ .]{1,40}$/.test(f.supplierInvoiceNumber.trim())) e.supplierInvoiceNumber = 'Escribe el número de la factura (letras, números y guiones)';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.issueDate)) e.issueDate = 'Elige la fecha de la factura';
  if (f.dueDate && f.dueDate < f.issueDate) e.dueDate = 'El vencimiento no puede ser antes de la fecha de la factura';
  if (!f.locationId) e.locationId = 'Elige la sede';
  if (f.cufe.trim() && !/^[0-9a-fA-F]{40,128}$/.test(f.cufe.trim())) e.cufe = 'El CUFE tiene entre 40 y 128 letras y números (hexadecimal)';
  if (!f.lines.length) e.lines = 'Agrega al menos una línea';
  f.lines.forEach((l, i) => {
    const le = lineError(l);
    if (le) e[`line-${i}`] = le;
  });
  return e;
}

export function purchasePayload(f: PurchaseFormState): PurchaseInvoiceInput {
  const b: PurchaseInvoiceInput = {
    supplierInvoiceNumber: f.supplierInvoiceNumber.trim(),
    issueDate: f.issueDate,
    locationId: f.locationId,
    pendingReception: f.pendingReception,
    lines: f.lines.map(toLineInput),
  };
  if (f.thirdPartyId) b.thirdPartyId = f.thirdPartyId;
  else if (f.supplier) b.supplier = f.supplier;
  if (f.dueDate) b.dueDate = f.dueDate;
  if (f.cufe.trim()) b.cufe = f.cufe.trim();
  if (f.receivedDocumentId) b.receivedDocumentId = f.receivedDocumentId;
  if (f.notes.trim()) b.notes = f.notes.trim();
  if (f.noWithholdings) b.withholdings = [];
  return b;
}

/** Explicación sencilla de una retención sugerida. */
export function withholdingExplanation(w: Pick<WithholdingView, 'kind' | 'base' | 'rate' | 'amount'>, fmt: (n: number) => string): string {
  const rate = `${w.rate.toLocaleString('es-CO')} %`;
  if (w.kind === 'RETEFUENTE') return `Le descuentas ${fmt(w.amount)} al proveedor (${rate} de ${fmt(w.base)}) y se los pagas a la DIAN por él.`;
  if (w.kind === 'RETEIVA') return `Retienes ${fmt(w.amount)} del IVA (${rate} de ${fmt(w.base)}) y los declaras a la DIAN.`;
  return `Retienes ${fmt(w.amount)} de industria y comercio para el municipio.`;
}

/** Proveedor rápido a partir de la factura electrónica recibida (mapea el tipo de documento). */
export function supplierFromReceived(s: ReceivedDocument['supplier']): QuickSupplier {
  const docType = s.docType.startsWith('OTRO_') ? 'NIT_EXT' : thirdPartyDocFromIdType(s.docType);
  const q: QuickSupplier = { docType, docNumber: s.docNumber, name: s.name.slice(0, 200) };
  if (s.personType) q.personType = s.personType;
  if (s.regime) q.regime = s.regime;
  if (s.responsibilities?.length) q.responsibilities = s.responsibilities.slice(0, 6);
  if (s.email) q.email = s.email;
  return q;
}

const RECEIVED_TAX: Record<string, PurchaseTaxCode> = { IVA_19: 'IVA_19', IVA_5: 'IVA_5', IVA_0: 'IVA_0', EXCLUIDO: 'EXCLUIDO', INC_8: 'INC_8' };

/**
 * Borrador de compra desde la factura electrónica recibida (el usuario revisa antes de registrar).
 * Una nota débito se registra como compra nueva relacionada con la factura original: sus líneas van como
 * gasto/cargo (no mueven inventario) y la nota de la compra la relaciona con la factura. Una nota crédito
 * no es una compra: se registra con «Registrar nota crédito» en su detalle.
 */
export function draftFromReceived(doc: ReceivedDocument): { form: Partial<PurchaseFormState>; lines: DraftPurchaseLine[]; supplierLabel: string } {
  if (doc.kind === 'CREDIT_NOTE') throw new ApiError({ statusCode: 0, code: 'CREDIT_NOTE_NOT_PURCHASE', message: FRIENDLY.CREDIT_NOTE_NOT_PURCHASE! });
  if (doc.kind === 'DEBIT_NOTE') return debitNotePurchaseDraft(doc);
  const lines = doc.lines.map((l) => {
    const d = emptyPurchaseLine('product');
    const intQty = Number.isInteger(l.quantity) && l.quantity >= 1;
    Object.assign(d, {
      variantId: l.variantId,
      variantLabel: l.variant ? `${l.variant.name} · ${l.variant.sku}` : '',
      description: l.description.slice(0, 200),
      // Decimales (12,5 kg): se conservan; el usuario elige la unidad de compra para que cuadre el inventario.
      quantity: quantityMilli(l.quantity) !== null ? l.quantity : null,
      sourceQuantity: intQty ? null : l.quantity,
      unitCost: l.unitPrice,
      discount: l.discount || null,
      taxCode: RECEIVED_TAX[l.taxCode] ?? (l.ivaRate === 19 ? 'IVA_19' : l.ivaRate === 5 ? 'IVA_5' : 'EXCLUIDO'),
      supplierCode: l.supplierCode ?? '',
      barcode: l.barcode ?? '',
    } satisfies Partial<DraftPurchaseLine>);
    return d;
  });
  return {
    form: {
      thirdPartyId: doc.supplier.thirdPartyId ?? null,
      supplier: doc.supplier.thirdPartyId ? null : supplierFromReceived(doc.supplier),
      supplierInvoiceNumber: doc.number,
      issueDate: doc.issueDate,
      dueDate: doc.dueDate ?? '',
      cufe: doc.cufe,
      receivedDocumentId: doc.id,
    },
    lines,
    supplierLabel: doc.supplier.name,
  };
}

/** Nota débito → borrador de compra nueva (líneas de gasto/cargo) relacionada con la factura original. */
export function debitNotePurchaseDraft(doc: ReceivedDocument): { form: Partial<PurchaseFormState>; lines: DraftPurchaseLine[]; supplierLabel: string } {
  const lines = doc.lines.map((l) => {
    const d = emptyPurchaseLine('expense');
    const intQty = Number.isInteger(l.quantity) && l.quantity >= 1;
    Object.assign(d, {
      description: (intQty ? l.description : `${l.description} (${l.quantity.toLocaleString('es-CO')})`).slice(0, 200),
      quantity: intQty ? l.quantity : 1,
      unitCost: intQty ? l.unitPrice : Math.round(l.quantity * l.unitPrice),
      discount: l.discount || null,
      taxCode: RECEIVED_TAX[l.taxCode] ?? (l.ivaRate === 19 ? 'IVA_19' : l.ivaRate === 5 ? 'IVA_5' : 'EXCLUIDO'),
      supplierCode: l.supplierCode ?? '',
      barcode: l.barcode ?? '',
    } satisfies Partial<DraftPurchaseLine>);
    return d;
  });
  const dn = doc.debitNoteDraft;
  const ref = doc.reference?.number ? ` sobre la factura ${doc.reference.number}` : '';
  return {
    form: {
      thirdPartyId: doc.supplier.thirdPartyId ?? null,
      supplier: doc.supplier.thirdPartyId ? null : supplierFromReceived(doc.supplier),
      supplierInvoiceNumber: dn?.supplierInvoiceNumber ?? doc.number,
      issueDate: doc.issueDate,
      dueDate: doc.dueDate ?? '',
      cufe: doc.cufe,
      receivedDocumentId: doc.id,
      notes: (dn?.notes ?? `Nota débito ${doc.number}${ref}.`).replace(/[<>]/g, ' ').slice(0, 500),
    },
    lines,
    supplierLabel: doc.supplier.name,
  };
}

// ── Notas del proveedor (recepción) ──

export const RECEIVED_KIND_LABELS: Record<ReceivedKind, string> = {
  INVOICE: 'Factura del proveedor',
  CREDIT_NOTE: 'Nota crédito del proveedor',
  DEBIT_NOTE: 'Nota débito del proveedor',
};
export const RECEIVED_KIND_OPTIONS = [{ value: '', label: 'Facturas y notas' }, ...(Object.keys(RECEIVED_KIND_LABELS) as ReceivedKind[]).map((k) => ({ value: k, label: RECEIVED_KIND_LABELS[k] }))];
export const receivedKind = (d: { kind?: ReceivedKind | null }): ReceivedKind => d.kind ?? 'INVOICE';
export const receivedKindLabel = (d: { kind?: ReceivedKind | null; kindLabel?: string }) => d.kindLabel ?? RECEIVED_KIND_LABELS[receivedKind(d)];
export function receivedKindVariant(k: ReceivedKind | undefined | null): BadgeVariant {
  if (k === 'CREDIT_NOTE') return 'success';
  if (k === 'DEBIT_NOTE') return 'warning';
  return 'outline';
}
/** Título corto del documento: «Factura FEP1234», «Nota crédito NC45». */
export function receivedTitle(d: Pick<ReceivedDocument, 'number'> & { kind?: ReceivedKind }): string {
  const k = receivedKind(d);
  return `${k === 'CREDIT_NOTE' ? 'Nota crédito' : k === 'DEBIT_NOTE' ? 'Nota débito' : 'Factura'} ${d.number}`;
}

/** Fila editable de la nota crédito: una por línea de la nota. */
export interface CreditNoteRow {
  lineNumber: number;
  description: string;
  include: boolean;
  invoiceLineId: string | null;
  invoiceLineDescription: string | null;
  mode: 'QUANTITY' | 'AMOUNT';
  quantity: number | null;
  amount: number | null;
  available: number | null;
  problem: string | null;
}

/** Filas del formulario a partir del borrador del API (las no relacionadas quedan sin marcar). */
export function creditNoteRows(draft: ReceivedCreditNoteDraft): CreditNoteRow[] {
  return draft.lines.map((l) => ({
    lineNumber: l.lineNumber,
    description: l.description,
    include: !!(l.invoiceLineId && l.mode),
    invoiceLineId: l.invoiceLineId,
    invoiceLineDescription: l.invoiceLineDescription,
    mode: l.mode ?? 'AMOUNT',
    quantity: l.mode === 'QUANTITY' ? l.quantity : null,
    amount: l.mode === 'QUANTITY' ? null : l.amount,
    available: l.available,
    problem: l.problem,
  }));
}

/** Valida las filas: al menos una, cada una con su línea de la compra y cantidad/valor enteros. */
export function creditNoteRowErrors(rows: CreditNoteRow[]): { errors: Record<number, string>; ok: boolean; message: string | null } {
  const errors: Record<number, string> = {};
  const used = new Set<string>();
  const chosen = rows.filter((r) => r.include);
  for (const r of chosen) {
    if (!r.invoiceLineId) errors[r.lineNumber] = 'Elige a qué línea de la compra corresponde';
    else if (used.has(r.invoiceLineId)) errors[r.lineNumber] = 'Esa línea de la compra ya está en otra fila';
    else if (r.mode === 'QUANTITY' && (!isInt(r.quantity) || r.quantity < 1)) errors[r.lineNumber] = 'Escribe las unidades devueltas (enteras)';
    else if (r.mode === 'AMOUNT' && (!isInt(r.amount) || r.amount < 1)) errors[r.lineNumber] = 'Escribe el valor sin IVA en pesos enteros';
    else if (r.mode === 'AMOUNT' && r.available !== null && isInt(r.amount) && r.amount > r.available) errors[r.lineNumber] = `En la compra solo quedan ${r.available.toLocaleString('es-CO')} por acreditar`;
    if (r.invoiceLineId) used.add(r.invoiceLineId);
  }
  const message = chosen.length ? null : 'Elige al menos una línea de la nota';
  return { errors, ok: !!chosen.length && !Object.keys(errors).length, message };
}

/** Cuerpo para `POST /purchases/credit-notes` (API de Compras, sin cambios) con el CUDE de la nota. */
export function creditNotePayload(doc: Pick<ReceivedDocument, 'number' | 'issueDate' | 'cufe' | 'creditNoteDraft'>, rows: CreditNoteRow[], o: { reason: string; returnStock: boolean }): CreditNoteInput {
  const draft = doc.creditNoteDraft!;
  const body = draft.body;
  return {
    invoiceId: draft.invoiceId ?? body?.invoiceId ?? '',
    supplierNoteNumber: body?.supplierNoteNumber ?? (doc.number.replace(/[^0-9A-Za-z\-/ .]/g, '').slice(0, 40) || 'NC'),
    issueDate: body?.issueDate ?? doc.issueDate,
    reason: o.reason.replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300) || body?.reason || 'Nota crédito del proveedor',
    cufe: body?.cufe ?? doc.cufe,
    returnStock: o.returnStock,
    lines: rows.filter((r) => r.include && r.invoiceLineId).map((r) => (r.mode === 'QUANTITY' ? { invoiceLineId: r.invoiceLineId!, quantity: Number(r.quantity) } : { invoiceLineId: r.invoiceLineId!, amount: Number(r.amount) })),
  };
}

/** 409 THIRD_PARTY_EXISTS al crear un proveedor: el tercero que ya existe con ese documento. */
export function existingThirdParty(e: unknown): { thirdPartyId: string; name: string; roles: string[]; active: boolean; displayDocument?: string } | null {
  const err = toApiError(e);
  const d = err.details as { thirdPartyId?: unknown; name?: unknown; roles?: unknown; active?: unknown; displayDocument?: unknown } | undefined;
  if (err.code !== 'THIRD_PARTY_EXISTS' || !d || typeof d.thirdPartyId !== 'string' || typeof d.name !== 'string') return null;
  return { thirdPartyId: d.thirdPartyId, name: d.name, roles: Array.isArray(d.roles) ? d.roles.filter((r): r is string => typeof r === 'string') : [], active: d.active !== false, displayDocument: typeof d.displayDocument === 'string' ? d.displayDocument : undefined };
}

/** Cantidad decimal (kg, litros) → línea de gasto por el valor total (una unidad). */
export function asWholeExpenseLine(l: DraftPurchaseLine): DraftPurchaseLine {
  const qty = l.sourceQuantity ?? l.quantity ?? 1;
  const total = Math.round(qty * (l.unitCost ?? 0));
  return { ...l, kind: 'expense', variantId: null, variantLabel: '', expenseCategory: l.expenseCategory || 'OTHER', description: `${l.description} (${qty.toLocaleString('es-CO')})`.slice(0, 200), quantity: 1, unitCost: total, sourceQuantity: null };
}

// ── Gasto rápido ──

export interface ExpenseFormState {
  amount: number | null;
  iva: number | null;
  date: string;
  category: ExpenseCategory | '';
  description: string;
  onCredit: boolean;
  method: PaymentMethodOut;
  fromAccountId: string | null;
  thirdPartyId: string | null;
  supplierInvoiceNumber: string;
  dueDate: string;
  locationId: string;
}

export function expenseErrors(f: ExpenseFormState): Record<string, string> {
  const e: Record<string, string> = {};
  if (!isInt(f.amount) || f.amount <= 0) e.amount = 'Escribe cuánto pagaste, en pesos enteros';
  if (f.iva !== null && f.iva !== undefined && (!isInt(f.iva) || f.iva < 0)) e.iva = 'El IVA va en pesos enteros';
  else if (isInt(f.iva) && isInt(f.amount) && f.iva >= f.amount) e.iva = 'El IVA debe ser menor que el valor del gasto';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date)) e.date = 'Elige la fecha';
  if (!f.category) e.category = 'Elige en qué gastaste';
  if (f.description.length > 200) e.description = 'Máximo 200 caracteres';
  if (f.onCredit && !f.thirdPartyId) e.supplier = 'Para dejarlo por pagar, indica a quién le debes';
  if (f.supplierInvoiceNumber.trim() && !/^[0-9A-Za-z\-/ .]{1,40}$/.test(f.supplierInvoiceNumber.trim())) e.supplierInvoiceNumber = 'Número de factura inválido';
  return e;
}

export function expensePayload(f: ExpenseFormState): ExpenseInput {
  const cat = f.category as ExpenseCategory;
  const b: ExpenseInput = { date: f.date, category: cat, amount: Number(f.amount), description: f.description.trim() || EXPENSE_CATEGORIES[cat].label, onCredit: f.onCredit };
  if (isInt(f.iva) && f.iva > 0) b.iva = f.iva;
  if (f.thirdPartyId) b.thirdPartyId = f.thirdPartyId;
  if (f.supplierInvoiceNumber.trim()) b.supplierInvoiceNumber = f.supplierInvoiceNumber.trim();
  if (f.locationId) b.locationId = f.locationId;
  if (f.onCredit) {
    if (f.dueDate) b.dueDate = f.dueDate;
  } else if (f.fromAccountId) b.fromAccountId = f.fromAccountId;
  else b.method = f.method;
  return b;
}

// ── Pagos ──

export interface AllocationRow {
  invoiceId: string;
  label: string;
  balance: number;
  selected: boolean;
  amount: number | null;
}

/** Valida los valores a pagar de cada factura y devuelve los errores por factura y el total. */
export function allocationCheck(rows: AllocationRow[]): { errors: Record<string, string>; total: number; count: number; ok: boolean; message: string | null } {
  const errors: Record<string, string> = {};
  let total = 0;
  let count = 0;
  for (const r of rows) {
    if (!r.selected) continue;
    count += 1;
    if (!isInt(r.amount) || r.amount <= 0) errors[r.invoiceId] = 'Escribe un valor mayor a $0 en pesos enteros';
    else if (r.amount > r.balance) errors[r.invoiceId] = 'Es más de lo que debes en esta factura';
    else total += r.amount;
  }
  const message = count === 0 ? 'Elige al menos una factura para pagar' : null;
  return { errors, total, count, ok: count > 0 && !Object.keys(errors).length, message };
}

export function paymentPayload(thirdPartyId: string, rows: AllocationRow[], o: { date: string; method: PaymentMethodOut; fromAccountId: string | null; reference: string }): PaymentInput {
  const allocations = rows.filter((r) => r.selected).map((r) => ({ invoiceId: r.invoiceId, amount: Number(r.amount) }));
  const b: PaymentInput = { thirdPartyId, date: o.date, allocations, amount: allocations.reduce((s, a) => s + a.amount, 0) };
  if (o.fromAccountId) b.fromAccountId = o.fromAccountId;
  else b.method = o.method;
  if (o.reference.trim()) b.reference = o.reference.trim();
  return b;
}

// ── RADIAN ──

/** Botones RADIAN a mostrar, en el orden legal (030 → 032 → 033 / 031). */
export function radianButtons(doc: Pick<ReceivedDocument, 'events' | 'allowedEvents'>): { code: RadianEventCode; short: string; name: string; explanation: string }[] {
  const allowed = doc.allowedEvents?.map((e) => e.code) ?? allowedRadianEvents((doc.events ?? []).map((e) => e.code));
  return RADIAN_EVENT_CODES.filter((c) => allowed.includes(c)).map((c) => {
    const api = doc.allowedEvents?.find((e) => e.code === c);
    return { code: c, short: api?.short ?? RADIAN_EVENTS[c].short, name: api?.name ?? RADIAN_EVENTS[c].name, explanation: api?.explanation ?? RADIAN_EVENTS[c].explanation };
  });
}

// ── Errores en palabras sencillas ──

const FRIENDLY: Record<string, string> = {
  RECEIVER_MISMATCH: 'Esta factura no es para tu negocio: el NIT del comprador no es el tuyo. Revisa que el proveedor la haya hecho a tu nombre.',
  FISCAL_PROFILE_REQUIRED: 'Primero completa los datos fiscales de tu negocio (NIT) en Facturación › Configuración.',
  FILE_REQUIRED: 'Elige un archivo XML o ZIP.',
  FILE_TOO_LARGE: 'El archivo es muy grande (máximo 2 MB el XML y 5 MB el ZIP).',
  XML_DTD_NOT_ALLOWED: 'El archivo trae contenido no permitido por seguridad. Pídele al proveedor el XML original.',
  XML_INVALID: 'El archivo no es un XML válido.',
  ZIP_INVALID: 'El ZIP está dañado o no se puede abrir.',
  ZIP_NO_XML: 'El ZIP no trae ningún XML de factura.',
  ZIP_TOO_MANY_ENTRIES: 'El ZIP trae demasiados archivos (máximo 10 y 3 XML).',
  NOT_AN_INVOICE: 'El archivo no es una factura electrónica.',
  UNSUPPORTED_DOCUMENT: 'Este tipo de documento no se puede cargar como compra. Se reciben facturas de venta y notas crédito o débito de proveedores.',
  RADIAN_NOT_FOR_NOTES: 'Los pasos de la DIAN (acuse, recibo, aceptar o reclamar) son solo para facturas, no para notas.',
  CREDIT_NOTE_NOT_PURCHASE: 'Una nota crédito no se registra como compra nueva. Ábrela en Facturas recibidas y usa «Registrar nota crédito».',
  SUPPLIER_DV_INVALID: 'El dígito de verificación del NIT del proveedor no corresponde. Pídele al proveedor que revise la factura.',
  XML_CUFE_MISMATCH: 'El CUFE del contenedor no coincide con el de la factura.',
  DUPLICATE_PURCHASE: 'Ya registraste una compra de este proveedor con ese número de factura.',
  RADIAN_ORDER: 'Ese paso aún no se puede enviar: sigue el orden acuse → recibí la mercancía → aceptar o reclamar.',
  RADIAN_DUPLICATE: 'Ese evento ya se había enviado.',
  RADIAN_FINAL_STATE: 'La factura ya fue aceptada o reclamada; no se puede cambiar.',
  RADIAN_DEADLINE_PASSED: 'Ya pasaron los 3 días hábiles para reclamar: la factura quedó aceptada (aceptación tácita).',
  RADIAN_REASON_REQUIRED: 'Elige el motivo del reclamo.',
  PROVIDER_NOT_CONFIGURED: 'Tu proveedor de facturación electrónica aún no está configurado para enviar eventos a la DIAN.',
  PROVIDER_UNAVAILABLE: 'El proveedor de facturación no responde. Intenta de nuevo en unos minutos.',
  EINVOICING_NOT_READY: 'La facturación electrónica aún no está lista para emitir el documento soporte.',
  SUPPORT_DOCUMENT_EXISTS: 'Esta compra ya tiene un documento soporte vigente.',
  NO_ACTIVE_RESOLUTION: 'No tienes una resolución activa para el documento soporte. Regístrala en Facturación › Resoluciones.',
  OVERPAY: 'El pago supera lo que le debes al proveedor en esa factura.',
  INVALID_PAYMENT_ACCOUNT: 'Elige una cuenta de caja, banco o billetera.',
  NOTHING_TO_REIMBURSE: 'No hay gastos pendientes por reembolsar en este fondo.',
  FUND_INSUFFICIENT: 'La caja menor no tiene suficiente dinero para este gasto.',
  CUSTODIAN_NOT_FOUND: 'La persona responsable no pertenece a tu equipo.',
  ALREADY_RECEIVED: 'Esta mercancía ya se había recibido.',
  NOT_CONFIGURED: 'Primero configura la contabilidad.',
};

/** Mensaje amable para un código de error (p. ej. de la carga masiva). */
export const friendlyCode = (code: string | null | undefined, fallback: string) => (code && FRIENDLY[code]) || fallback;

/** Mensaje amable para un error del API (por código), con el mensaje del servidor como respaldo. */
export function friendlyError(e: unknown, fallback = 'No se pudo completar la acción.'): string {
  const err = toApiError(e);
  return FRIENDLY[err.code] ?? (err.messages.join('. ') || fallback);
}

/** Pesos → centavos (documento soporte). */
export const toCents = (pesos: number) => Math.round(pesos * 100);
export const fromCents = (cents: number | null | undefined) => Math.round((cents ?? 0) / 100);
