import { formatCOP, formatDate, paymentFee, SOURCE_TYPES, thirdPartyDv, voucherDisplayNumber, type FiscalMissingItem, type PlanFeature, type Role } from '@vendeya/shared';
import type { RouteLocationRaw } from 'vue-router';
import { http } from '@/lib/api';
import { downloadFile, uploadFile } from '@/lib/download';
import type { Paged } from '@/lib/types';
import { safeRedirect } from '@/router/guards';
import { BUSINESS_TYPES, FRAMEWORKS, levelOf, type BankKind, type BusinessType, type Framework, type VoucherStatus, type VoucherType } from './labels';

/**
 * Contabilidad — Fase 1 (planes Pro y Distribuidor).
 * Contrato: prefijo `/api/accounting`. Todo el dinero viaja en PESOS enteros.
 */

// ───────────────────────── Roles y acceso ─────────────────────────

/** Administran la contabilidad (configuran, contabilizan, cierran). */
export const ACC_EDITORS: Role[] = ['OWNER', 'ADMIN', 'ACCOUNTANT'];
/** Consultan (solo lectura incluida). */
export const ACC_VIEWERS: Role[] = ['OWNER', 'ADMIN', 'ACCOUNTANT', 'READONLY'];
/** Pueden reabrir un mes cerrado. */
export const ACC_REOPENERS: Role[] = ['OWNER', 'ACCOUNTANT'];

/** hidden: no aparece · locked: fuera del plan · manage: administra · view: solo consulta. */
export type AccountingAccess = 'hidden' | 'locked' | 'manage' | 'view';

export function accountingAccess(role: Role | null | undefined, features: readonly PlanFeature[] | null | undefined): AccountingAccess {
  if (!role || !ACC_VIEWERS.includes(role)) return 'hidden';
  if (!features?.includes('accounting')) return 'locked';
  return ACC_EDITORS.includes(role) ? 'manage' : 'view';
}

/** "Modo contador" por defecto: encendido para el contador, apagado para los demás. */
export const defaultAccountantMode = (role: Role | null | undefined) => role === 'ACCOUNTANT';
export const accountantModeKey = (userId: string | null | undefined) => `vy.accounting.accountantMode.${userId ?? 'anon'}`;

// ───────────────────────── Tipos del contrato ─────────────────────────

export interface PaymentAccount {
  method: string;
  accountId: string | null;
}
export interface MethodFee {
  method: string;
  /** Porcentaje (p. ej. 2.99). */
  pct: number;
  /** Valor fijo en pesos. */
  fixed: number;
}

export interface AccountingSettings {
  configured: boolean;
  /** Solo en la respuesta de `POST /setup`: operaciones desde la fecha de inicio puestas en cola. */
  backfillQueued?: number;
  framework: Framework | null;
  businessType: BusinessType | string | null;
  /** Marco y tipo de negocio guardados de verdad en los datos fiscales (null si no; `framework`/`businessType` traen el valor por defecto). */
  configuredFramework?: Framework | null;
  configuredBusinessType?: BusinessType | null;
  startDate: string | null;
  accountantMode?: boolean;
  paymentAccounts: PaymentAccount[];
  fees: MethodFee[];
  /** Faltantes de caja del POS: gasto del negocio o cuenta por cobrar al cajero. */
  cashShortageTreatment?: 'EXPENSE' | 'EMPLOYEE';
  /** Datos fiscales del negocio que faltan (se editan en Configuración › Datos fiscales). */
  fiscalMissing?: FiscalMissingItem[];
}

export interface SetupBank {
  name: string;
  kind: BankKind;
}
export interface SetupPayload {
  businessType: BusinessType;
  framework: Framework;
  startDate: string;
  banks: SetupBank[];
}

export interface PendingAction {
  kind: string;
  message: string;
  action?: { label: string; to: string | RouteLocationRaw } | null;
}
export interface SummaryOtherLine {
  accountId: string;
  code: string;
  name: string;
  friendlyName: string;
  kind: 'INCOME' | 'EXPENSE';
  amount: number;
  /** Enlace a los movimientos del mes de esa cuenta. */
  to: string;
}
export interface MonthSummary {
  /** Ventas sin IVA (ingresos operacionales netos de devoluciones). */
  sales: number;
  /** Lo que recibiste: ventas sin IVA + IVA + INC (cuadra con el total de los pedidos). */
  salesWithTax?: number;
  salesTaxes?: { iva: number; inc: number };
  /** Ventas con impuestos por origen (pedidos y POS, facturas directas, devoluciones, manuales). */
  salesBreakdown?: { orders: number; invoices: number; returns: number; other: number };
  costOfSales: number;
  costBreakdown?: { merchandise: number; inventoryAdjustments: number };
  salesProfit?: number;
  grossProfit: number;
  expenses: number;
  otherIncome?: number;
  otherLines?: SummaryOtherLine[];
  links?: { sales?: string; cost?: string; adjustments?: string };
  profit: number;
  cash: number;
  banks: number;
  pending: { count: number; items: PendingAction[] };
  /** Lo que gastaste en el mes (gastos, servicios de compras y caja menor, con IVA; sin mercancía). */
  spent?: number;
  spentBreakdown?: { total: number; expenses: number; services: number; pettyCash: number; link?: string };
  /** Cuentas por pagar a proveedores (módulo Compras). */
  payablesDetail?: { total: number; dueThisWeek: number; overdue: number; link?: string };
}

export interface Account {
  id: string;
  code: string;
  name: string;
  friendlyName?: string | null;
  /** Nivel del API (1 clase … 5 auxiliar). El panel calcula el nivel por la longitud del código. */
  level?: number | string;
  nature: 'DEBIT' | 'CREDIT';
  parentCode: string | null;
  postable: boolean;
  active: boolean;
  requiresThirdParty: boolean;
  requiresCostCenter: boolean;
  hasMovements?: boolean;
  /** Creada por el comercio (se puede borrar si nunca tuvo movimientos). */
  custom?: boolean;
}

export interface ThirdParty {
  id: string;
  docType: string;
  docNumber: string;
  dv?: number | null;
  /** "900123456-8" (con DV si aplica), calculado por el API. */
  displayDocument?: string;
  personType?: 'NATURAL' | 'JURIDICA';
  name: string;
  tradeName?: string | null;
  roles: string[];
  regime?: string | null;
  responsibilities?: string[];
  /** Municipio (código DANE de 5 dígitos). */
  cityCode?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  active?: boolean;
}
export interface ThirdPartyForm {
  docType: string;
  docNumber: string;
  personType: 'NATURAL' | 'JURIDICA';
  name: string;
  roles: string[];
  regime: string;
  responsibilities: string[];
  cityCode: string;
  email: string;
  phone: string;
  active: boolean;
}

export interface CostCenter {
  id: string;
  code: string;
  name: string;
  locationId?: string | null;
  locationName?: string | null;
  active: boolean;
}

export interface VoucherLine {
  id?: string;
  lineNo?: number;
  accountId: string;
  accountCode?: string;
  accountName?: string;
  friendlyName?: string | null;
  /** Forma alternativa (anidada) por compatibilidad. */
  account?: Pick<Account, 'id' | 'code' | 'name' | 'friendlyName'> | null;
  thirdPartyId?: string | null;
  thirdPartyName?: string | null;
  thirdPartyDocument?: string | null;
  costCenterId?: string | null;
  costCenterName?: string | null;
  debit: number;
  credit: number;
  description?: string | null;
}

export interface VoucherAttachment {
  key?: string;
  name?: string;
  contentType?: string;
  uploadedAt?: string;
  url?: string | null;
}

export interface VoucherSource {
  type: string;
  id: string | null;
  kind?: string | null;
  label?: string | null;
}

export interface Voucher {
  id: string;
  type: VoucherType | string;
  typeLabel?: string;
  typeFriendly?: string;
  number?: number | null;
  displayNumber?: string;
  status: VoucherStatus | string;
  statusLabel?: string;
  date: string;
  period?: string;
  description?: string | null;
  totalDebit?: number;
  totalCredit?: number;
  automatic?: boolean;
  source?: VoucherSource | null;
  reversalOfId?: string | null;
  reversalOfNumber?: string | null;
  reversedById?: string | null;
  reversedByNumber?: string | null;
  reverseReason?: string | null;
  createdAt?: string;
  postedAt?: string | null;
  lines?: VoucherLine[];
  attachments?: VoucherAttachment[];
}

/** Cuenta de una línea, venga plana (API) o anidada. */
export function lineAccount(l: VoucherLine): { code: string; name: string; friendlyName: string | null } | null {
  if (l.account) return { code: l.account.code, name: l.account.name, friendlyName: l.account.friendlyName ?? null };
  if (l.accountCode) return { code: l.accountCode, name: l.accountName ?? '', friendlyName: l.friendlyName ?? null };
  return null;
}

export interface VoucherInput {
  type: VoucherType;
  date: string;
  description: string;
  lines: { accountId: string; thirdPartyId: string | null; costCenterId: string | null; debit: number; credit: number; description?: string }[];
}

export interface Period {
  period: string;
  label?: string;
  status: 'OPEN' | 'CLOSED';
  closedAt?: string | null;
  closedBy?: string | null;
  reopenedAt?: string | null;
  reopenedBy?: string | null;
  reopenReason?: string | null;
  /** Movimientos contabilizados y borradores del mes. */
  vouchers?: number;
  drafts?: number;
}

/** Cuenta asignada a un papel de una regla (vista del API). */
interface RuleAccountView {
  accountId: string | null;
  code?: string | null;
  name?: string | null;
  friendlyName?: string | null;
  accountActive?: boolean;
}
export interface RuleRole extends RuleAccountView {
  role: string;
  label: string;
  help?: string;
  byCategory?: boolean;
  byMethod?: boolean;
}
export interface RuleEvent {
  event: string;
  label: string;
  friendly?: string;
  help?: string;
  roles: RuleRole[];
}
export interface RuleOverride extends RuleAccountView {
  id?: string;
  event: string;
  role: string;
  categoryId: string | null;
  categoryName?: string | null;
  method: string | null;
}
export interface RulesView {
  events: RuleEvent[];
  overrides: RuleOverride[];
}
/** Cambio de regla para `PUT /rules`. `accountId: null` elimina una excepción. */
export interface RuleChange {
  event: string;
  role: string;
  categoryId: string | null;
  method: string | null;
  accountId: string | null;
}

/** Cambios entre las reglas originales y las editadas (base y excepciones, incluidas las eliminadas). */
export function ruleChanges(before: RulesView, after: RulesView): RuleChange[] {
  const out: RuleChange[] = [];
  for (const ev of after.events) {
    for (const r of ev.roles) {
      const prev = before.events.find((e) => e.event === ev.event)?.roles.find((x) => x.role === r.role);
      if (r.accountId && r.accountId !== prev?.accountId) out.push({ event: ev.event, role: r.role, categoryId: null, method: null, accountId: r.accountId });
    }
  }
  const key = (o: Pick<RuleOverride, 'event' | 'role' | 'categoryId' | 'method'>) => `${o.event}|${o.role}|${o.categoryId ?? '*'}|${o.method ?? '*'}`;
  const prevOv = new Map(before.overrides.map((o) => [key(o), o]));
  const nextOv = new Map(after.overrides.map((o) => [key(o), o]));
  for (const [k, o] of nextOv) {
    if (o.accountId && o.accountId !== prevOv.get(k)?.accountId) out.push({ event: o.event, role: o.role, categoryId: o.categoryId, method: o.method, accountId: o.accountId });
  }
  for (const [k, o] of prevOv) if (!nextOv.has(k)) out.push({ event: o.event, role: o.role, categoryId: o.categoryId, method: o.method, accountId: null });
  return out;
}

export interface PendingItem {
  id: string;
  sourceType: string;
  sourceId?: string | null;
  kind?: string | null;
  /** "Venta · Pedido o venta" (armado por el API). */
  label?: string | null;
  reason: string | null;
  attempts?: number;
  sourceDate?: string | null;
  updatedAt?: string;
}

export interface ReportRow {
  date?: string;
  voucherId?: string;
  voucherNumber?: string | number | null;
  voucherType?: string;
  accountId?: string;
  accountCode?: string;
  accountName?: string;
  thirdPartyName?: string | null;
  costCenterName?: string | null;
  description?: string | null;
  debit: number;
  credit: number;
  balance?: number;
}
export interface ReportAccountSummary {
  accountId: string;
  code: string;
  name: string;
  friendlyName?: string | null;
  opening: number;
  debit: number;
  credit: number;
  closing: number;
}
export interface ReportResult {
  rows: ReportRow[];
  openingBalance?: number;
  closingBalance?: number;
  totals: { debit: number; credit: number };
  /** Auxiliar por tercero: saldos por cuenta. */
  byAccount?: ReportAccountSummary[];
}

export interface TrialBalanceRow {
  accountId?: string;
  code: string;
  name: string;
  friendlyName?: string | null;
  level?: number;
  postable?: boolean;
  /** Saldos con signo: positivo = débito, negativo = crédito (calculados desde las columnas del API). */
  openingBalance?: number;
  openingDebit?: number;
  openingCredit?: number;
  debit: number;
  credit: number;
  closingBalance?: number;
  closingDebit?: number;
  closingCredit?: number;
}
export interface TrialBalance {
  rows: TrialBalanceRow[];
  totals?: { debit: number; credit: number } | null;
  /** El API lo calcula (débitos = créditos y saldos iniciales/finales cuadrados). */
  balanced?: boolean;
  periodLabel?: string;
}

/** Normaliza el balance de prueba: columnas débito/crédito de saldos → saldo con signo. */
export function normalizeTrialBalance(raw: unknown): TrialBalance {
  const r = (raw ?? {}) as { rows?: TrialBalanceRow[]; totals?: { debit: number; credit: number } | null; balanced?: boolean; periodLabel?: string };
  const src: TrialBalanceRow[] = Array.isArray(raw) ? (raw as TrialBalanceRow[]) : (r.rows ?? []);
  const signed = (bal: number | undefined, d: number | undefined, c: number | undefined) => (bal !== undefined ? bal : d !== undefined || c !== undefined ? (d ?? 0) - (c ?? 0) : undefined);
  return {
    rows: src.map((x) => ({ ...x, openingBalance: signed(x.openingBalance, x.openingDebit, x.openingCredit), closingBalance: signed(x.closingBalance, x.closingDebit, x.closingCredit) })),
    totals: Array.isArray(raw) ? null : (r.totals ?? null),
    balanced: Array.isArray(raw) ? undefined : r.balanced,
    periodLabel: Array.isArray(raw) ? undefined : r.periodLabel,
  };
}

// ───────────────────────── Cliente HTTP ─────────────────────────

const base = '/accounting';
const clean = (f: Record<string, unknown>) => Object.fromEntries(Object.entries(f).filter(([, v]) => v !== '' && v !== undefined && v !== null));

/** Acepta lista simple o paginada (`{ items }`). */
export function asList<T>(r: T[] | { items?: T[]; rows?: T[] } | null | undefined): T[] {
  if (!r) return [];
  if (Array.isArray(r)) return r;
  return r.items ?? r.rows ?? [];
}
export function asPaged<T>(r: T[] | Partial<Paged<T>>, pageSize = 20): Paged<T> {
  if (Array.isArray(r)) return { items: r, total: r.length, page: 1, pageSize, pages: 1 };
  const items = r.items ?? [];
  return { items, total: r.total ?? items.length, page: r.page ?? 1, pageSize: r.pageSize ?? pageSize, pages: r.pages ?? 1 };
}

export const accountingApi = {
  settings: () => http.get<AccountingSettings>(`${base}/settings`, { silent: true }),
  setup: (b: SetupPayload) => http.post<AccountingSettings>(`${base}/setup`, b),
  updateSettings: (b: Partial<Pick<AccountingSettings, 'framework' | 'fees' | 'paymentAccounts' | 'cashShortageTreatment'>>) => http.patch<AccountingSettings>(`${base}/settings`, b),
  /** Preferencia del usuario actual (también se guarda en este navegador). */
  saveAccountantMode: (accountantMode: boolean) => http.patch<AccountingSettings>(`${base}/settings`, { accountantMode }, { silent: true }),
  summary: (month: string) => http.get<MonthSummary>(`${base}/summary`, { params: { month } }),

  accounts: (params: { q?: string; active?: boolean } = {}) => http.get<Account[] | { items: Account[] }>(`${base}/accounts`, { params: clean(params) }).then(asList),
  createAccount: (b: { parentCode: string; code?: string; name: string; requiresThirdParty: boolean; requiresCostCenter: boolean }) => http.post<Account>(`${base}/accounts`, b),
  updateAccount: (id: string, b: Partial<Pick<Account, 'name' | 'active' | 'requiresThirdParty' | 'requiresCostCenter'>>) => http.patch<Account>(`${base}/accounts/${id}`, b),
  deleteAccount: (id: string) => http.delete(`${base}/accounts/${id}`),

  thirdParties: (params: Record<string, unknown> = {}) => http.get<ThirdParty[] | Paged<ThirdParty>>(`${base}/third-parties`, { params: clean(params) }).then((r) => asPaged(r)),
  createThirdParty: (b: Record<string, unknown>) => http.post<ThirdParty>(`${base}/third-parties`, b),
  updateThirdParty: (id: string, b: Record<string, unknown>) => http.patch<ThirdParty>(`${base}/third-parties/${id}`, b),

  costCenters: () => http.get<CostCenter[] | { items: CostCenter[] }>(`${base}/cost-centers`).then(asList),
  createCostCenter: (b: { code: string; name: string; locationId?: string | null }) => http.post<CostCenter>(`${base}/cost-centers`, b),
  /** Solo nombre y estado (el código y la sede no cambian). */
  updateCostCenter: (id: string, b: { name?: string; active?: boolean }) => http.patch<CostCenter>(`${base}/cost-centers/${id}`, b),

  vouchers: (params: Record<string, unknown>) => http.get<Voucher[] | Paged<Voucher>>(`${base}/vouchers`, { params: clean(params) }).then((r) => asPaged(r)),
  voucher: (id: string) => http.get<Voucher>(`${base}/vouchers/${id}`),
  createVoucher: (b: VoucherInput) => http.post<Voucher>(`${base}/vouchers`, b),
  updateVoucher: (id: string, b: VoucherInput) => http.patch<Voucher>(`${base}/vouchers/${id}`, b),
  postVoucher: (id: string) => http.post<Voucher>(`${base}/vouchers/${id}/post`),
  reverseVoucher: (id: string, reason: string) => http.post<Voucher>(`${base}/vouchers/${id}/reverse`, { reason }),
  deleteVoucher: (id: string) => http.delete(`${base}/vouchers/${id}`),
  /** Devuelve el comprobante actualizado con sus adjuntos. */
  attach: (id: string, file: File) => uploadFile<Voucher>(`${base}/vouchers/${id}/attachments`, file),

  periods: (year: number) => http.get<Period[] | { items: Period[] }>(`${base}/periods`, { params: { year } }).then(asList),
  closePeriod: (period: string) => http.post<Period>(`${base}/periods/${yyyymm(period)}/close`),
  reopenPeriod: (period: string, reason: string) => http.post<Period>(`${base}/periods/${yyyymm(period)}/reopen`, { reason }),

  rules: () => http.get<RulesView>(`${base}/rules`).then((r) => ({ events: r?.events ?? [], overrides: r?.overrides ?? [] })),
  saveRules: (rules: RuleChange[]) => http.put<RulesView>(`${base}/rules`, { rules }),

  pending: () => http.get<PendingItem[] | Paged<PendingItem>>(`${base}/pending`).then(asList),
  retry: (id: string) => http.post<{ id?: string; status?: string; voucherId?: string | null; reason?: string | null }>(`${base}/pending/${id}/retry`),
  backfill: (from: string) => http.post<{ queued: number }>(`${base}/backfill`, { from }),
  /** Avanzado: reclasifica los ajustes de inventario de un mes abierto (reverso + nuevo asiento). */
  reclassifyAdjustments: (period: string) => http.post<{ period: string; reclassified: number; unchanged: number }>(`${base}/reclassify-adjustments`, { period }),

  journal: (p: { from: string; to: string; costCenterId?: string }) => http.get<unknown>(`${base}/reports/journal`, { params: clean(p) }).then(normalizeReport),
  ledger: (p: { accountId: string; from: string; to: string }) => http.get<unknown>(`${base}/reports/ledger`, { params: clean(p) }).then(normalizeReport),
  thirdPartyReport: (p: { thirdPartyId: string; from: string; to: string }) => http.get<unknown>(`${base}/reports/third-party`, { params: clean(p) }).then(normalizeReport),
  trialBalance: (p: { period: string; costCenterId?: string }) => http.get<unknown>(`${base}/reports/trial-balance`, { params: clean(p) }).then(normalizeTrialBalance),

  /** Excel de cualquier reporte (`format=xlsx`). */
  downloadReport: (report: 'journal' | 'ledger' | 'third-party' | 'trial-balance', params: Record<string, unknown>, filename: string) =>
    downloadFile(`${base}/reports/${report}`, filename, { ...clean(params), format: 'xlsx' }),
  downloadVouchersCsv: (from: string, to: string) => downloadFile(`${base}/export/vouchers.csv`, `movimientos-contables-${from}-a-${to}.csv`, clean({ from, to })),
};

/** "2026-11" → "202611" (ruta de periodos). */
export const yyyymm = (period: string) => period.replace('-', '');
/** "202611" o "2026-11" → "2026-11". */
export const periodKey = (p: string) => (/^\d{6}$/.test(p) ? `${p.slice(0, 4)}-${p.slice(4)}` : p.slice(0, 7));

/** Reportes con filas: acepta `{ rows }`, `{ items }` o comprobantes con `lines`. */
export function normalizeReport(raw: unknown): ReportResult {
  const r = (raw ?? {}) as {
    rows?: ReportRow[];
    items?: (ReportRow | Voucher)[];
    vouchers?: Voucher[];
    movements?: (ReportRow & { voucher?: string })[];
    openingBalance?: number;
    closingBalance?: number;
    opening?: number;
    closing?: number;
    byAccount?: ReportAccountSummary[];
    totals?: { debit: number; credit: number };
  };
  const src: unknown[] = Array.isArray(raw) ? raw : (r.rows ?? r.vouchers ?? r.movements ?? r.items ?? []);
  const rows: ReportRow[] = src.flatMap((x): ReportRow[] => {
    const v = x as Voucher;
    if (Array.isArray(v.lines)) {
      return v.lines.map((l) => ({
        date: v.date,
        voucherNumber: v.displayNumber ?? v.number ?? null,
        voucherType: v.type,
        voucherId: (l as { voucherId?: string }).voucherId ?? v.id,
        accountId: l.accountId,
        accountCode: lineAccount(l)?.code,
        accountName: lineAccount(l)?.name,
        thirdPartyName: l.thirdPartyName ?? null,
        costCenterName: l.costCenterName ?? null,
        description: l.description ?? v.description ?? null,
        debit: l.debit ?? 0,
        credit: l.credit ?? 0,
      }));
    }
    const m = x as ReportRow & { voucher?: string };
    return [{ ...m, voucherNumber: m.voucherNumber ?? m.voucher ?? null }];
  });
  const totals = r.totals ?? sumDebitCredit(rows);
  return { rows, totals, openingBalance: r.openingBalance ?? r.opening, closingBalance: r.closingBalance ?? r.closing, byAccount: r.byAccount };
}

export function sumDebitCredit(rows: { debit?: number | null; credit?: number | null }[]): { debit: number; credit: number } {
  let debit = 0;
  let credit = 0;
  for (const x of rows) {
    debit += Number(x.debit) || 0;
    credit += Number(x.credit) || 0;
  }
  return { debit, credit };
}

// ───────────────────────── Fechas y meses ─────────────────────────

/** Fecha local de Colombia en formato YYYY-MM-DD. */
export function todayISO(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
export const currentMonth = (now = new Date()) => todayISO(now).slice(0, 7);
export const firstDayOfMonth = (now = new Date()) => `${currentMonth(now)}-01`;

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}
export function monthBounds(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
/** "2026-11" → "noviembre de 2026". */
export function monthName(month: string): string {
  const [y, m] = periodKey(month).split('-').map(Number) as [number, number];
  return `${MONTHS[m - 1] ?? ''} de ${y}`;
}
/**
 * Fecha contable para mostrar (DD/MM/AAAA). El API envía los días como «AAAA-MM-DD» (día en Colombia):
 * se leen al mediodía UTC para que el formateo en hora de Bogotá no los corra al día anterior.
 */
export function accountingDay(value: string | null | undefined): string {
  if (!value) return '';
  return formatDate(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T12:00:00Z` : value);
}

export const monthNameCap = (month: string) => monthName(month).replace(/^\w/, (c) => c.toUpperCase());

// ───────────────────────── Asistente de configuración ─────────────────────────

export interface WizardState {
  businessType: BusinessType | '';
  framework: Framework | '';
  banks: SetupBank[];
  startDate: string;
}

export const MAX_BANKS = 10;
export const WIZARD_STEPS = ['business', 'framework', 'banks', 'start'] as const;
export type WizardStep = (typeof WIZARD_STEPS)[number];

export function bankNameError(name: string, existing: SetupBank[]): string | null {
  const n = name.trim();
  if (n.length < 2) return 'Escribe el nombre del banco o billetera';
  if (n.length > 60) return 'Máximo 60 caracteres';
  if (/[<>]/.test(n)) return 'El nombre no puede tener < ni >';
  if (existing.some((b) => b.name.trim().toLowerCase() === n.toLowerCase())) return 'Ya lo agregaste';
  return null;
}

/** Errores del paso indicado (o de todos si no se indica). */
export function wizardErrors(s: WizardState, step?: WizardStep, today = todayISO()): Record<string, string> {
  const e: Record<string, string> = {};
  const check = (k: WizardStep) => !step || step === k;
  if (check('business') && !(s.businessType && s.businessType in BUSINESS_TYPES)) e.businessType = 'Elige el tipo de negocio';
  if (check('framework') && !(s.framework && s.framework in FRAMEWORKS)) e.framework = 'Elige el marco normativo';
  if (check('banks')) {
    const names = s.banks.map((b) => b.name.trim().toLowerCase());
    if (s.banks.length > MAX_BANKS) e.banks = `Elige máximo ${MAX_BANKS} bancos y billeteras`;
    else if (s.banks.some((b) => b.name.trim().length < 2 || /[<>]/.test(b.name))) e.banks = 'Revisa los nombres de tus bancos y billeteras';
    else if (new Set(names).size !== names.length) e.banks = 'Hay bancos repetidos';
  }
  if (check('start')) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s.startDate) || Number.isNaN(Date.parse(s.startDate))) e.startDate = 'Elige la fecha desde la que quieres contabilizar';
    else if (s.startDate > today) e.startDate = 'La fecha no puede ser futura';
    else if (s.startDate < '2000-01-01') e.startDate = 'Elige una fecha desde el año 2000';
  }
  return e;
}

export function setupPayload(s: WizardState): SetupPayload {
  return {
    businessType: s.businessType as BusinessType,
    framework: s.framework as Framework,
    startDate: s.startDate,
    banks: s.banks.map((b) => ({ name: b.name.trim(), kind: b.kind })),
  };
}

// ───────────────────────── Partida doble ─────────────────────────

export interface DraftLine {
  key: string;
  accountId: string | null;
  thirdPartyId: string | null;
  costCenterId: string | null;
  debit: number | null;
  credit: number | null;
  description: string;
}

export interface BalanceState {
  debit: number;
  credit: number;
  diff: number;
  balanced: boolean;
  message: string;
}

/** Suma débitos y créditos y explica en lenguaje humano qué falta para que cuadre. */
export function balanceCheck(lines: Pick<DraftLine, 'debit' | 'credit'>[]): BalanceState {
  const { debit, credit } = sumDebitCredit(lines);
  const diff = debit - credit;
  if (debit === 0 && credit === 0) return { debit, credit, diff, balanced: false, message: 'Escribe los valores de débito y crédito.' };
  if (diff > 0) return { debit, credit, diff, balanced: false, message: `Te faltan ${formatCOP(diff)} en créditos para que cuadre.` };
  if (diff < 0) return { debit, credit, diff, balanced: false, message: `Te faltan ${formatCOP(-diff)} en débitos para que cuadre.` };
  return { debit, credit, diff, balanced: true, message: `Cuadra: débitos y créditos suman ${formatCOP(debit)}.` };
}

/** Errores por línea (índice → mensaje) con las reglas del backend. */
export function lineErrors(lines: DraftLine[], accounts: Map<string, Pick<Account, 'requiresThirdParty' | 'requiresCostCenter' | 'active' | 'postable'>>): Record<number, string> {
  const e: Record<number, string> = {};
  lines.forEach((l, i) => {
    const d = l.debit ?? 0;
    const c = l.credit ?? 0;
    const acc = l.accountId ? accounts.get(l.accountId) : undefined;
    if (!l.accountId) e[i] = 'Elige la cuenta';
    else if (acc && (!acc.active || !acc.postable)) e[i] = 'Esta cuenta no recibe movimientos';
    else if (d < 0 || c < 0 || !Number.isInteger(d) || !Number.isInteger(c)) e[i] = 'Usa pesos enteros, sin decimales ni negativos';
    else if (d > 0 && c > 0) e[i] = 'Una línea lleva débito o crédito, no ambos';
    else if (d === 0 && c === 0) e[i] = 'Escribe el valor del débito o del crédito';
    else if (acc?.requiresThirdParty && !l.thirdPartyId) e[i] = 'Esta cuenta pide el tercero';
    else if (acc?.requiresCostCenter && !l.costCenterId) e[i] = 'Esta cuenta pide el centro de costo';
  });
  return e;
}

/** Se puede contabilizar: al menos 2 líneas válidas y cuadra. */
export function canPostVoucher(lines: DraftLine[], accounts: Map<string, Pick<Account, 'requiresThirdParty' | 'requiresCostCenter' | 'active' | 'postable'>>): boolean {
  return lines.length >= 2 && Object.keys(lineErrors(lines, accounts)).length === 0 && balanceCheck(lines).balanced;
}

export function voucherPayload(type: VoucherType, date: string, description: string, lines: DraftLine[]): VoucherInput {
  return {
    type,
    date,
    description: description.trim(),
    lines: lines.map((l) => ({
      accountId: l.accountId!,
      thirdPartyId: l.thirdPartyId || null,
      costCenterId: l.costCenterId || null,
      debit: l.debit ?? 0,
      credit: l.credit ?? 0,
      ...(l.description.trim() ? { description: l.description.trim() } : {}),
    })),
  };
}

let lineSeq = 0;
export function emptyLine(): DraftLine {
  return { key: `l${++lineSeq}`, accountId: null, thirdPartyId: null, costCenterId: null, debit: null, credit: null, description: '' };
}

/** "V-000012" o "Borrador". */
export function voucherNumber(v: Pick<Voucher, 'number' | 'status' | 'type' | 'displayNumber'>): string {
  if (v.displayNumber) return v.displayNumber;
  if (v.number === null || v.number === undefined) return 'Borrador';
  try {
    return voucherDisplayNumber(v.type as VoucherType, Number(v.number));
  } catch {
    return `#${v.number}`;
  }
}

/** Enlace al documento que originó el movimiento (pedido, factura, turno POS, inventario). */
export function sourceRoute(sourceType: string | null | undefined, sourceId: string | null | undefined): RouteLocationRaw | null {
  if (!sourceType) return null;
  const t = sourceType.toUpperCase();
  if (t === 'ORDER') return sourceId ? { name: 'order', params: { id: sourceId } } : null;
  if (t === 'EDOC' || t === 'EINVOICE') return sourceId ? { name: 'einvoice', params: { id: sourceId } } : null;
  if (t.startsWith('CASH_') || t.startsWith('POS')) return { name: 'pos-sessions' };
  if (t === 'STOCK_ENTRY') return { name: 'inventory-entries' };
  if (t === 'STOCK_ADJUSTMENT') return { name: 'inventory-adjustments' };
  return null;
}
export const sourceLabel = (t: string | null | undefined) => (t ? ((SOURCE_TYPES as Record<string, string>)[t.toUpperCase()] ?? t) : '');

/** Ruta segura de una acción del resumen (solo rutas internas). */
export function actionTarget(to: string | RouteLocationRaw | null | undefined): RouteLocationRaw | null {
  if (!to) return null;
  if (typeof to === 'string') {
    const safe = safeRedirect(to);
    return safe === '/' && to !== '/' ? null : safe;
  }
  return to;
}

// ───────────────────────── Resumen ─────────────────────────

export function summaryCards(s: MonthSummary) {
  const costs = (s.costOfSales ?? 0) + (s.expenses ?? 0);
  const iva = s.salesTaxes?.iva ?? 0;
  const inc = s.salesTaxes?.inc ?? 0;
  const salesProfit = s.salesProfit ?? (s.sales ?? 0) - (s.costOfSales ?? 0);
  const profit = s.profit ?? (s.sales ?? 0) - costs;
  return {
    sales: s.sales ?? 0,
    /** Lo que recibiste con impuestos (cuadra con la lista de pedidos). */
    salesWithTax: s.salesWithTax ?? (s.sales ?? 0) + iva + inc,
    iva,
    inc,
    /** Costo de la mercancía vendida sin los ajustes de inventario. */
    merchandiseCost: s.costBreakdown?.merchandise ?? s.costOfSales ?? 0,
    /** Ajustes de inventario dentro del costo (negativo = sobrantes que lo bajaron). */
    adjustments: s.costBreakdown?.inventoryAdjustments ?? 0,
    salesProfit,
    /** Otros ingresos − otros gastos. */
    othersNet: profit - salesProfit,
    costs,
    costOfSales: s.costOfSales ?? 0,
    expenses: s.expenses ?? 0,
    /** Sobrantes de caja, ajustes a favor y otros ingresos que no son ventas (suman a la ganancia). */
    otherIncome: s.otherIncome ?? 0,
    profit,
    money: (s.cash ?? 0) + (s.banks ?? 0),
    cash: s.cash ?? 0,
    banks: s.banks ?? 0,
    /** Margen sobre ventas en % entero (null si no vendiste). */
    margin: s.sales ? Math.round((profit / s.sales) * 100) : null,
  };
}

// ───────────────────────── Balance de prueba ─────────────────────────

/**
 * Totales del balance de prueba. Si el servidor los envía, mandan; si no, se suman solo las cuentas
 * de último nivel (para no contar dos veces los subtotales de clase/grupo/cuenta).
 */
export function trialBalanceTotals(tb: TrialBalance): { debit: number; credit: number; diff: number; balanced: boolean } {
  let t = tb.totals ?? null;
  if (!t) {
    const hasFlag = tb.rows.some((r) => r.postable !== undefined);
    const maxLevel = Math.max(0, ...tb.rows.map((r) => levelOf(r.code)));
    const leaves = tb.rows.filter((r) => (hasFlag ? r.postable : levelOf(r.code) === maxLevel));
    t = sumDebitCredit(leaves);
  }
  const diff = t.debit - t.credit;
  return { debit: t.debit, credit: t.credit, diff, balanced: tb.balanced ?? diff === 0 };
}

// ───────────────────────── Plan de cuentas ─────────────────────────

export interface AccountNode extends Account {
  depth: number;
  childCount: number;
}

/** Ordena el plan plano como árbol (padres antes que hijos) con profundidad. */
export function accountTree(accounts: Account[]): AccountNode[] {
  const byParent = new Map<string | null, Account[]>();
  const codes = new Set(accounts.map((a) => a.code));
  for (const a of accounts) {
    const p = a.parentCode && codes.has(a.parentCode) ? a.parentCode : null;
    byParent.set(p, [...(byParent.get(p) ?? []), a]);
  }
  const out: AccountNode[] = [];
  const walk = (parent: string | null, depth: number) => {
    for (const a of (byParent.get(parent) ?? []).sort((x, y) => x.code.localeCompare(y.code))) {
      out.push({ ...a, depth, childCount: byParent.get(a.code)?.length ?? 0 });
      walk(a.code, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

export function accountMatches(a: Pick<Account, 'code' | 'name' | 'friendlyName'>, q: string): boolean {
  const t = norm(q.trim());
  if (!t) return true;
  return a.code.startsWith(t) || norm(a.name).includes(t) || (!!a.friendlyName && norm(a.friendlyName).includes(t));
}

/** Filtra el árbol: deja las coincidencias y sus ancestros para no perder el contexto. */
export function filterTree(nodes: AccountNode[], q: string): AccountNode[] {
  if (!q.trim()) return nodes;
  const byCode = new Map(nodes.map((n) => [n.code, n]));
  const keep = new Set<string>();
  for (const n of nodes) {
    if (!accountMatches(n, q)) continue;
    let cur: AccountNode | undefined = n;
    while (cur && !keep.has(cur.code)) {
      keep.add(cur.code);
      cur = cur.parentCode ? byCode.get(cur.parentCode) : undefined;
    }
  }
  return nodes.filter((n) => keep.has(n.code));
}

export const isSubaccount = (a: Pick<Account, 'code'>) => a.code.length === 6;

export function auxiliaryErrors(f: { suffix: string; name: string }, parentCode: string, existing: Pick<Account, 'code'>[]): Record<string, string> {
  const e: Record<string, string> = {};
  if (f.suffix && !/^\d{2}$/.test(f.suffix)) e.suffix = 'Usa 2 dígitos (la auxiliar queda de 8)';
  else if (f.suffix && existing.some((a) => a.code === parentCode + f.suffix)) e.suffix = 'Ese código ya existe';
  const n = f.name.trim();
  if (n.length < 3) e.name = 'Escribe un nombre de al menos 3 caracteres';
  else if (n.length > 120) e.name = 'Máximo 120 caracteres';
  else if (/[<>]/.test(n)) e.name = 'El nombre no puede tener < ni >';
  return e;
}

/** Siguiente sufijo libre de 2 dígitos bajo una subcuenta ("01", "02"…). */
export function nextSuffix(parentCode: string, existing: Pick<Account, 'code'>[]): string {
  const used = new Set(existing.filter((a) => a.code.startsWith(parentCode) && a.code.length === parentCode.length + 2).map((a) => a.code.slice(parentCode.length)));
  for (let i = 1; i < 100; i++) {
    const s = String(i).padStart(2, '0');
    if (!used.has(s)) return s;
  }
  return '';
}

// ───────────────────────── Terceros ─────────────────────────

/** DV automático (módulo 11 DIAN) solo para NIT; null si no aplica o el número es inválido. */
export function computeDv(docType: string, docNumber: string): number | null {
  const digits = docNumber.replace(/\D/g, '');
  if (docType !== 'NIT' || digits.length < 5 || digits.length > 15) return null;
  return thirdPartyDv(docType, digits);
}

export function thirdPartyErrors(f: Pick<ThirdPartyForm, 'docType' | 'docNumber' | 'name' | 'roles' | 'email' | 'phone' | 'cityCode'>): Record<string, string> {
  const e: Record<string, string> = {};
  if (!f.docType) e.docType = 'Elige el tipo de documento';
  const num = f.docNumber.trim();
  if (!num) e.docNumber = 'Escribe el número de documento';
  else if (f.docType === 'NIT' && !/^\d{5,15}$/.test(num)) e.docNumber = 'El NIT va solo con números, sin puntos ni dígito de verificación';
  else if (['CC', 'TI'].includes(f.docType) && !/^\d{3,15}$/.test(num)) e.docNumber = 'Solo números, sin puntos';
  else if (!/^[A-Za-z0-9-]{3,20}$/.test(num)) e.docNumber = 'Entre 3 y 20 letras o números';
  const name = f.name.trim();
  if (name.length < 2) e.name = 'Escribe el nombre o la razón social';
  else if (name.length > 200) e.name = 'Máximo 200 caracteres';
  else if (/[<>]/.test(name)) e.name = 'El nombre no puede tener < ni >';
  if (!f.roles.length) e.roles = 'Elige al menos un rol';
  if (f.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) e.email = 'Correo no válido';
  if (f.phone && !/^\+?[0-9 ()-]{7,20}$/.test(f.phone.trim())) e.phone = 'Teléfono no válido';
  if (f.cityCode && !/^\d{5}$/.test(f.cityCode.trim())) e.cityCode = 'El código DANE tiene 5 dígitos';
  return e;
}

/**
 * Cuerpo para el API. Al crear se omiten los opcionales vacíos; al editar se envían como null
 * (para borrarlos) y no se envían tipo ni número de documento (no se pueden cambiar).
 */
export function thirdPartyBody(f: ThirdPartyForm, update: boolean): Record<string, unknown> {
  const opt = (v: string) => (v.trim() ? v.trim() : update ? null : undefined);
  const body: Record<string, unknown> = {
    personType: f.personType,
    name: f.name.trim(),
    roles: f.roles,
    regime: f.regime ? f.regime : update ? null : undefined,
    responsibilities: f.responsibilities,
    cityCode: opt(f.cityCode),
    email: opt(f.email),
    phone: opt(f.phone),
  };
  if (update) body.active = f.active;
  else Object.assign(body, { docType: f.docType, docNumber: f.docType === 'NIT' ? f.docNumber.replace(/\D/g, '') : f.docNumber.trim() });
  return Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined));
}

export const docLabel = (t: Pick<ThirdParty, 'docType' | 'docNumber' | 'dv' | 'displayDocument'>) => `${t.docType} ${t.displayDocument ?? (t.dv !== null && t.dv !== undefined ? `${t.docNumber}-${t.dv}` : t.docNumber)}`;

// ───────────────────────── Comisiones ─────────────────────────

/** Comisión de un pago: % (hasta 2 decimales) + fijo, en pesos enteros (núcleo compartido). */
export const feeFor = (amount: number, f: Pick<MethodFee, 'pct' | 'fixed'>) => paymentFee(amount, f);

export const MAX_FEE_PCT = 20;
export function feeErrors(fees: Pick<MethodFee, 'pct' | 'fixed'>[]): Record<number, string> {
  const e: Record<number, string> = {};
  fees.forEach((f, i) => {
    const pct = Number(f.pct) || 0;
    const fixed = Number(f.fixed) || 0;
    if (!(pct >= 0 && pct <= MAX_FEE_PCT)) e[i] = `El porcentaje va de 0 a ${MAX_FEE_PCT}`;
    else if (Math.abs(pct * 100 - Math.round(pct * 100)) > 1e-6) e[i] = 'Máximo dos decimales en el porcentaje';
    else if (!(Number.isInteger(fixed) && fixed >= 0)) e[i] = 'El valor fijo va en pesos enteros';
  });
  return e;
}
