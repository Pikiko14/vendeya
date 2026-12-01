import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { AccountingAccount, AccountingVoucher } from '@prisma/client';
import {
  ACCOUNTING_EVENTS,
  ACCOUNTING_MESSAGES,
  defaultRuleAccount,
  fiscalPartySchema,
  GENERIC_THIRD_PARTY,
  thirdPartyDocFromIdType,
  thirdPartyDv,
  validateDoubleEntry,
  type AccountingEvent,
  type AccountingMethod,
  type ThirdPartyDocType,
  type ThirdPartyRole,
  type VoucherType,
} from '@vendeya/shared';
import { ctx, requireMerchantId } from '../common/context';
import { CryptoService } from '../common/crypto.service';
import type { Tx } from '../prisma/prisma.service';
import { accountingConflict, AccountingPendingError, accountingDate, bogotaDay, periodClosed, periodOf } from './accounting.util';

export type LineSpec = {
  accountId: string;
  debit: number;
  credit: number;
  thirdPartyId?: string | null;
  costCenterId?: string | null;
  description?: string | null;
};

export type VoucherSpec = {
  type: VoucherType;
  date: Date;
  description: string;
  lines: LineSpec[];
  source?: { type: string; id: string; kind: string } | null;
  reversalOfId?: string | null;
};

/** auto: contabilización automática (errores → PENDIENTE). manual: comprobante del usuario (errores → 400). */
export type PostMode = 'auto' | 'manual';

export type PartyInput = {
  docType: ThirdPartyDocType;
  docNumber: string;
  name: string;
  personType?: 'NATURAL' | 'JURIDICA';
  email?: string | null;
  phone?: string | null;
  cityCode?: string | null;
  address?: string | null;
  regime?: string | null;
  responsibilities?: string[];
};

/**
 * Motor contable: partida doble, consecutivos sin huecos, periodos cerrados, reglas → cuentas,
 * terceros y centros de costo. Todo corre dentro de la transacción del llamador (`tx`).
 */
@Injectable()
export class AccountingCoreService {
  constructor(private readonly crypto: CryptoService) {}

  // ───────────── Cuentas y reglas ─────────────

  /** Cuenta para un papel de una regla, con prioridad: categoría+medio > categoría > medio > base > PUC por defecto. */
  async ruleAccount(tx: Tx, event: AccountingEvent, role: string, opts: { categoryId?: string | null; method?: AccountingMethod | null } = {}): Promise<AccountingAccount> {
    const cat = opts.categoryId ?? null;
    const m = opts.method ?? null;
    const scopes = [...(cat && m ? [`${cat}|${m}`] : []), ...(cat ? [`${cat}|*`] : []), ...(m ? [`*|${m}`] : []), '*|*'];
    const rules = await tx.accountingRule.findMany({ where: { event, role, scope: { in: scopes } } });
    const rule = scopes.map((s) => rules.find((r) => r.scope === s)).find(Boolean);
    const ev = ACCOUNTING_EVENTS[event];
    const roleLabel = (ev.roles as Record<string, { label: string }>)[role]?.label ?? role;
    const where = `la regla "${ev.label} → ${roleLabel}"`;
    let account: AccountingAccount | null = null;
    if (rule) account = await tx.accountingAccount.findFirst({ where: { id: rule.accountId } });
    if (!account && !rule) {
      const code = defaultRuleAccount(event, role, m);
      if (code) account = await tx.accountingAccount.findFirst({ where: { code } });
    }
    if (!account) throw new AccountingPendingError(`Falta la cuenta para ${where}. Revisa Contabilidad → Avanzado → Reglas.`);
    if (!account.active) throw new AccountingPendingError(`La cuenta ${account.code} (${account.friendlyName ?? account.name}) está desactivada y la usa ${where}. Actívala o cambia la regla.`);
    if (!account.postable) throw new AccountingPendingError(`La cuenta ${account.code} de ${where} no es auxiliar: elige una cuenta de 8 dígitos.`);
    return account;
  }

  /** Valida cuentas, terceros y centros de costo de las líneas. */
  async validateLines(tx: Tx, lines: LineSpec[], mode: PostMode) {
    const ids = [...new Set(lines.map((l) => l.accountId))];
    const accounts = await tx.accountingAccount.findMany({ where: { id: { in: ids } } });
    const map = new Map(accounts.map((a) => [a.id, a]));
    const tpIds = [...new Set(lines.map((l) => l.thirdPartyId).filter((x): x is string => !!x))];
    const ccIds = [...new Set(lines.map((l) => l.costCenterId).filter((x): x is string => !!x))];
    const [tps, ccs] = await Promise.all([
      tpIds.length ? tx.accountingThirdParty.findMany({ where: { id: { in: tpIds } }, select: { id: true, active: true } }) : [],
      ccIds.length ? tx.accountingCostCenter.findMany({ where: { id: { in: ccIds } }, select: { id: true, active: true } }) : [],
    ]);
    const tpOk = new Set(tps.map((t) => t.id));
    const ccOk = new Set(ccs.filter((c) => c.active).map((c) => c.id));
    const errors: string[] = [];
    lines.forEach((l, i) => {
      const a = map.get(l.accountId);
      const n = `Línea ${i + 1}`;
      if (!a) return void errors.push(`${n}: la cuenta no existe.`);
      const label = `${a.code} (${a.friendlyName ?? a.name})`;
      if (!a.postable) errors.push(`${n}: la cuenta ${label} no recibe movimientos; usa una auxiliar de 8 dígitos.`);
      if (!a.active) errors.push(`${n}: la cuenta ${label} está desactivada.`);
      if (l.thirdPartyId && !tpOk.has(l.thirdPartyId)) errors.push(`${n}: el tercero no existe.`);
      if (l.costCenterId && !ccOk.has(l.costCenterId)) errors.push(`${n}: el centro de costo no existe o está inactivo.`);
      if (a.requiresThirdParty && !l.thirdPartyId) errors.push(`${n}: la cuenta ${label} exige un tercero (cliente, proveedor…).`);
      if (a.requiresCostCenter && !l.costCenterId) errors.push(`${n}: la cuenta ${label} exige un centro de costo.`);
    });
    if (errors.length) {
      if (mode === 'auto') throw new AccountingPendingError(errors.join(' '));
      throw new BadRequestException({ message: errors, code: 'ACCOUNTING_INVALID_LINES' });
    }
    return map;
  }

  /** Quita líneas en cero y voltea valores negativos al lado contrario. */
  normalize(lines: LineSpec[]): LineSpec[] {
    return lines
      .map((l) => {
        const net = Math.round(l.debit) - Math.round(l.credit);
        return { ...l, debit: net > 0 ? net : 0, credit: net < 0 ? -net : 0 };
      })
      .filter((l) => l.debit > 0 || l.credit > 0);
  }

  assertBalanced(lines: LineSpec[], mode: PostMode) {
    const r = validateDoubleEntry(lines);
    if (!r.ok) {
      if (mode === 'auto') throw new AccountingPendingError(`El asiento automático no cuadra: ${r.errors.join(' ')}`);
      throw new BadRequestException({ message: r.errors, code: 'NOT_BALANCED' });
    }
    return r;
  }

  // ───────────── Periodos y consecutivos ─────────────

  /** Bloquea el periodo en modo compartido (un cierre concurrente espera) y exige que esté abierto. */
  async assertPeriodOpen(tx: Tx, period: string) {
    const merchantId = requireMerchantId();
    await tx.$executeRaw`
      INSERT INTO "AccountingPeriod" (id, "merchantId", period, status, "updatedAt")
      VALUES (gen_random_uuid(), ${merchantId}::uuid, ${period}, 'OPEN', now())
      ON CONFLICT ("merchantId", period) DO NOTHING`;
    const rows = await tx.$queryRaw<Array<{ status: string }>>`
      SELECT status FROM "AccountingPeriod" WHERE "merchantId" = ${merchantId}::uuid AND period = ${period} FOR SHARE`;
    if (rows[0]?.status === 'CLOSED') periodClosed();
  }

  /** Siguiente consecutivo del tipo (fila contadora bloqueada dentro de la misma transacción: sin huecos). */
  async nextNumber(tx: Tx, type: VoucherType): Promise<number> {
    const merchantId = requireMerchantId();
    const [row] = await tx.$queryRaw<Array<{ last: number }>>`
      INSERT INTO "AccountingCounter" ("merchantId", type, last) VALUES (${merchantId}::uuid, ${type}, 1)
      ON CONFLICT ("merchantId", type) DO UPDATE SET last = "AccountingCounter".last + 1
      RETURNING last`;
    return Number(row!.last);
  }

  // ───────────── Comprobantes ─────────────

  /** Crea y contabiliza un comprobante en una sola transacción (borrador → líneas → número → contabilizado). */
  async createAndPost(tx: Tx, spec: VoucherSpec, mode: PostMode): Promise<AccountingVoucher> {
    const lines = this.normalize(spec.lines);
    const totals = this.assertBalanced(lines, mode);
    await this.validateLines(tx, lines, mode);
    const date = accountingDate(spec.date);
    const period = periodOf(date);
    await this.assertPeriodOpen(tx, period);
    const me = ctx().userId ?? null;
    const v = await tx.accountingVoucher.create({
      data: {
        type: spec.type,
        status: 'DRAFT',
        date,
        period,
        description: spec.description.slice(0, 300),
        sourceType: spec.source?.type ?? null,
        sourceId: spec.source?.id ?? null,
        sourceKind: spec.source?.kind ?? null,
        totalDebit: totals.totalDebit,
        totalCredit: totals.totalCredit,
        reversalOfId: spec.reversalOfId ?? null,
        createdById: me,
      } as never,
    });
    await this.insertLines(tx, v.id, date, lines);
    const number = await this.nextNumber(tx, spec.type);
    return tx.accountingVoucher.update({ where: { id: v.id }, data: { status: 'POSTED', number, postedAt: new Date(), postedById: me } });
  }

  async insertLines(tx: Tx, voucherId: string, date: Date, lines: LineSpec[]) {
    const merchantId = requireMerchantId();
    await tx.accountingEntry.createMany({
      data: lines.map((l, i) => ({
        merchantId,
        voucherId,
        lineNo: i + 1,
        accountId: l.accountId,
        thirdPartyId: l.thirdPartyId ?? null,
        costCenterId: l.costCenterId ?? null,
        debit: l.debit,
        credit: l.credit,
        description: l.description?.slice(0, 200) ?? null,
        date,
      })),
    });
  }

  /** Contabiliza un borrador existente (manual). */
  async postDraft(tx: Tx, voucherId: string): Promise<AccountingVoucher> {
    const locked = await tx.$queryRaw<Array<{ id: string; status: string }>>`
      SELECT id, status FROM "AccountingVoucher" WHERE id = ${voucherId}::uuid AND "merchantId" = ${requireMerchantId()}::uuid FOR UPDATE`;
    if (!locked.length) throw new NotFoundException({ message: 'No encontramos ese movimiento contable', code: 'VOUCHER_NOT_FOUND' });
    if (locked[0]!.status !== 'DRAFT') accountingConflict('Este movimiento ya está contabilizado.', 'ALREADY_POSTED');
    const v = (await tx.accountingVoucher.findFirst({ where: { id: voucherId }, include: { entries: { orderBy: { lineNo: 'asc' } } } }))!;
    const lines: LineSpec[] = v.entries.map((e) => ({ accountId: e.accountId, debit: e.debit, credit: e.credit, thirdPartyId: e.thirdPartyId, costCenterId: e.costCenterId, description: e.description }));
    const totals = this.assertBalanced(lines, 'manual');
    await this.validateLines(tx, lines, 'manual');
    await this.assertPeriodOpen(tx, v.period);
    const number = await this.nextNumber(tx, v.type as VoucherType);
    const me = ctx().userId ?? null;
    return tx.accountingVoucher.update({ where: { id: v.id }, data: { status: 'POSTED', number, postedAt: new Date(), postedById: me, totalDebit: totals.totalDebit, totalCredit: totals.totalCredit } });
  }

  /**
   * Reverso: nuevo comprobante (nota) con las líneas invertidas, enlazado al original. El original no
   * cambia (solo queda marcado como reversado). Fecha por defecto: hoy (su mes debe estar abierto).
   */
  async reverse(tx: Tx, voucherId: string, reason: string, opts: { date?: Date; mode?: PostMode; source?: VoucherSpec['source'] } = {}) {
    const mode = opts.mode ?? 'manual';
    const locked = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM "AccountingVoucher" WHERE id = ${voucherId}::uuid AND "merchantId" = ${requireMerchantId()}::uuid FOR UPDATE`;
    if (!locked.length) throw new NotFoundException({ message: 'No encontramos ese movimiento contable', code: 'VOUCHER_NOT_FOUND' });
    const v = (await tx.accountingVoucher.findFirst({ where: { id: voucherId }, include: { entries: { orderBy: { lineNo: 'asc' } } } }))!;
    if (v.status !== 'POSTED') this.failOrConflict(mode, 'Solo se reversan movimientos contabilizados. Un borrador se puede editar o eliminar.', 'NOT_POSTED');
    if (v.reversedById) this.failOrConflict(mode, 'Este movimiento ya fue reversado.', 'ALREADY_REVERSED');
    if (v.reversalOfId) this.failOrConflict(mode, 'Este movimiento ya es un reverso: no se puede reversar de nuevo.', 'IS_REVERSAL');
    const rev = await this.createAndPost(
      tx,
      {
        type: 'NOTE',
        date: opts.date ?? new Date(),
        description: `Reverso de ${v.description}`.slice(0, 300),
        lines: v.entries.map((e) => ({ accountId: e.accountId, debit: e.credit, credit: e.debit, thirdPartyId: e.thirdPartyId, costCenterId: e.costCenterId, description: e.description })),
        source: opts.source ?? null,
        reversalOfId: v.id,
      },
      mode,
    );
    await tx.accountingVoucher.update({ where: { id: v.id }, data: { reversedById: rev.id, reverseReason: reason.slice(0, 300) } });
    return { original: v, reversal: rev };
  }

  private failOrConflict(mode: PostMode, message: string, code: string): never {
    if (mode === 'auto') throw new AccountingPendingError(message);
    accountingConflict(message, code);
  }

  // ───────────── Terceros y centros de costo ─────────────

  /** Crea (sin duplicar, también en concurrencia) o actualiza el tercero por tipo + número de documento. */
  async upsertThirdParty(tx: Tx, p: PartyInput, role: ThirdPartyRole, links: { customerId?: string | null; supplierId?: string | null } = {}): Promise<string> {
    const merchantId = requireMerchantId();
    const docNumber = p.docType === 'NIT' ? p.docNumber.replace(/\D/g, '') : p.docNumber.trim().toUpperCase();
    const dv = thirdPartyDv(p.docType, docNumber);
    await tx.$executeRaw`
      INSERT INTO "AccountingThirdParty" (id, "merchantId", "docType", "docNumber", dv, "personType", name, roles, responsibilities, email, phone, "cityCode", address, regime, "customerId", "supplierId", active, "createdAt", "updatedAt")
      VALUES (gen_random_uuid(), ${merchantId}::uuid, ${p.docType}, ${docNumber}, ${dv}, ${p.personType ?? (p.docType === 'NIT' ? 'JURIDICA' : 'NATURAL')}, ${p.name.slice(0, 200)},
              ${[role]}::text[], ${p.responsibilities ?? []}::text[], ${p.email ?? null}, ${p.phone ?? null}, ${p.cityCode ?? null}, ${p.address ?? null}, ${p.regime ?? null},
              ${links.customerId ?? null}::uuid, ${links.supplierId ?? null}::uuid, true, now(), now())
      ON CONFLICT ("merchantId", "docType", "docNumber") DO NOTHING`;
    const tp = (await tx.accountingThirdParty.findFirst({ where: { docType: p.docType, docNumber } }))!;
    const patch: Record<string, unknown> = {};
    if (!tp.roles.includes(role)) patch.roles = [...tp.roles, role];
    if (links.customerId && !tp.customerId) patch.customerId = links.customerId;
    if (links.supplierId && !tp.supplierId) patch.supplierId = links.supplierId;
    if (Object.keys(patch).length) await tx.accountingThirdParty.update({ where: { id: tp.id }, data: patch });
    return tp.id;
  }

  /** "Consumidor final / terceros varios" (ventas sin cliente identificado, compras sin NIT). */
  genericThirdParty(tx: Tx) {
    return this.upsertThirdParty(tx, { docType: GENERIC_THIRD_PARTY.docType, docNumber: GENERIC_THIRD_PARTY.docNumber, name: GENERIC_THIRD_PARTY.name }, 'OTHER');
  }

  /** Datos de identificación de un cliente: datos fiscales (facturación) o su documento. */
  async customerParty(tx: Tx, customerId: string): Promise<PartyInput | null> {
    const fiscal = await tx.customerFiscal.findFirst({ where: { customerId } });
    if (fiscal) {
      try {
        const raw = this.crypto.decrypt(fiscal.partyEnc);
        const parsed = raw ? fiscalPartySchema.safeParse(JSON.parse(raw)) : null;
        if (parsed?.success) {
          const f = parsed.data;
          return {
            docType: thirdPartyDocFromIdType(f.idType),
            docNumber: f.idNumber,
            name: f.name,
            personType: f.personType,
            email: f.email,
            phone: f.phone ?? null,
            cityCode: f.cityCode ?? null,
            address: f.address ?? null,
            regime: f.regime ?? null,
            responsibilities: f.responsibilities,
          };
        }
      } catch {
        /* datos ilegibles: se intenta con el documento del cliente */
      }
    }
    const c = await tx.customer.findFirst({ where: { id: customerId }, select: { name: true, email: true, phone: true, documentEnc: true, anonymizedAt: true } });
    if (!c || c.anonymizedAt || !c.documentEnc) return null;
    let doc: string | null = null;
    try {
      doc = this.crypto.decrypt(c.documentEnc);
    } catch {
      doc = null;
    }
    const clean = (doc ?? '').replace(/[^0-9A-Za-z]/g, '');
    if (clean.length < 3 || clean.length > 20) return null;
    return { docType: 'CC', docNumber: clean, name: c.name, email: c.email, phone: c.phone };
  }

  /** Tercero de un cliente (se crea al vuelo); sin documento → consumidor final. */
  async thirdPartyForCustomer(tx: Tx, customerId: string | null | undefined): Promise<string> {
    if (!customerId) return this.genericThirdParty(tx);
    const linked = await tx.accountingThirdParty.findFirst({ where: { customerId }, select: { id: true } });
    if (linked) return linked.id;
    const party = await this.customerParty(tx, customerId);
    if (!party) return this.genericThirdParty(tx);
    return this.upsertThirdParty(tx, party, 'CUSTOMER', { customerId });
  }

  async thirdPartyForSupplier(tx: Tx, supplierId: string | null | undefined): Promise<string> {
    if (!supplierId) return this.genericThirdParty(tx);
    const linked = await tx.accountingThirdParty.findFirst({ where: { supplierId }, select: { id: true } });
    if (linked) return linked.id;
    const s = await tx.supplier.findFirst({ where: { id: supplierId }, select: { name: true, nit: true, email: true, phone: true } });
    const nit = (s?.nit ?? '').split('-')[0]!.replace(/\D/g, '');
    if (!s || nit.length < 5) return this.genericThirdParty(tx);
    return this.upsertThirdParty(tx, { docType: 'NIT', docNumber: nit, name: s.name, email: s.email, phone: s.phone }, 'SUPPLIER', { supplierId });
  }

  async costCenterForLocation(tx: Tx, locationId: string | null | undefined): Promise<string | null> {
    if (!locationId) return null;
    const cc = await tx.accountingCostCenter.findFirst({ where: { locationId, active: true }, select: { id: true } });
    return cc?.id ?? null;
  }

  /** Mensaje humano para la fecha contable. */
  dayLabel(d: Date) {
    return bogotaDay(d);
  }
}

export { ACCOUNTING_MESSAGES };
