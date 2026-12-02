import {
  DECLARATION_STATUSES,
  IVA_PERIODICITIES,
  parseTaxPeriod,
  previousTaxPeriod,
  TAX_MESSAGES,
  TAX_OBLIGATIONS,
  taxPeriodFor,
  taxPeriodsOfYear,
  type DeclarationStatus,
  type FiscalMissingItem,
  type PeriodFrequency,
  type IvaPeriodicity,
  type PaymentMethodOut,
  type PlanFeature,
  type Role,
  type TaxObligation,
} from '@vendeya/shared';
import type { RouteLocationRaw } from 'vue-router';
import { http } from '@/lib/api';
import { downloadFile, openFile, uploadFile } from '@/lib/download';
import { toApiError } from '@/lib/errors';
import { fiscalRoute } from '@/modules/fiscal/api';

/**
 * Impuestos (contabilidad fase 3, parte A — planes Pro y Distribuidor). Contrato: `/api/taxes` (pesos enteros,
 * fechas AAAA-MM-DD). VendeYa prepara borradores: la declaración se presenta y se paga en el portal de la DIAN.
 */

// ───────────────────────── Roles y acceso ─────────────────────────

/** Presentan, pagan, configuran y envían certificados. */
export const TAX_WRITERS: Role[] = ['OWNER', 'ADMIN', 'ACCOUNTANT'];
/** Consultan (incluye solo lectura). */
export const TAX_VIEWERS: Role[] = ['OWNER', 'ADMIN', 'ACCOUNTANT', 'READONLY'];

/** hidden: no aparece · locked: fuera del plan · manage: escribe · view: solo consulta. */
export type TaxesAccess = 'hidden' | 'locked' | 'manage' | 'view';

export function taxesAccess(role: Role | null | undefined, features: readonly PlanFeature[] | null | undefined): TaxesAccess {
  if (!role || !TAX_VIEWERS.includes(role)) return 'hidden';
  if (!features?.includes('accounting')) return 'locked';
  return TAX_WRITERS.includes(role) ? 'manage' : 'view';
}

/** Portal de la DIAN (MUISCA) donde se presenta y se paga la declaración. */
export const DIAN_PORTAL_URL = 'https://muisca.dian.gov.co/';

// ───────────────────────── Tipos del contrato ─────────────────────────

export type PersonType = 'NATURAL' | 'JURIDICA';
export type CertificateKind = 'RETEFUENTE' | 'RETEIVA';
export type AttachmentKind = 'FORM' | 'RECEIPT' | 'OTHER';

export interface TaxLinks {
  voucher?: string | null;
  source?: string | null;
}

export interface HomeCard {
  kind: 'IVA' | 'RETENCION' | 'SUFFERED' | 'ICA' | 'INC' | 'SIMPLE';
  /** ICA: municipio (código DANE) y su nombre. */
  jurisdiction?: string | null;
  jurisdictionName?: string | null;
  /** INC: bolsas plásticas del bimestre. */
  bags?: number | null;
  period?: string;
  periodLabel?: string;
  title: string;
  text: string;
  amount: number;
  saldoAFavor?: number;
  estimated?: boolean;
  dueDate?: string | null;
  daysLeft?: number | null;
  status?: DeclarationStatus;
  reconciled?: boolean;
  warnings?: string[];
  totals?: { retefuente: number; reteiva: number; reteica: number; total: number };
  link?: string | null;
}

export interface Obligation {
  obligation: TaxObligation;
  obligationLabel?: string;
  form: string;
  /** Municipio (ICA, ReteICA); null en las nacionales. */
  jurisdiction?: string | null;
  jurisdictionName?: string | null;
  /** La ciudad no tiene cargado su calendario: no hay fecha. */
  calendarMissing?: boolean;
  calendarMessage?: string | null;
  period: string;
  periodLabel: string;
  dueDate: string | null;
  dueDateVerified?: boolean;
  daysLeft: number | null;
  dueText?: string | null;
  ended?: boolean;
  required?: boolean;
  status: DeclarationStatus;
  amountDue?: number | null;
  declarationId?: string | null;
  link?: string | null;
}

export interface DeclarationSummary {
  id: string | null;
  obligation: TaxObligation;
  jurisdiction?: string | null;
  jurisdictionName?: string | null;
  period: string;
  periodLabel?: string;
  status: DeclarationStatus;
  amountDue?: number | null;
  saldoAFavor?: number | null;
  formNumber?: string | null;
  filedAt?: string | null;
  paidAt?: string | null;
  link?: string | null;
}

export interface TaxAlert {
  id: string;
  obligation: TaxObligation;
  period: string;
  threshold: number;
  dueDate: string;
  daysLeft: number;
  estimatedAmount?: number | null;
  message: string;
  emailedTo?: string[];
  createdAt: string;
}

export interface ProfileBrief {
  nit: string | null;
  dv: string | number | null;
  name: string;
  personType: PersonType | null;
  responsableIva?: boolean;
  withholdingAgent?: boolean;
  reteIvaAgent?: boolean;
  granContribuyente?: boolean;
  periodicity: IvaPeriodicity | null;
  periodicityConfirmed: boolean;
  complete?: boolean;
}

export interface TaxHome {
  disclaimer: string;
  disclaimerShort?: string;
  profile: ProfileBrief;
  setup: { kind: 'PROFILE' | 'PERIODICITY'; message: string; action?: { label: string; to: string } | null }[];
  /** Pasos de la parte B (establecimientos, ciudades sin cargar, actividad, grupo del SIMPLE). */
  setupB?: { kind: 'ESTABLISHMENTS' | 'CITY_NOT_LOADED' | 'ACTIVITY' | 'SIMPLE_GROUP'; message: string; action?: { label: string; to: string } | null }[];
  regime?: 'ORDINARIO' | 'SIMPLE';
  cards: HomeCard[];
  upcoming: Obligation[];
  declarations: DeclarationSummary[];
  alerts: TaxAlert[];
  /** Datos fiscales que faltan para calcular (se completan en Configuración › Datos fiscales o en cada sede). */
  fiscalMissing?: FiscalMissingItem[];
}

export interface PeriodicitySuggestion {
  periodicity: IvaPeriodicity;
  reason: string;
  thresholdPesos: number;
  grossIncome: number;
  year: number;
  uvt: number | null;
  thresholdUvt: number | null;
  incomeComplete: boolean;
  incomeSource: 'ACCOUNTING' | 'ACCOUNTANT';
  verified: boolean;
}

export interface TaxProfile {
  personType: PersonType | null;
  nit: string | null;
  dv: string | number | null;
  name: string;
  address?: string | null;
  city?: string | null;
  email?: string | null;
  granContribuyente: boolean;
  responsableIva: boolean;
  withholdingAgent: boolean;
  reteIvaAgent: boolean;
  periodicity: IvaPeriodicity | null;
  periodicityConfirmed: boolean;
  periodicityYear?: number | null;
  periodicityLabel?: string | null;
  periodicityConfirmedAt?: string | null;
  periodicityBasis?: { suggested: IvaPeriodicity; grossIncome: number; uvt: number | null; thresholdUvt: number | null; thresholdPesos: number; incomeSource: string; reason: string | null; suggestionReason: string } | null;
  autoCertificates: boolean;
  notifyEmails: string[];
  complete: boolean;
  missing: string[];
  sources: Record<string, string>;
  suggestion: PeriodicitySuggestion;
  stored?: { personType: PersonType | null; nit: string | null; granContribuyente: boolean | null; responsableIva: boolean | null; withholdingCity: string | null; notifyEmails: string[]; autoCertificates: boolean } | null;
}

export interface ProfileInput {
  personType?: PersonType;
  nit?: string;
  granContribuyente?: boolean;
  responsableIva?: boolean;
  withholdingCity?: string;
  notifyEmails?: string[];
  autoCertificates?: boolean;
}

export interface PeriodicityInput {
  periodicity: IvaPeriodicity;
  year?: number;
  previousYearGrossIncome?: number;
  reason?: string;
}

export interface CalendarView {
  year: number;
  nit: string | null;
  lastDigit: string | null;
  calendarLoaded: boolean;
  calendarSource?: string | null;
  calendarVerified?: boolean;
  message: string | null;
  obligations: Obligation[];
  /** Ciudades (u obligaciones) sin calendario cargado: «carga las fechas». */
  missingCalendars?: { obligation: TaxObligation; jurisdiction: string | null; jurisdictionName: string | null; message: string }[];
}

export interface FilledCasilla {
  number: number;
  label: string;
  section: string;
  value: number;
  verified?: boolean;
  note?: string;
  overridden?: boolean;
}

export interface FormDraft {
  /** '300', '350', '310', '2593', '260' o los genéricos municipales 'ICA' / 'RETEICA'. */
  form: string;
  version?: string;
  name?: string;
  /** Nota del diseño (formularios municipales genéricos). */
  note?: string | null;
  verified?: boolean;
  rounding?: number;
  source?: string;
  notes?: string | null;
  casillas: FilledCasilla[];
}

export interface RateRow {
  bucket: string;
  rate: number | null;
  base: number;
  iva: number;
}

export type IvaItemKind = 'SALE' | 'SALE_RETURN' | 'PURCHASE' | 'PURCHASE_RETURN' | 'RETEIVA' | 'MANUAL';

export interface IvaItem {
  voucherId: string;
  voucher: string;
  date: string;
  description: string;
  sourceType?: string | null;
  sourceId?: string | null;
  sourceKind?: string | null;
  reversal?: boolean;
  kind: IvaItemKind;
  thirdPartyId?: string | null;
  thirdPartyName?: string | null;
  income?: number;
  returnsBase?: number;
  ivaGenerated: number;
  ivaDeductible: number;
  reteIva: number;
  byRate?: RateRow[];
  included?: boolean;
  includedDeductible?: number;
  excludedDeductible?: number;
  excludedReason?: string | null;
  documentIva?: number | null;
  difference?: number | null;
  warnings?: string[];
  links?: TaxLinks;
}

export interface ExcludedItem {
  voucherId: string;
  voucher: string;
  date: string;
  description: string;
  thirdPartyName?: string | null;
  amount: number;
  reason: string;
  links?: TaxLinks;
}

export interface DocumentDifference {
  voucherId: string;
  voucher: string;
  description: string;
  document: number;
  ledger: number;
  difference: number;
  links?: TaxLinks;
}

export interface Gaps {
  pendingPostings: number;
  unpostedSalesDocuments?: number;
  unpostedPurchases?: number;
}

export interface IvaReconciliation {
  ledger: { generated: number; deductible: number; reteIva: number };
  liquidation: { generated: number; deductible: number; reteIva: number };
  explained: { excludedDeductible: number; reteIvaFromOtherPeriods: number };
  unexplained: { generated: number; deductible: number };
  gaps: Gaps;
  documentDifferences: DocumentDifference[];
  balanced: boolean;
  complete: boolean;
  messages: string[];
}

export interface DeclarationBrief {
  id: string | null;
  status: DeclarationStatus;
  formNumber?: string | null;
  filedAt?: string | null;
  amountDue?: number | null;
  saldoAFavor?: number | null;
  paidAt?: string | null;
}

export interface IvaTotals {
  generated: number;
  purchaseReturns: number;
  deductible: number;
  salesReturns: number;
  reteIvaSuffered: number;
  previousBalance: number;
  totalGenerated: number;
  totalDeductible: number;
  periodNet: number;
  toPay: number;
  saldoAFavor: number;
}

export interface IvaLiquidation {
  obligation: 'IVA';
  period: string;
  label: string;
  from: string;
  to: string;
  periodicity: IvaPeriodicity;
  periodicityLabel?: string;
  matchesProfile: boolean;
  ended: boolean;
  estimated: boolean;
  estimatedNote?: string | null;
  dueDate: string | null;
  dueDateVerified?: boolean;
  totals: IvaTotals;
  result: { toPay: number; saldoAFavor: number };
  values: Record<string, number>;
  form: FormDraft | null;
  reteIvaWindow: { period: string; suffered: number; appliedElsewhere: number; available: number; included: boolean; reason?: string | null }[];
  reteIvaApplied?: Record<string, number>;
  previousBalance?: { period: string | null; amount: number; source: 'DECLARATION' | 'COMPUTED' | 'NONE' } | null;
  details: IvaItem[];
  excluded: ExcludedItem[];
  reconciliation: IvaReconciliation;
  declaration: DeclarationBrief | null;
  profile?: ProfileBrief;
  disclaimer: string;
}

export interface WithholdingConceptRow {
  kind: 'RETEFUENTE' | 'RETEIVA';
  concept: string;
  label: string;
  base: number;
  amount: number;
  annulled?: boolean;
}

export interface WithholdingDetail {
  voucherId: string;
  voucher: string;
  date: string;
  description: string;
  sourceType?: string | null;
  sourceId?: string | null;
  thirdPartyId?: string | null;
  thirdPartyName?: string | null;
  personType?: PersonType | null;
  rows: { kind: string; concept: string; label: string; base: number; rate: number | null; amount: number; annulled?: boolean }[];
  ledger?: { retefuente: number; reteiva: number; reteica: number };
  difference?: number | null;
  warnings?: string[];
  links?: TaxLinks;
}

export interface WithholdingLiquidation {
  obligation: 'RETENCION';
  period: string;
  label: string;
  from: string;
  to: string;
  ended: boolean;
  estimated: boolean;
  estimatedNote?: string | null;
  required: boolean;
  dueDate: string | null;
  dueDateVerified?: boolean;
  totals: { retefuente: number; reteiva: number; total: number; reteIcaInformative: number };
  byConcept: WithholdingConceptRow[];
  result: { toPay: number; totalRetenciones: number };
  values: Record<string, number>;
  form: FormDraft | null;
  details: WithholdingDetail[];
  liabilities?: { accountId: string; code: string; thirdPartyId: string | null; amount: number }[];
  reconciliation: {
    ledger: { retefuente: number; reteiva: number; liabilities: number };
    liquidation: { total: number };
    unexplained?: number | Record<string, number>;
    gaps: Gaps;
    documentDifferences: DocumentDifference[];
    balanced: boolean;
    complete: boolean;
    messages: string[];
  };
  declaration: DeclarationBrief | null;
  profile?: ProfileBrief;
  disclaimer: string;
}

export interface VoucherRef {
  id: string;
  number: string;
  total?: number;
  link?: string | null;
}

export interface Declaration {
  id: string | null;
  obligation: TaxObligation;
  jurisdiction?: string | null;
  jurisdictionName?: string | null;
  link?: string | null;
  obligationLabel?: string;
  period: string;
  periodLabel?: string;
  status: DeclarationStatus;
  statusLabel?: string;
  dueDate?: string | null;
  formVersion?: string | null;
  formNumber?: string | null;
  filedAt?: string | null;
  amountDue?: number | null;
  saldoAFavor?: number | null;
  paidAt?: string | null;
  paidAmount?: number | null;
  interest?: number | null;
  paidFromAccountId?: string | null;
  paidMethod?: string | null;
  paymentReference?: string | null;
  casillas?: FilledCasilla[];
  reteIvaApplied?: Record<string, number> | null;
  settlementVoucher?: VoucherRef | null;
  paymentVoucher?: VoucherRef | null;
  attachments?: { id: string; name: string; kind: AttachmentKind; contentType: string; uploadedAt: string }[];
  notes?: string | null;
  updatedAt?: string | null;
  posting?: { status: 'POSTED' | 'PENDING' | 'SKIPPED'; voucherId?: string | null; reason?: string | null };
}

export interface FileDeclarationBody {
  formNumber: string;
  filedAt: string;
  amountDue?: number;
  saldoAFavor?: number;
  casillas?: Record<string, number>;
  reteIvaPeriods?: string[];
  notes?: string;
}

export interface PayDeclarationBody {
  paidAt: string;
  amount: number;
  interest?: number;
  fromAccountId?: string;
  method?: PaymentMethodOut;
  reference?: string;
}

export interface CertificateCandidate {
  thirdPartyId: string;
  name: string;
  document?: string | null;
  email?: string | null;
  total: number;
  lastSentAt?: string | null;
  lastSentTo?: string | null;
}

export interface CertificateContent {
  kind: CertificateKind;
  period: string;
  periodLabel: string;
  year: number;
  issuedAt: string;
  city?: string | null;
  agent: { name: string; nit: string | null; dv?: string | number | null; address?: string | null };
  withheld: { id: string; name: string; docType?: string | null; docNumber?: string | null; dv?: string | number | null; email?: string | null };
  concepts: { concept: string; label: string; base: number; rate: number | null; amount: number; iva?: number }[];
  lines: { date: string; document?: string | null; concept: string; label: string; base: number; rate: number | null; amount: number; iva?: number }[];
  total: number;
  totalBase?: number;
  requiredContent?: string[];
  signatureNote?: string;
  missing?: string[];
}

export interface CertificateLog {
  id?: string;
  thirdPartyId?: string;
  kind: CertificateKind;
  period: string;
  action: 'DOWNLOAD' | 'EMAIL' | 'AUTO_EMAIL';
  sentTo?: string | null;
  total?: number | null;
  createdAt: string;
}

export interface SufferedView {
  period: string;
  label: string;
  from: string;
  to: string;
  totals: { retefuente: number; reteiva: number; reteica: number; total: number };
  byCustomer: { thirdPartyId: string | null; name: string; document?: string | null; retefuente: number; reteiva: number; reteica: number; total: number }[];
  items: { voucherId: string; voucher: string; date: string; description: string; kind: string; accountCode?: string; amount: number; thirdPartyId?: string | null; thirdPartyName?: string | null; thirdPartyDocument?: string | null; sourceType?: string | null; sourceId?: string | null; links?: TaxLinks }[];
  usage?: { retefuente?: string; reteiva?: string; reteica?: string } | null;
  ivaWindow?: string[] | null;
  disclaimer?: string;
}

// ───────────────────────── Llamadas ─────────────────────────

const T = '/taxes';
const enc = encodeURIComponent;
const declUrl = (o: TaxObligation, p: string) => `${T}/declarations/${o}/${enc(p)}`;
const jur = (j: string) => ({ params: { jurisdiction: j } });

export const taxesApi = {
  home: () => http.get<TaxHome>(`${T}/home`),
  profile: () => http.get<TaxProfile>(`${T}/profile`),
  saveProfile: (b: ProfileInput) => http.put<TaxProfile>(`${T}/profile`, b),
  suggestion: (year?: number) => http.get<PeriodicitySuggestion>(`${T}/profile/periodicity-suggestion`, { params: year ? { year } : undefined }),
  confirmPeriodicity: (b: PeriodicityInput) => http.post<TaxProfile>(`${T}/profile/periodicity`, b),
  calendar: (year: number) => http.get<CalendarView>(`${T}/calendar`, { params: { year } }),
  alerts: () => http.get<TaxAlert[]>(`${T}/alerts`),
  iva: (period: string, reteIvaPeriods?: string[]) => http.get<IvaLiquidation>(`${T}/iva/${enc(period)}`, { params: reteIvaPeriods?.length ? { reteIvaPeriods: reteIvaPeriods.join(',') } : undefined }),
  withholding: (period: string) => http.get<WithholdingLiquidation>(`${T}/withholding/${enc(period)}`),
  certificates: (kind: CertificateKind, period: string) => http.get<CertificateCandidate[]>(`${T}/certificates`, { params: { kind, period } }),
  certificate: (thirdPartyId: string, kind: CertificateKind, period: string) => http.get<CertificateContent>(`${T}/certificates/${enc(thirdPartyId)}`, { params: { kind, period } }),
  certificateLog: (thirdPartyId?: string) => http.get<CertificateLog[]>(`${T}/certificates/log`, { params: thirdPartyId ? { thirdPartyId } : undefined }),
  sendCertificate: (b: { thirdPartyId: string; kind: CertificateKind; period: string; to?: string }) => http.post<{ sent: boolean; to: string; total: number; kind: CertificateKind; period: string }>(`${T}/certificates/send`, b),
  suffered: (period: string) => http.get<SufferedView>(`${T}/withholdings-suffered`, { params: { period } }),
  declarations: (params: { obligation?: TaxObligation; year?: number; status?: DeclarationStatus; jurisdiction?: string } = {}) => http.get<Declaration[]>(`${T}/declarations`, { params }),
  // ICA y ReteICA exigen `?jurisdiction=` (municipio); las nacionales no lo llevan.
  declaration: (o: TaxObligation, p: string, j?: string | null) => (j ? http.get<Declaration>(declUrl(o, p), jur(j)) : http.get<Declaration>(declUrl(o, p))),
  file: (o: TaxObligation, p: string, b: FileDeclarationBody, j?: string | null) => (j ? http.post<Declaration>(`${declUrl(o, p)}/file`, b, jur(j)) : http.post<Declaration>(`${declUrl(o, p)}/file`, b)),
  pay: (o: TaxObligation, p: string, b: PayDeclarationBody, j?: string | null) => (j ? http.post<Declaration>(`${declUrl(o, p)}/pay`, b, jur(j)) : http.post<Declaration>(`${declUrl(o, p)}/pay`, b)),
  repost: (o: TaxObligation, p: string, j?: string | null) => (j ? http.post<Declaration>(`${declUrl(o, p)}/repost`, {}, jur(j)) : http.post<Declaration>(`${declUrl(o, p)}/repost`, {})),
  attach: (o: TaxObligation, p: string, file: File, kind: AttachmentKind, j?: string | null) =>
    j ? uploadFile<Declaration>(`${declUrl(o, p)}/attachments`, file, 'file', { kind }, { jurisdiction: j }) : uploadFile<Declaration>(`${declUrl(o, p)}/attachments`, file, 'file', { kind }),
  attachment: (o: TaxObligation, p: string, id: string, j?: string | null) =>
    j
      ? http.get<{ url: string; name: string; contentType: string }>(`${declUrl(o, p)}/attachments/${enc(id)}`, jur(j))
      : http.get<{ url: string; name: string; contentType: string }>(`${declUrl(o, p)}/attachments/${enc(id)}`),

  downloadIva: (period: string, format: 'pdf' | 'xlsx') => downloadFile(`${T}/iva/${enc(period)}`, `iva-formulario-300-${period}.${format}`, { format }),
  downloadWithholding: (period: string, format: 'pdf' | 'xlsx') => downloadFile(`${T}/withholding/${enc(period)}`, `retencion-formulario-350-${period}.${format}`, { format }),
  downloadSuffered: (period: string) => downloadFile(`${T}/withholdings-suffered`, `retenciones-que-te-practicaron-${period}.xlsx`, { period, format: 'xlsx' }),
  downloadCertificate: (thirdPartyId: string, kind: CertificateKind, period: string, name = 'proveedor') =>
    downloadFile(`${T}/certificates/${enc(thirdPartyId)}`, `certificado-${kind === 'RETEIVA' ? 'reteiva' : 'retefuente'}-${period}-${slug(name)}.pdf`, { kind, period, format: 'pdf' }),
  openCertificate: (thirdPartyId: string, kind: CertificateKind, period: string) => openFile(`${T}/certificates/${enc(thirdPartyId)}?kind=${kind}&period=${enc(period)}&format=pdf`),
};

const slug = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'proveedor';

// ───────────────────────── Fechas y periodos ─────────────────────────

export function todayISO(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** Días desde hoy hasta una fecha AAAA-MM-DD (negativo si ya pasó). */
export function daysUntil(day: string | null | undefined, today = todayISO()): number | null {
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  return Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

/** Periodo de IVA que contiene hoy (según la periodicidad; bimestral si aún no se sabe). */
export const currentIvaPeriod = (periodicity: IvaPeriodicity | null | undefined, today = todayISO()) => taxPeriodFor('IVA', today, periodicity ?? 'BIMESTRAL');
/** Mes de retención: el anterior hasta que se vence (normalmente lo que toca presentar), si no el actual. */
export const currentWithholdingPeriod = (today = todayISO()) => taxPeriodFor('RETENCION', today);

export function periodLabel(key: string | null | undefined): string {
  if (!key) return '';
  if (/^\d{4}$/.test(key)) return `año ${key}`;
  return parseTaxPeriod(key)?.label ?? key;
}
export const periodLabelCap = (key: string | null | undefined) => periodLabel(key).replace(/^\w/, (c) => c.toUpperCase());

/** Periodo siguiente (para avanzar con las flechas). */
export function nextTaxPeriod(key: string): string | null {
  const p = parseTaxPeriod(key);
  if (!p) return null;
  if (p.kind === 'YEAR') return String(p.year + 1);
  const size = p.kind === 'MONTH' ? 12 : p.kind === 'BIMESTER' ? 6 : 3;
  if (p.index < size) {
    const idx = p.index + 1;
    return p.kind === 'MONTH' ? `${p.year}-${String(idx).padStart(2, '0')}` : `${p.year}-${p.kind === 'BIMESTER' ? 'B' : 'C'}${idx}`;
  }
  return p.kind === 'MONTH' ? `${p.year + 1}-01` : `${p.year + 1}-${p.kind === 'BIMESTER' ? 'B' : 'C'}1`;
}
export { previousTaxPeriod };

/** Periodos para elegir (del año del periodo y el anterior), del más reciente al más antiguo, sin pasar del actual. */
export function periodOptions(obligation: TaxObligation, current: string, periodicity?: PeriodFrequency | null, today = todayISO()) {
  const p = parseTaxPeriod(current);
  const year = p?.year ?? Number(today.slice(0, 4));
  const per: PeriodFrequency =
    p?.kind === 'QUADRIMESTER' ? 'CUATRIMESTRAL' : p?.kind === 'BIMESTER' ? 'BIMESTRAL' : p?.kind === 'MONTH' ? 'MENSUAL' : p?.kind === 'YEAR' ? 'ANUAL' : periodicity ?? 'BIMESTRAL';
  const nowKey = taxPeriodFor(obligation, today, per);
  const nowP = parseTaxPeriod(nowKey)!;
  const years = [...new Set([Math.max(year, nowP.year), year, year - 1, ...(per === 'ANUAL' ? [year - 2] : [])])].sort((a, b) => b - a);
  const keys = years.flatMap((y) => taxPeriodsOfYear(obligation, y, per).reverse()).filter((k) => parseTaxPeriod(k)!.from <= nowP.from);
  if (!keys.includes(current)) keys.unshift(current);
  return keys.map((k) => ({ value: k, label: periodLabelCap(k) }));
}

// ───────────────────────── Textos y estados ─────────────────────────

export const STATUS_VARIANT: Record<DeclarationStatus, 'warning' | 'primary' | 'success'> = { PENDING: 'warning', FILED: 'primary', PAID: 'success' };
export const statusLabel = (s: DeclarationStatus | null | undefined) => DECLARATION_STATUSES[s ?? 'PENDING']?.label ?? 'Pendiente';
export const statusHelp = (s: DeclarationStatus | null | undefined) => DECLARATION_STATUSES[s ?? 'PENDING']?.help ?? '';
export const obligationLabel = (o: TaxObligation, accountant = false) => (accountant ? TAX_OBLIGATIONS[o].accountantLabel : TAX_OBLIGATIONS[o].label);
export const periodicityLabel = (p: IvaPeriodicity | null | undefined) => (p ? `${IVA_PERIODICITIES[p].friendly} (${IVA_PERIODICITIES[p].label.toLowerCase()})` : 'Sin definir');

export const PERSON_TYPES: { value: PersonType; label: string }[] = [
  { value: 'NATURAL', label: 'Persona natural' },
  { value: 'JURIDICA', label: 'Persona jurídica (empresa)' },
];

export const SOURCE_LABELS: Record<string, string> = {
  TAX_PROFILE: 'guardado aquí',
  EINVOICING: 'tomado de Facturación electrónica',
  MERCHANT: 'tomado de los datos del negocio',
  PURCHASES: 'tomado de Compras',
};

export function dueText(daysLeft: number | null | undefined, dueDate?: string | null): string {
  if (!dueDate || daysLeft === null || daysLeft === undefined) return 'Fecha por confirmar';
  if (daysLeft === 0) return 'Vence hoy';
  if (daysLeft === 1) return 'Vence mañana';
  if (daysLeft > 0) return `Vence en ${daysLeft} días`;
  return daysLeft === -1 ? 'Venció ayer' : `Venció hace ${-daysLeft} días`;
}
export const dueTone = (daysLeft: number | null | undefined, status?: DeclarationStatus) =>
  status === 'PAID' ? 'success' : daysLeft === null || daysLeft === undefined ? 'default' : daysLeft < 0 ? 'danger' : daysLeft <= 5 ? 'warning' : 'default';

/** Nombres sencillos de las casillas más usadas (el oficial se ve en Modo contador). */
export const F300_FRIENDLY: Record<number, string> = {
  27: 'Ventas con IVA del 5 %',
  28: 'Ventas con IVA del 19 %',
  35: 'Ventas exentas (IVA 0 %)',
  39: 'Ventas excluidas de IVA',
  40: 'Otros ingresos sin IVA (p. ej. domicilios)',
  41: 'Total de lo que vendiste',
  42: 'Devoluciones de tus clientes',
  43: 'Ventas netas del periodo',
  50: 'Compras de mercancía con IVA del 5 %',
  51: 'Compras de mercancía con IVA del 19 %',
  52: 'Servicios que pagaste con IVA del 5 %',
  53: 'Servicios que pagaste con IVA del 19 %',
  54: 'Compras sin IVA',
  55: 'Total de lo que compraste',
  56: 'Devoluciones a tus proveedores',
  57: 'Compras netas del periodo',
  58: 'IVA que cobraste al 5 %',
  59: 'IVA que cobraste al 19 %',
  66: 'IVA que recuperas por devolver compras',
  67: 'Total IVA que cobraste',
  71: 'IVA de compras de mercancía al 5 %',
  72: 'IVA de compras de mercancía al 19 %',
  74: 'IVA de servicios al 5 %',
  75: 'IVA de servicios al 19 %',
  77: 'IVA de tus compras',
  79: 'IVA que devolviste a tus clientes',
  81: 'Total IVA que puedes descontar',
  82: 'IVA a pagar del periodo',
  83: 'Saldo a favor del periodo',
  84: 'Saldo a favor que traías',
  85: 'Retenciones de IVA que te hicieron',
  86: 'IVA a pagar después de descuentos',
  87: 'Sanciones',
  88: 'Total a pagar',
  89: 'Total saldo a favor',
  90: 'Saldo a favor que pides devolver',
  93: 'Saldo a favor para el siguiente periodo',
};

export const F350_FRIENDLY: Record<number, string> = {
  29: 'Pagos por honorarios (base)',
  31: 'Pagos por servicios (base)',
  33: 'Pagos de arriendo (base)',
  36: 'Compras (base)',
  41: 'Otros pagos (base)',
  54: 'Retención por honorarios',
  56: 'Retención por servicios',
  58: 'Retención por arriendos',
  61: 'Retención por compras',
  66: 'Retención por otros pagos',
  77: 'Retenciones devueltas por anulaciones',
  78: 'Total retención de renta',
  79: 'Retención de IVA a proveedores',
  81: 'Retención de IVA devuelta por anulaciones',
  82: 'Total retención de IVA',
  85: 'Total retenciones',
  86: 'Sanciones',
  87: 'Total a pagar',
};

/** Casillas de totales (se resaltan). */
export const KEY_CASILLAS: Record<string, number[]> = {
  '300': [41, 57, 67, 81, 88, 89, 93],
  '350': [78, 82, 85, 87],
  '310': [50, 52],
  '2593': [23, 30],
  '260': [30, 40, 41],
  ICA: [13, 23, 40, 41, 60],
  RETEICA: [13, 21],
};

/** Nombres sencillos de las casillas de la parte B (el oficial o el genérico se ve en Modo contador). */
export const F310_FRIENDLY: Record<number, string> = {
  27: 'Ventas de comidas y bebidas (base del 8 %)',
  34: 'Impuesto al consumo del 8 %',
  40: 'Bolsas entregadas (tarifa plena)',
  45: 'Impuesto de las bolsas (tarifa plena)',
  50: 'Total impuesto del bimestre',
  51: 'Sanciones',
  52: 'Total a pagar',
};
export const F2593_FRIENDLY: Record<number, string> = {
  10: 'Ingresos del bimestre',
  20: 'Impuesto SIMPLE',
  21: 'Parte del ICA (va a tus municipios)',
  22: 'Impuesto al consumo de comidas y bebidas',
  23: 'Total del anticipo',
  30: 'Valor a pagar',
};
export const F260_FRIENDLY: Record<number, string> = {
  10: 'Ingresos del año',
  20: 'Impuesto SIMPLE del año',
  21: 'Impuesto al consumo del año',
  22: 'Anticipos que ya pagaste',
  30: 'Total impuesto a cargo',
  40: 'Saldo a pagar',
  41: 'Saldo a favor',
};
export const FICA_FRIENDLY: Record<number, string> = {
  10: 'Lo que vendiste en la ciudad',
  11: 'Devoluciones y descuentos',
  12: 'Ingresos que no pagan ICA',
  13: 'Base para el impuesto',
  20: 'Impuesto de industria y comercio',
  21: 'Avisos y tableros',
  22: 'Sobretasa bomberil',
  23: 'Total del impuesto',
  30: 'Retenciones de ICA que te hicieron',
  31: 'Saldo a favor que traías',
  40: 'Saldo a pagar',
  41: 'Saldo a favor',
  50: 'Sanciones',
  60: 'Total a pagar',
};
export const FRETEICA_FRIENDLY: Record<number, string> = {
  10: 'Pagos a los que les retuviste',
  11: 'Retenciones que practicaste',
  12: 'Retenciones devueltas por anulaciones',
  13: 'Total retenciones',
  20: 'Sanciones',
  21: 'Total a pagar',
};
const FRIENDLY_BY_FORM: Record<string, Record<number, string>> = { '300': F300_FRIENDLY, '350': F350_FRIENDLY, '310': F310_FRIENDLY, '2593': F2593_FRIENDLY, '260': F260_FRIENDLY, ICA: FICA_FRIENDLY, RETEICA: FRETEICA_FRIENDLY };

export function casillaLabel(form: string, c: Pick<FilledCasilla, 'number' | 'label'>, accountant: boolean): string {
  if (accountant) return c.label;
  return FRIENDLY_BY_FORM[form]?.[c.number] ?? c.label;
}

/** Agrupa las casillas por sección; sin «todas» solo deja las que tienen valor y los totales. */
export function casillaSections(form: FormDraft, showAll: boolean) {
  const keys = new Set(KEY_CASILLAS[form.form] ?? []);
  const out: { section: string; casillas: FilledCasilla[] }[] = [];
  for (const c of form.casillas) {
    if (!showAll && !c.value && !keys.has(c.number)) continue;
    let g = out.find((s) => s.section === c.section);
    if (!g) out.push((g = { section: c.section, casillas: [] }));
    g.casillas.push(c);
  }
  return out;
}

export const IVA_KIND_LABELS: Record<IvaItemKind, { friendly: string; technical: string }> = {
  SALE: { friendly: 'Venta', technical: 'Venta gravada' },
  SALE_RETURN: { friendly: 'Devolución de cliente', technical: 'Devolución en ventas' },
  PURCHASE: { friendly: 'Compra o gasto', technical: 'IVA descontable' },
  PURCHASE_RETURN: { friendly: 'Devolución a proveedor', technical: 'Devolución en compras' },
  RETEIVA: { friendly: 'Retención de IVA que te hicieron', technical: 'ReteIVA sufrida (135517)' },
  MANUAL: { friendly: 'Movimiento manual', technical: 'Comprobante manual' },
};

export type IvaTab = 'sales' | 'purchases' | 'reteiva' | 'manual';
export const IVA_TAB_KINDS: Record<IvaTab, IvaItemKind[]> = {
  sales: ['SALE', 'SALE_RETURN'],
  purchases: ['PURCHASE', 'PURCHASE_RETURN'],
  reteiva: ['RETEIVA'],
  manual: ['MANUAL'],
};

/** Montos de IVA de un comprobante para mostrar (solo los que tienen valor). */
export function itemAmounts(i: IvaItem, accountant = false) {
  const n = (friendly: string, technical: string) => (accountant ? technical : friendly);
  const out: { key: string; label: string; amount: number; muted?: boolean }[] = [];
  if (i.ivaGenerated) out.push({ key: 'gen', label: n('IVA cobrado', 'IVA generado'), amount: i.ivaGenerated });
  if (i.ivaDeductible) out.push({ key: 'ded', label: n('IVA de la compra', 'IVA descontable'), amount: i.includedDeductible ?? i.ivaDeductible });
  if (i.excludedDeductible) out.push({ key: 'exc', label: n('No se puede descontar', 'Descontable excluido'), amount: i.excludedDeductible, muted: true });
  if (i.reteIva) out.push({ key: 'rete', label: n('Te retuvieron', 'ReteIVA'), amount: i.reteIva });
  return out;
}

/** Pasos de la liquidación en lenguaje sencillo: generado − descontable − ReteIVA − saldo a favor = resultado. */
export function liquidationSteps(t: IvaTotals, accountant = false) {
  const n = (friendly: string, technical: string) => (accountant ? technical : friendly);
  const rows: { key: string; label: string; help: string; amount: number; sign: '+' | '−' | '=' }[] = [
    { key: 'generated', label: n('IVA que cobraste en tus ventas', 'IVA generado'), help: 'El IVA de tus ventas no es tuyo: lo recibes para la DIAN.', amount: t.generated, sign: '+' },
    ...(t.purchaseReturns
      ? [{ key: 'purchaseReturns', label: n('IVA que te devolvieron tus proveedores', 'IVA recuperado en devoluciones en compras (casilla 66)'), help: 'Si devolviste mercancía a un proveedor, el IVA que habías descontado vuelve a sumar.', amount: t.purchaseReturns, sign: '+' as const }]
      : []),
    { key: 'deductible', label: n('IVA que pagaste en tus compras', 'IVA descontable por compras y gastos'), help: 'El IVA de tus compras y gastos con soporte válido se descuenta.', amount: t.deductible, sign: '−' },
    ...(t.salesReturns
      ? [{ key: 'salesReturns', label: n('IVA de lo que devolviste a tus clientes', 'IVA por devoluciones en ventas'), help: 'Cuando anulas una venta o haces una nota crédito, el IVA que habías cobrado se descuenta.', amount: t.salesReturns, sign: '−' as const }]
      : []),
    { key: 'reteIva', label: n('Retenciones de IVA que te hicieron', 'ReteIVA sufrida (casilla 85)'), help: 'Lo que tus clientes ya le pagaron a la DIAN por ti: es un anticipo.', amount: t.reteIvaSuffered, sign: '−' },
    { key: 'previous', label: n('Saldo a favor que traías', 'Saldo a favor del periodo anterior (casilla 84)'), help: 'Si en el periodo anterior pagaste de más, se descuenta aquí.', amount: t.previousBalance, sign: '−' },
  ];
  return rows;
}

// ───────────────────────── Enlaces del API → rutas del panel ─────────────────────────

/**
 * El API manda rutas del panel como texto (`/contabilidad/comprobantes/:id`, `/facturacion/documentos/:id`…).
 * Las traducimos a rutas con nombre (y solo internas); lo desconocido se ignora.
 */
export function taxLink(link: string | null | undefined): RouteLocationRaw | null {
  if (!link || typeof link !== 'string' || !link.startsWith('/') || link.startsWith('//')) return null;
  const [path = '', query = ''] = link.split('?');
  const q = Object.fromEntries(new URLSearchParams(query));
  const m = (re: RegExp) => re.exec(path)?.[1];
  let id: string | undefined;
  if ((id = m(/^\/contabilidad\/(?:comprobantes|movimientos)\/([\w-]+)$/))) return { name: 'accounting-voucher', params: { id } };
  if ((id = m(/^\/pedidos\/([\w-]+)$/))) return { name: 'order', params: { id } };
  if ((id = m(/^\/facturacion\/(?:documentos|facturas)\/([\w-]+)$/))) return { name: 'einvoice', params: { id } };
  if ((id = m(/^\/compras\/facturas\/([\w-]+)$/))) return { name: 'purchase-invoice', params: { id } };
  if ((id = m(/^\/compras\/notas-credito\/([\w-]+)$/))) return { name: 'purchase-credit-note', params: { id } };
  if (path === '/compras/caja-menor') return { name: 'purchases-petty-cash' };
  if (path === '/compras/configuracion') return { name: 'purchases-settings' };
  // Datos fiscales unificados (negocio y cada sede).
  if (path.startsWith('/configuracion/')) return fiscalRoute(link);
  if (path === '/contabilidad/pendientes') return { name: 'accounting-pending' };
  if (path === '/impuestos' || path === '/impuestos/') return { name: 'taxes' };
  if (path === '/impuestos/configuracion') return { name: 'taxes-profile' };
  if (path === '/impuestos/calendario') return { name: 'taxes-calendar' };
  if (path === '/impuestos/certificados') return { name: 'taxes-certificates', query: q };
  if (path === '/impuestos/retenciones-sufridas') return { name: 'taxes-suffered', query: q };
  if ((id = m(/^\/impuestos\/iva\/([\w-]+)$/))) return { name: 'taxes-iva', params: { period: id } };
  if ((id = m(/^\/impuestos\/retenciones\/([\w-]+)$/))) return { name: 'taxes-withholding', params: { period: id } };
  let c: RegExpExecArray | null;
  if ((c = /^\/impuestos\/(ica|reteica)(?:\/(\d{5})(?:\/([\w-]+))?)?$/.exec(path))) {
    const name = c[1] === 'ica' ? 'taxes-ica' : 'taxes-reteica';
    return c[2] ? { name, params: c[3] ? { cityCode: c[2], period: c[3] } : { cityCode: c[2] } } : { name };
  }
  if ((c = /^\/impuestos\/(consumo|bolsas|simple)(?:\/([\w-]+))?$/.exec(path))) {
    const name = c[1] === 'consumo' ? 'taxes-inc' : c[1] === 'bolsas' ? 'taxes-bags' : 'taxes-simple';
    return c[2] ? { name, params: { period: c[2] } } : { name };
  }
  return null;
}

/** Ruta de la página de una obligación y periodo (ICA y ReteICA, con su municipio). */
export function obligationRoute(o: TaxObligation, period: string, jurisdiction?: string | null): RouteLocationRaw {
  switch (o) {
    case 'IVA':
      return { name: 'taxes-iva', params: { period } };
    case 'RETENCION':
      return { name: 'taxes-withholding', params: { period } };
    case 'ICA':
    case 'RETEICA':
      return jurisdiction ? { name: o === 'ICA' ? 'taxes-ica' : 'taxes-reteica', params: { cityCode: jurisdiction, period } } : { name: 'taxes-ica' };
    case 'INC':
      return { name: 'taxes-inc', params: { period } };
    default:
      return { name: 'taxes-simple', params: { period } };
  }
}

/** Nombre corto de la obligación para listas: «IVA», «ICA de Bogotá D.C.», «Anticipo SIMPLE»… */
export function obligationShort(o: TaxObligation, jurisdictionName?: string | null): string {
  const base = TAX_OBLIGATIONS[o]?.friendly ?? o;
  return (o === 'ICA' || o === 'RETEICA') && jurisdictionName ? `${base} de ${jurisdictionName}` : base;
}

/** Casilla del valor a pagar y, si aplica, del saldo a favor, por obligación. */
export const RESULT_CASILLAS: Record<TaxObligation, { pay: number; favor?: number }> = {
  IVA: { pay: 88, favor: 93 },
  RETENCION: { pay: 87 },
  ICA: { pay: 40, favor: 41 },
  RETEICA: { pay: 21 },
  INC: { pay: 52 },
  SIMPLE_ANTICIPO: { pay: 30 },
  SIMPLE_ANUAL: { pay: 40, favor: 41 },
};
/** La declaración puede quedar con saldo a favor (IVA, ICA, SIMPLE anual). */
export const hasSaldoAFavor = (o: TaxObligation) => RESULT_CASILLAS[o]?.favor !== undefined;
/** Al presentar, VendeYa crea el asiento de cierre (IVA, ICA y SIMPLE anual); las demás, al pagar. */
export const settlesOnFile = (o: TaxObligation) => o === 'IVA' || o === 'ICA' || o === 'SIMPLE_ANUAL';

// ───────────────────────── Formularios de presentación y pago ─────────────────────────

export interface FileForm {
  formNumber: string;
  filedAt: string;
  amountDue: number | null;
  saldoAFavor: number | null;
  notes: string;
}

export function fileErrors(f: FileForm, o: { periodEnd?: string | null; today?: string; obligation: TaxObligation }): Partial<Record<keyof FileForm, string>> {
  const e: Partial<Record<keyof FileForm, string>> = {};
  const num = f.formNumber.trim();
  if (!num) e.formNumber = 'Escribe el número del formulario que te dio la DIAN';
  else if (!/^\d{6,20}$/.test(num)) e.formNumber = 'Solo dígitos, entre 6 y 20 (sin puntos ni espacios)';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.filedAt)) e.filedAt = 'Elige la fecha en que la presentaste';
  else if (o.today && f.filedAt > o.today) e.filedAt = 'La fecha no puede ser futura';
  else if (o.periodEnd && f.filedAt <= o.periodEnd) e.filedAt = 'Se presenta después de que termina el periodo';
  if (f.amountDue !== null && (!Number.isInteger(f.amountDue) || f.amountDue < 0)) e.amountDue = 'Usa pesos enteros, sin decimales';
  if (hasSaldoAFavor(o.obligation) && f.saldoAFavor !== null && (!Number.isInteger(f.saldoAFavor) || f.saldoAFavor < 0)) e.saldoAFavor = 'Usa pesos enteros, sin decimales';
  if (f.notes.length > 500) e.notes = 'Máximo 500 caracteres';
  else if (/[<>]/.test(f.notes)) e.notes = 'No uses los caracteres < o >';
  return e;
}

export function filePayload(f: FileForm, obligation: TaxObligation, reteIvaPeriods?: string[]): FileDeclarationBody {
  return {
    formNumber: f.formNumber.trim(),
    filedAt: f.filedAt,
    ...(f.amountDue !== null ? { amountDue: f.amountDue } : {}),
    ...(hasSaldoAFavor(obligation) && f.saldoAFavor !== null ? { saldoAFavor: f.saldoAFavor } : {}),
    ...(obligation === 'IVA' && reteIvaPeriods?.length ? { reteIvaPeriods } : {}),
    ...(f.notes.trim() ? { notes: f.notes.trim() } : {}),
  };
}

export interface PayForm {
  paidAt: string;
  interest: number | null;
  method: PaymentMethodOut;
  fromAccountId: string | null;
  reference: string;
}

export function payErrors(f: PayForm, o: { amountDue: number; filedAt?: string | null; today?: string }): Partial<Record<keyof PayForm | 'amount', string>> {
  const e: Partial<Record<keyof PayForm | 'amount', string>> = {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.paidAt)) e.paidAt = 'Elige la fecha del pago';
  else if (o.today && f.paidAt > o.today) e.paidAt = 'La fecha no puede ser futura';
  else if (o.filedAt && f.paidAt < o.filedAt) e.paidAt = 'El pago no puede ser antes de la presentación';
  if (f.interest !== null && (!Number.isInteger(f.interest) || f.interest < 0)) e.interest = 'Usa pesos enteros, sin decimales';
  if (o.amountDue + (f.interest ?? 0) <= 0) e.amount = TAX_MESSAGES.NOTHING_TO_PAY;
  if (f.reference.length > 80) e.reference = 'Máximo 80 caracteres';
  else if (/[<>]/.test(f.reference)) e.reference = 'No uses los caracteres < o >';
  return e;
}

export function payPayload(f: PayForm, amountDue: number): PayDeclarationBody {
  const interest = f.interest ?? 0;
  return {
    paidAt: f.paidAt,
    amount: amountDue + interest,
    ...(interest ? { interest } : {}),
    ...(f.fromAccountId ? { fromAccountId: f.fromAccountId } : { method: f.method }),
    ...(f.reference.trim() ? { reference: f.reference.trim() } : {}),
  };
}

// ───────────────────────── Errores ─────────────────────────

const FRIENDLY: Record<string, string> = {
  PLAN_FEATURE_REQUIRED: 'Impuestos está disponible en los planes Pro y Distribuidor.',
  ALREADY_FILED: TAX_MESSAGES.ALREADY_FILED,
  NOT_FILED: TAX_MESSAGES.NOT_FILED,
  ALREADY_PAID: TAX_MESSAGES.ALREADY_PAID,
  NOTHING_TO_PAY: TAX_MESSAGES.NOTHING_TO_PAY,
  TAX_PROFILE_REQUIRED: TAX_MESSAGES.PROFILE_REQUIRED,
  PERIOD_MISMATCH: TAX_MESSAGES.PERIOD_MISMATCH,
  INVALID_PERIOD: TAX_MESSAGES.INVALID_PERIOD,
  NO_EMAIL: TAX_MESSAGES.NO_EMAIL,
  FILE_TOO_LARGE: 'El archivo pesa más de 5 MB.',
  FILE_TYPE: 'Solo se aceptan PDF, JPG, PNG o WebP.',
  ATTACHMENT_LIMIT: 'Ya hay 10 archivos adjuntos en esta declaración.',
};

export function friendlyError(e: unknown, fallback = 'No se pudo completar la acción.'): string {
  const err = toApiError(e);
  if (err.code === 'AMOUNT_MISMATCH') {
    const expected = Number(err.details?.expected);
    return expected ? `${TAX_MESSAGES.AMOUNT_MISMATCH} Debe ser $${expected.toLocaleString('es-CO')}.` : TAX_MESSAGES.AMOUNT_MISMATCH;
  }
  if (FRIENDLY[err.code]) return FRIENDLY[err.code]!;
  // El API manda mensajes en español listos para mostrar; un error genérico usa el texto de la acción.
  return err.code === 'ERROR' || !err.messages.length ? fallback : err.messages.join('. ');
}

/** Archivos aceptados para adjuntar a la declaración. */
export const ATTACH_ACCEPT = 'application/pdf,image/jpeg,image/png,image/webp';
export function attachmentError(file: File): string | null {
  if (!/^(application\/pdf|image\/(jpeg|png|webp))$/.test(file.type)) return 'Solo se aceptan PDF, JPG, PNG o WebP.';
  if (file.size > 5 * 1024 * 1024) return 'El archivo pesa más de 5 MB.';
  return null;
}
