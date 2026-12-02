import { formatCOP } from '@vendeya/shared';
import { emptyLine, type Account, type DraftLine } from './api';

/**
 * Saldos iniciales en lenguaje sencillo: el usuario escribe solo valores positivos
 * («¿cuánto tenías?», «¿cuánto te deben?», «¿cuánto debes?») y aquí se arman las líneas
 * con la naturaleza de cada cuenta y la contrapartida automática en «Saldos iniciales» (37050502).
 */

export const OPENING_EQUITY_CODE = '37050502';
export const OPENING_RECEIVABLE_CODE = '13050501';

export type OpeningDebtKind = 'SUPPLIER' | 'LOAN' | 'OTHER';
export const OPENING_DEBT_KINDS: Record<OpeningDebtKind, { label: string; code: string; who: string }> = {
  SUPPLIER: { label: 'A un proveedor', code: '22050501', who: 'Proveedor' },
  LOAN: { label: 'Préstamo bancario', code: '21051001', who: 'Banco o entidad' },
  OTHER: { label: 'Otra deuda', code: '23359501', who: 'A quién le debes' },
};

/** Subcuentas sugeridas para crear una cuenta de dinero nueva (solo las que existan en el plan). */
export const OPENING_MONEY_PARENTS = [
  { code: '111005', label: 'Cuenta de banco' },
  { code: '112005', label: 'Ahorros o billetera digital (Nequi, Daviplata…)' },
  { code: '110505', label: 'Caja (efectivo)' },
] as const;

export interface OpeningMoneyRow {
  key: string;
  accountId: string | null;
  thirdPartyId: string | null;
  amount: number | null;
}
export interface OpeningReceivableRow {
  key: string;
  thirdPartyId: string | null;
  amount: number | null;
}
export interface OpeningDebtRow {
  key: string;
  kind: OpeningDebtKind;
  thirdPartyId: string | null;
  amount: number | null;
}
export interface OpeningState {
  money: OpeningMoneyRow[];
  receivables: OpeningReceivableRow[];
  debts: OpeningDebtRow[];
}

export interface OpeningTotals {
  money: number;
  receivables: number;
  debts: number;
  /** Patrimonio inicial: lo que tienes + lo que te deben − lo que debes. */
  equity: number;
}

export interface OpeningResult {
  lines: DraftLine[];
  /** Errores por fila (`key`) y generales (`general`, `equity`). */
  errors: Record<string, string>;
  totals: OpeningTotals;
  /** Filas repetidas (misma cuenta y tercero) que se sumaron en una sola línea. */
  merged: number;
}

let seq = 0;
const key = () => `o${++seq}`;
export const moneyRow = (accountId: string | null = null): OpeningMoneyRow => ({ key: key(), accountId, thirdPartyId: null, amount: null });
export const receivableRow = (): OpeningReceivableRow => ({ key: key(), thirdPartyId: null, amount: null });
export const debtRow = (kind: OpeningDebtKind = 'SUPPLIER'): OpeningDebtRow => ({ key: key(), kind, thirdPartyId: null, amount: null });

/** Cuentas de dinero que se ofrecen por defecto: auxiliares activas de caja, bancos y billeteras (11xx). */
export const moneyAccounts = (accounts: Account[]) => accounts.filter((a) => a.code.startsWith('11') && a.postable && a.active).sort((a, b) => a.code.localeCompare(b.code));

const blank = (n: number | null | undefined) => n === null || n === undefined || n === 0;
const amountError = (n: number | null | undefined) => (!Number.isInteger(n) || (n as number) < 1 ? 'Escribe el valor en pesos enteros, sin decimales ni negativos' : null);
const usable = (a: Account | undefined): a is Account => !!a && a.active && a.postable;

/** Arma las líneas del comprobante de apertura (tipo OPENING) y valida lo que escribió el usuario. */
export function buildOpening(s: OpeningState, accounts: Account[]): OpeningResult {
  const errors: Record<string, string> = {};
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const byCode = new Map(accounts.map((a) => [a.code, a]));
  const totals: OpeningTotals = { money: 0, receivables: 0, debts: 0, equity: 0 };
  const merged = new Map<string, { account: Account; thirdPartyId: string | null; amount: number }>();
  let repeats = 0;
  const add = (account: Account, thirdPartyId: string | null, amount: number) => {
    const k = `${account.id}|${thirdPartyId ?? ''}`;
    const prev = merged.get(k);
    if (prev) {
      prev.amount += amount;
      repeats++;
    } else merged.set(k, { account, thirdPartyId, amount });
  };
  const missing = (code: string) => `Falta la cuenta ${code} en tu plan de cuentas o está inactiva. Actívala en «Plan de cuentas» o usa el formulario avanzado.`;

  for (const r of s.money) {
    if (blank(r.amount)) continue;
    const a = r.accountId ? byId.get(r.accountId) : undefined;
    const bad = amountError(r.amount);
    if (!r.accountId) errors[r.key] = 'Elige dónde está el dinero';
    else if (!usable(a)) errors[r.key] = 'Esta cuenta no recibe movimientos';
    else if (bad) errors[r.key] = bad;
    else if (a.requiresThirdParty && !r.thirdPartyId) errors[r.key] = 'Esta cuenta pide el tercero';
    else {
      totals.money += r.amount!;
      add(a, r.thirdPartyId || null, r.amount!);
    }
  }

  const receivable = byCode.get(OPENING_RECEIVABLE_CODE);
  for (const r of s.receivables) {
    if (blank(r.amount) && !r.thirdPartyId) continue;
    const bad = amountError(r.amount);
    if (blank(r.amount)) errors[r.key] = 'Escribe cuánto te debe';
    else if (bad) errors[r.key] = bad;
    else if (!r.thirdPartyId) errors[r.key] = 'Elige el cliente que te debe';
    else if (!usable(receivable)) errors[r.key] = missing(OPENING_RECEIVABLE_CODE);
    else {
      totals.receivables += r.amount!;
      add(receivable, r.thirdPartyId, r.amount!);
    }
  }

  for (const r of s.debts) {
    if (blank(r.amount) && !r.thirdPartyId) continue;
    const kind = OPENING_DEBT_KINDS[r.kind] ?? OPENING_DEBT_KINDS.OTHER;
    const a = byCode.get(kind.code);
    const bad = amountError(r.amount);
    if (blank(r.amount)) errors[r.key] = 'Escribe cuánto debes';
    else if (bad) errors[r.key] = bad;
    else if (!r.thirdPartyId) errors[r.key] = 'Elige a quién le debes';
    else if (!usable(a)) errors[r.key] = missing(kind.code);
    else {
      totals.debts += r.amount!;
      add(a, r.thirdPartyId, r.amount!);
    }
  }

  const lines: DraftLine[] = [...merged.values()].map((m) => ({
    ...emptyLine(),
    accountId: m.account.id,
    thirdPartyId: m.thirdPartyId,
    debit: m.account.nature === 'CREDIT' ? null : m.amount,
    credit: m.account.nature === 'CREDIT' ? m.amount : null,
  }));
  totals.equity = totals.money + totals.receivables - totals.debts;

  const diff = lines.reduce((t, l) => t + (l.debit ?? 0) - (l.credit ?? 0), 0);
  if (lines.length && diff !== 0) {
    const equity = byCode.get(OPENING_EQUITY_CODE);
    if (!usable(equity)) errors.equity = `Falta la cuenta «Saldos iniciales» (${OPENING_EQUITY_CODE}) o está inactiva. Actívala en «Plan de cuentas» para registrar tus saldos iniciales.`;
    else lines.push({ ...emptyLine(), accountId: equity.id, debit: diff < 0 ? -diff : null, credit: diff > 0 ? diff : null });
  }
  if (!lines.length && !Object.keys(errors).length) errors.general = 'Escribe al menos un valor: cuánto tenías, cuánto te debían o cuánto debías.';
  return { lines, errors, totals, merged: repeats };
}

/** «Empiezas con $200.000 en caja, bancos y billeteras. Tu patrimonio inicial es $200.000.» */
export function openingSummary(t: OpeningTotals): string {
  const parts: string[] = [];
  if (t.money) parts.push(`Empiezas con ${formatCOP(t.money)} en caja, bancos y billeteras`);
  if (t.receivables) parts.push(`${parts.length ? 'te deben' : 'Te deben'} ${formatCOP(t.receivables)}`);
  if (t.debts) parts.push(`${parts.length ? 'debes' : 'Debes'} ${formatCOP(t.debts)}`);
  if (!parts.length) return '';
  const head = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} y ${parts[parts.length - 1]}` : parts[0];
  const tail = t.equity < 0 ? `Debes más de lo que tienes: tu patrimonio inicial es ${formatCOP(t.equity)}.` : `Tu patrimonio inicial es ${formatCOP(t.equity)}.`;
  return `${head}. ${tail}`;
}

/** Nombre sencillo del tipo de cuenta para la ayuda de saldos iniciales. */
function accountKind(code: string): string {
  if (code.startsWith('1105')) return 'En una cuenta de caja';
  if (code.startsWith('1110')) return 'En una cuenta de banco';
  if (code.startsWith('1120')) return 'En una cuenta de ahorros o billetera';
  if (code.startsWith('11')) return 'En una cuenta de dinero';
  if (code.startsWith('13')) return 'En lo que te deben tus clientes';
  if (code.startsWith('2205')) return 'En lo que debes a proveedores';
  if (code.startsWith('21')) return 'En un préstamo';
  return code.startsWith('2') ? 'En una deuda' : 'En esta cuenta';
}

/**
 * Ayuda para saldos iniciales en el formulario avanzado: si el valor está en el lado «raro» para la
 * naturaleza de una cuenta de activo (1) o pasivo (2), propone pasarlo al lado correcto.
 */
export function openingSideHint(a: Pick<Account, 'code' | 'nature'> | null | undefined, l: Pick<DraftLine, 'debit' | 'credit'>): { side: 'debit' | 'credit'; message: string; amount: number } | null {
  if (!a || !/^[12]/.test(a.code)) return null;
  const d = l.debit ?? 0;
  const c = l.credit ?? 0;
  const kind = accountKind(a.code);
  if (a.nature === 'DEBIT' && c > 0 && !d) {
    const what = a.code.startsWith('1') ? (a.code.startsWith('13') ? 'lo que te deben' : 'lo que tienes') : 'el saldo';
    return { side: 'debit', amount: c, message: `${kind}, ${what} va en Débito. ¿Lo cambio?` };
  }
  if (a.nature === 'CREDIT' && d > 0 && !c) {
    const what = a.code.startsWith('2') ? 'lo que debes' : 'el saldo';
    return { side: 'credit', amount: d, message: `${kind}, ${what} va en Crédito. ¿Lo cambio?` };
  }
  return null;
}
