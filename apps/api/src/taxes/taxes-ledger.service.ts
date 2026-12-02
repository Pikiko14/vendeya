import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  computeInvoice,
  distributeExact,
  inferIvaRate,
  ivaSupportStatus,
  PURCHASE_TAX_CODES,
  TAX_CODES,
  taxCodeFromRate,
  voucherDisplayNumber,
  WITHHOLDING_CONCEPTS,
  type PurchaseTaxCode,
  type PurchaseWithholding,
  type TaxCode,
  type VoucherType,
} from '@vendeya/shared';
import { bogotaDay, distribute } from '../accounting/accounting.util';
import { requireMerchantId } from '../common/context';
import type { Tx } from '../prisma/prisma.service';
import { sourceLink, voucherLink } from './taxes.util';

export type EntryRow = {
  voucherId: string;
  accountId: string;
  code: string;
  thirdPartyId: string | null;
  debit: number;
  credit: number;
  date: Date;
  vType: string;
  vNumber: number | null;
  vDescription: string;
  sourceType: string | null;
  sourceId: string | null;
  sourceKind: string | null;
  reversalOfId: string | null;
};

export type VoucherGroup = {
  voucherId: string;
  type: string;
  number: number | null;
  date: string;
  description: string;
  sourceType: string | null;
  sourceId: string | null;
  sourceKind: string | null;
  reversal: boolean;
  entries: EntryRow[];
};

/** Grupo de un documento de venta: base e IVA por tarifa (bucket del formulario 300). */
type SaleGroup = { bucket: '19' | '5' | 'otras' | 'exentos' | 'excluidos' | 'noGravados'; rate: number | null; base: number; iva: number };

export type IvaItem = {
  voucherId: string;
  voucher: string;
  date: string;
  description: string;
  sourceType: string | null;
  sourceId: string | null;
  sourceKind: string | null;
  reversal: boolean;
  kind: 'SALE' | 'SALE_RETURN' | 'PURCHASE' | 'PURCHASE_RETURN' | 'RETEIVA' | 'MANUAL';
  thirdPartyId: string | null;
  thirdPartyName: string | null;
  /** Ingresos (41 sin devoluciones) y devoluciones (4175 + reversos) del comprobante. */
  income: number;
  returnsBase: number;
  /** IVA en el libro: generado (240801, crédito − débito), descontable (240802, débito − crédito), ReteIVA sufrida (135517). */
  ivaGenerated: number;
  ivaDeductible: number;
  reteIva: number;
  /** Desglose por columna del formulario. Ventas: 19, 5, otras, exentos, excluidos, noGravados; compras: p:bienes.19, p:servicios.5, p:otras… */
  byRate: Array<{ bucket: string; rate: number | null; base: number; iva: number }>;
  /** IVA descontable que se incluye en la liquidación (soporte válido) y el que se excluye. */
  included: boolean;
  includedDeductible: number;
  excludedDeductible: number;
  excludedReason: string | null;
  /** IVA según el documento de origen vs. el contabilizado (null si no hay documento). */
  documentIva: number | null;
  difference: number;
  warnings: string[];
  links: { voucher: string; source: string | null };
};

export type WithholdingRow = { kind: 'RETEFUENTE' | 'RETEIVA' | 'RETEICA'; concept: string; label: string; base: number; rate: number | null; amount: number; annulled: boolean };

export type WithholdingItem = {
  voucherId: string;
  voucher: string;
  date: string;
  description: string;
  sourceType: string | null;
  sourceId: string | null;
  sourceKind: string | null;
  reversal: boolean;
  thirdPartyId: string | null;
  thirdPartyName: string | null;
  personType: string | null;
  rows: WithholdingRow[];
  ledger: { retefuente: number; reteiva: number; reteica: number };
  document: { retefuente: number; reteiva: number; reteica: number } | null;
  difference: number;
  warnings: string[];
  links: { voucher: string; source: string | null };
};

const pesos = (cents: bigint | number) => Math.round(Number(cents) / 100);
const GOODS_CONCEPTS = new Set(['COMPRAS', 'AGRICOLAS']);
const ACCOUNT_CONCEPT: Array<[string, string]> = [
  ['236540', 'COMPRAS'],
  ['236525', 'SERVICIOS'],
  ['236515', 'HONORARIOS'],
  ['236530', 'ARRENDAMIENTOS'],
];

/**
 * Lectura de impuestos desde el libro contable: cada comprobante contabilizado del periodo que toca las cuentas de
 * IVA (2408), ReteIVA sufrida (135517), ingresos (41) o retenciones practicadas (2365/2367/2368) se clasifica con su
 * documento de origen (pedido, POS, factura electrónica, compra, nota, caja menor). Así la liquidación es la suma
 * de comprobantes del libro y cuadra con él; las diferencias (soporte inválido, movimientos manuales, documento vs.
 * libro) quedan a la vista. Se excluyen los comprobantes de las propias declaraciones (TAX_DECLARATION).
 */
@Injectable()
export class TaxLedgerService {
  async rows(tx: Tx, gte: Date, lt: Date, prefixes: string[]): Promise<VoucherGroup[]> {
    const m = requireMerchantId();
    const likes = prefixes.map((p) => `${p}%`);
    const rows = await tx.$queryRaw<EntryRow[]>`
      SELECT e."voucherId", e."accountId", a.code, e."thirdPartyId", e.debit, e.credit, e.date,
             v.type AS "vType", v.number AS "vNumber", v.description AS "vDescription",
             v."sourceType", v."sourceId", v."sourceKind", v."reversalOfId"
      FROM "AccountingEntry" e
      JOIN "AccountingVoucher" v ON v.id = e."voucherId"
      JOIN "AccountingAccount" a ON a.id = e."accountId"
      WHERE e."merchantId" = ${m}::uuid AND v.status = 'POSTED' AND e.date >= ${gte} AND e.date < ${lt}
        AND coalesce(v."sourceType", '') <> 'TAX_DECLARATION'
        AND a.code LIKE ANY(${likes}::text[])
      ORDER BY e.date ASC, v.type ASC, v.number ASC, e."lineNo" ASC`;
    const groups = new Map<string, VoucherGroup>();
    const reversalOf = new Set<string>();
    for (const r of rows) {
      let g = groups.get(r.voucherId);
      if (!g) {
        g = { voucherId: r.voucherId, type: r.vType, number: r.vNumber, date: bogotaDay(r.date), description: r.vDescription, sourceType: r.sourceType, sourceId: r.sourceId, sourceKind: r.sourceKind, reversal: !!r.reversalOfId, entries: [] };
        groups.set(r.voucherId, g);
        if (r.reversalOfId) reversalOf.add(r.reversalOfId);
      }
      g.entries.push({ ...r, debit: Number(r.debit), credit: Number(r.credit) });
    }
    // Un reverso se clasifica con el documento del comprobante original.
    if (reversalOf.size) {
      const originals = await tx.accountingVoucher.findMany({ where: { id: { in: [...reversalOf] } }, select: { id: true, sourceType: true, sourceId: true, sourceKind: true } });
      const byId = new Map(originals.map((o) => [o.id, o]));
      for (const g of groups.values()) {
        const rid = g.entries[0]?.reversalOfId;
        const o = rid ? byId.get(rid) : null;
        if (o) Object.assign(g, { sourceType: o.sourceType, sourceId: o.sourceId, sourceKind: o.sourceKind });
      }
    }
    return [...groups.values()];
  }

  private sum(g: VoucherGroup, prefix: string, side: 'credit' | 'debit', exclude?: string) {
    let t = 0;
    for (const e of g.entries) if (e.code.startsWith(prefix) && !(exclude && e.code.startsWith(exclude))) t += side === 'credit' ? e.credit - e.debit : e.debit - e.credit;
    return t;
  }

  private async names(tx: Tx, ids: Array<string | null>) {
    const list = [...new Set(ids.filter((x): x is string => !!x))];
    const rows = list.length ? await tx.accountingThirdParty.findMany({ where: { id: { in: list } }, select: { id: true, name: true, docType: true, docNumber: true, dv: true, personType: true, email: true, address: true } }) : [];
    return new Map(rows.map((r) => [r.id, r]));
  }

  // ───────────── Ventas: desglose por tarifa del documento ─────────────

  private fromCompute(lines: Array<{ gross: number; taxCode: TaxCode }>, extra: SaleGroup[] = []): SaleGroup[] {
    const valid = lines.filter((l) => l.gross > 0);
    if (!valid.length) return extra;
    const inv = computeInvoice(valid.map((l) => ({ description: 'x', quantity: 1, unitPriceGross: l.gross, taxCode: l.taxCode })));
    const out: SaleGroup[] = [...extra];
    for (const l of inv.lines) {
      const t = TAX_CODES[l.taxCode];
      const bucket: SaleGroup['bucket'] = t.scheme === 'IVA' ? (t.rate === 19 ? '19' : t.rate === 5 ? '5' : t.rate === 0 ? 'exentos' : 'otras') : t.scheme === 'INC' ? 'noGravados' : 'excluidos';
      out.push({ bucket, rate: t.scheme === 'IVA' ? t.rate : null, base: l.base, iva: t.scheme === 'IVA' ? l.tax : 0 });
    }
    return out;
  }

  private async orderGroups(tx: Tx, orderId: string): Promise<SaleGroup[] | null> {
    const o = await tx.order.findFirst({ where: { id: orderId }, include: { items: true } });
    if (!o) return null;
    const pos = await tx.posSale.findFirst({ where: { orderId } });
    const raw = pos
      ? (pos.lines as Array<{ total: number; taxCode: TaxCode }>).map((l) => ({ gross: l.total, taxCode: (l.taxCode in TAX_CODES ? l.taxCode : 'EXCLUIDO') as TaxCode }))
      : o.items.map((i) => ({ gross: i.total, taxCode: taxCodeFromRate(i.taxRate) }));
    const goods = o.total - (pos ? 0 : o.deliveryCost);
    const gross = raw.length ? distribute(Math.max(0, goods), raw.map((l) => Math.max(0, l.gross))) : [];
    const shipping: SaleGroup[] = !pos && o.deliveryCost > 0 ? [{ bucket: 'noGravados', rate: null, base: o.deliveryCost, iva: 0 }] : [];
    return this.fromCompute(raw.map((l, i) => ({ ...l, gross: gross[i]! })), shipping);
  }

  private async edocGroups(tx: Tx, documentId: string): Promise<SaleGroup[] | null> {
    const d = await tx.electronicDocument.findFirst({ where: { id: documentId } });
    if (!d) return null;
    const subs = (d.taxSubtotals ?? []) as Array<{ scheme: string; rate: number; base: number; tax: number }>;
    const out: SaleGroup[] = [];
    let taxedBase = 0;
    for (const s of subs) {
      const base = pesos(s.base);
      taxedBase += base;
      if (s.scheme === 'IVA') out.push({ bucket: s.rate === 19 ? '19' : s.rate === 5 ? '5' : s.rate === 0 ? 'exentos' : 'otras', rate: s.rate, base, iva: pesos(s.tax) });
      else out.push({ bucket: 'noGravados', rate: null, base, iva: 0 });
    }
    const lineExt = pesos(d.lineExtension);
    const iva = pesos(d.ivaTotal);
    if (!subs.length && iva > 0) {
      const base = pesos(d.taxExclusive) || lineExt;
      const rate = inferIvaRate(base, iva);
      out.push({ bucket: rate === 19 ? '19' : rate === 5 ? '5' : 'otras', rate, base, iva });
      taxedBase += base;
    }
    if (lineExt - taxedBase > 0) out.push({ bucket: 'excluidos', rate: null, base: lineExt - taxedBase, iva: 0 });
    return out;
  }

  /** Reparte el IVA y los ingresos contabilizados del comprobante según el desglose del documento. */
  private applyGroups(groups: SaleGroup[], iva: number, income: number, warnings: string[]) {
    const ivaGroups = groups.filter((g) => g.iva > 0);
    const out = new Map<string, { bucket: string; rate: number | null; base: number; iva: number }>();
    const add = (bucket: string, rate: number | null, base: number, tax: number) => {
      const k = `${bucket}|${rate ?? ''}`;
      const p = out.get(k) ?? { bucket, rate, base: 0, iva: 0 };
      p.base += base;
      p.iva += tax;
      out.set(k, p);
    };
    if (iva !== 0) {
      if (ivaGroups.length) distributeExact(iva, ivaGroups.map((g) => g.iva)).forEach((v, i) => add(ivaGroups[i]!.bucket, ivaGroups[i]!.rate, 0, v));
      else {
        const rate = inferIvaRate(Math.abs(income), Math.abs(iva));
        warnings.push('No se encontró el desglose del IVA por tarifa en el documento: se infirió la tarifa.');
        add(rate === 19 ? '19' : rate === 5 ? '5' : 'otras', rate, 0, iva);
      }
    }
    if (income !== 0) {
      const withBase = groups.filter((g) => g.base > 0);
      if (withBase.length) distributeExact(income, withBase.map((g) => g.base)).forEach((v, i) => add(withBase[i]!.bucket, withBase[i]!.rate, v, 0));
      else add(iva ? '19' : 'noGravados', null, income, 0);
    }
    return [...out.values()];
  }

  // ───────────── IVA ─────────────

  async ivaItems(tx: Tx, gte: Date, lt: Date): Promise<IvaItem[]> {
    const groups = await this.rows(tx, gte, lt, ['2408', '135517', '41']);
    const items: IvaItem[] = [];
    const tps = await this.names(tx, groups.flatMap((g) => g.entries.map((e) => e.thirdPartyId)));
    for (const g of groups) {
      const ivaGenerated = this.sum(g, '240801', 'credit');
      const ivaDeductible = this.sum(g, '240802', 'debit');
      const reteIva = this.sum(g, '135517', 'debit');
      const income = this.sum(g, '41', 'credit', '4175');
      const returns4175 = this.sum(g, '4175', 'debit');
      const tpId = g.entries.find((e) => e.thirdPartyId)?.thirdPartyId ?? null;
      const warnings: string[] = [];
      const base: IvaItem = {
        voucherId: g.voucherId,
        voucher: voucherDisplayNumber(g.type as VoucherType, g.number),
        date: g.date,
        description: g.description,
        sourceType: g.sourceType,
        sourceId: g.sourceId,
        sourceKind: g.sourceKind,
        reversal: g.reversal,
        kind: 'MANUAL',
        thirdPartyId: tpId,
        thirdPartyName: tpId ? (tps.get(tpId)?.name ?? null) : null,
        income: 0,
        returnsBase: 0,
        ivaGenerated,
        ivaDeductible,
        reteIva,
        byRate: [],
        included: true,
        includedDeductible: ivaDeductible,
        excludedDeductible: 0,
        excludedReason: null,
        documentIva: null,
        difference: 0,
        warnings,
        links: { voucher: voucherLink(g.voucherId), source: sourceLink(g.sourceType, g.sourceId) },
      };
      const isSale = ivaGenerated !== 0 || income !== 0 || returns4175 !== 0;
      if (isSale) {
        const isReturn = g.reversal || g.sourceKind === 'CREDIT_NOTE' || returns4175 > 0 || (ivaGenerated < 0 && income <= 0);
        let docGroups: SaleGroup[] | null = null;
        if (g.sourceType === 'ORDER' && g.sourceId) docGroups = await this.orderGroups(tx, g.sourceId);
        else if (g.sourceType === 'EDOC' && g.sourceId) docGroups = await this.edocGroups(tx, g.sourceId);
        if (!g.sourceType) warnings.push('Movimiento manual que afecta el IVA o los ingresos: revisa que deba ir en la declaración.');
        if (docGroups) {
          const docIva = docGroups.reduce((s, x) => s + x.iva, 0);
          base.documentIva = isReturn ? -docIva : docIva;
          base.difference = ivaGenerated - base.documentIva;
          if (base.difference) warnings.push(`El IVA contabilizado difiere del documento en $${Math.abs(base.difference).toLocaleString('es-CO')}.`);
        }
        if (isReturn) {
          base.kind = 'SALE_RETURN';
          base.returnsBase = returns4175 - income;
          base.byRate = this.applyGroups(docGroups ?? [], -ivaGenerated, base.returnsBase, warnings);
        } else {
          base.kind = g.sourceType ? 'SALE' : 'MANUAL';
          base.income = income;
          base.byRate = this.applyGroups(docGroups ?? [], ivaGenerated, income, warnings);
        }
      }
      if (ivaDeductible !== 0) await this.classifyPurchase(tx, g, base, warnings);
      if (!isSale && ivaDeductible === 0 && reteIva !== 0) base.kind = 'RETEIVA';
      items.push(base);
    }
    return items;
  }

  private async classifyPurchase(tx: Tx, g: VoucherGroup, item: IvaItem, warnings: string[]) {
    const D = item.ivaDeductible;
    const setExcluded = (amount: number, reason: string) => {
      item.excludedDeductible = amount;
      item.includedDeductible = D - amount;
      item.included = amount === 0;
      item.excludedReason = reason;
    };
    const supportFor = async (inv: { id: string; thirdPartyId: string; supplierInvoiceNumber: string | null; cufe: string | null }) => {
      const tp = await tx.accountingThirdParty.findFirst({ where: { id: inv.thirdPartyId }, select: { docType: true, docNumber: true } });
      const link = await tx.supportDocumentLink.findFirst({ where: { purchaseInvoiceId: inv.id } });
      const sd = link ? await tx.electronicDocument.findFirst({ where: { id: link.documentId, status: 'ACCEPTED' }, select: { id: true } }) : null;
      return ivaSupportStatus({ source: 'PURCHASE', supplierDocType: tp?.docType, supplierDocNumber: tp?.docNumber, invoiceNumber: inv.supplierInvoiceNumber, cufe: inv.cufe, supportDocumentAccepted: !!sd });
    };
    const lineBuckets = (lines: Array<{ variantId: string | null; withholdingConcept: string | null; taxCode: string; deductibleIva: number; base: number }>, total: number) => {
      const withIva = lines.filter((l) => l.deductibleIva !== 0);
      const parts = withIva.length ? distributeExact(total, withIva.map((l) => l.deductibleIva)) : [total];
      return (withIva.length ? withIva : [{ variantId: null, withholdingConcept: null, taxCode: 'IVA_19', deductibleIva: total, base: 0 }]).map((l, i) => {
        const goods = !!l.variantId || GOODS_CONCEPTS.has(l.withholdingConcept ?? '');
        const rate = PURCHASE_TAX_CODES[l.taxCode as PurchaseTaxCode]?.rate ?? null;
        const r = rate === 19 ? '19' : rate === 5 ? '5' : null;
        return { bucket: r ? `p:${goods ? 'bienes' : 'servicios'}.${r}` : 'p:otras', rate, base: l.base, iva: parts[i]! };
      });
    };
    if (g.sourceType === 'PURCHASE_INVOICE' && g.sourceId) {
      const inv = await tx.purchaseInvoice.findFirst({ where: { id: g.sourceId }, include: { lines: true } });
      if (!inv) return;
      item.kind = 'PURCHASE';
      item.thirdPartyId = inv.thirdPartyId;
      item.thirdPartyName = (await tx.accountingThirdParty.findFirst({ where: { id: inv.thirdPartyId }, select: { name: true } }))?.name ?? item.thirdPartyName;
      item.documentIva = g.reversal ? -inv.deductibleIva : inv.deductibleIva;
      item.difference = D - item.documentIva;
      if (item.difference) warnings.push(`El IVA descontable contabilizado difiere de la compra en $${Math.abs(item.difference).toLocaleString('es-CO')}.`);
      item.byRate.push(...lineBuckets(inv.lines, D));
      const s = await supportFor(inv);
      if (!s.valid) setExcluded(D, s.reason!);
      return;
    }
    if (g.sourceType === 'PURCHASE_CREDIT_NOTE' && g.sourceId) {
      const cn = await tx.purchaseCreditNote.findFirst({ where: { id: g.sourceId }, include: { lines: true } });
      if (!cn) return;
      item.kind = 'PURCHASE_RETURN';
      item.thirdPartyId = cn.thirdPartyId;
      item.documentIva = -cn.deductibleIva;
      item.difference = D - item.documentIva;
      const inv = await tx.purchaseInvoice.findFirst({ where: { id: cn.invoiceId }, include: { lines: true } });
      if (inv) {
        const byLine = new Map(inv.lines.map((l) => [l.id, l]));
        item.byRate.push(...lineBuckets(cn.lines.map((l) => ({ ...byLine.get(l.invoiceLineId)!, deductibleIva: l.deductibleIva, base: l.base })).filter((l) => l.taxCode), D));
        const s = await supportFor(inv);
        if (!s.valid) setExcluded(D, `La compra original no tiene soporte válido: ${s.reason}`);
      }
      return;
    }
    if (g.sourceType === 'PETTY_CASH' && g.sourceId) {
      item.kind = 'PURCHASE';
      const expenses = await tx.pettyCashMovement.findMany({ where: { reimbursementId: g.sourceId, type: 'EXPENSE', iva: { gt: 0 } } });
      const parts = expenses.length ? distributeExact(D, expenses.map((e) => e.iva)) : [];
      let excluded = 0;
      const reasons = new Set<string>();
      for (const [i, e] of expenses.entries()) {
        const tp = e.thirdPartyId ? await tx.accountingThirdParty.findFirst({ where: { id: e.thirdPartyId }, select: { docType: true, docNumber: true } }) : null;
        const s = ivaSupportStatus({ source: 'PETTY_CASH', supplierDocType: tp?.docType, supplierDocNumber: tp?.docNumber, attachments: ((e.attachments ?? []) as unknown[]).length });
        if (!s.valid) {
          excluded += parts[i]!;
          reasons.add(s.reason!);
        }
        const rate = inferIvaRate(e.amount - e.iva, e.iva);
        item.byRate.push({ bucket: rate === 5 ? 'p:servicios.5' : rate === 19 ? 'p:servicios.19' : 'p:otras', rate, base: e.amount - e.iva, iva: parts[i]! });
      }
      item.documentIva = expenses.reduce((s, e) => s + e.iva, 0);
      item.difference = D - item.documentIva;
      if (excluded) setExcluded(excluded, [...reasons].join(' '));
      return;
    }
    item.kind = item.kind === 'MANUAL' || !g.sourceType ? 'MANUAL' : item.kind;
    item.byRate.push({ bucket: 'p:otras', rate: null, base: 0, iva: D });
    warnings.push('IVA descontable registrado sin documento de compra (movimiento manual u otro origen): verifica el soporte.');
  }

  /** ReteIVA que te practicaron en el rango, por cliente (135517). */
  async reteIvaByCustomer(tx: Tx, gte: Date, lt: Date) {
    const m = requireMerchantId();
    const rows = await tx.$queryRaw<Array<{ thirdPartyId: string | null; t: bigint }>>`
      SELECT e."thirdPartyId", coalesce(sum(e.debit - e.credit), 0)::bigint AS t
      FROM "AccountingEntry" e JOIN "AccountingVoucher" v ON v.id = e."voucherId" JOIN "AccountingAccount" a ON a.id = e."accountId"
      WHERE e."merchantId" = ${m}::uuid AND v.status = 'POSTED' AND e.date >= ${gte} AND e.date < ${lt}
        AND coalesce(v."sourceType", '') <> 'TAX_DECLARATION' AND a.code LIKE '135517%'
      GROUP BY e."thirdPartyId"`;
    return rows.map((r) => ({ thirdPartyId: r.thirdPartyId, amount: Number(r.t) })).filter((r) => r.amount !== 0);
  }

  // ───────────── Retenciones practicadas ─────────────

  async withholdingItems(tx: Tx, gte: Date, lt: Date): Promise<WithholdingItem[]> {
    const groups = await this.rows(tx, gte, lt, ['2365', '2367', '2368']);
    const tps = await this.names(tx, groups.flatMap((g) => g.entries.map((e) => e.thirdPartyId)));
    const items: WithholdingItem[] = [];
    for (const g of groups) {
      const ledger = { retefuente: this.sum(g, '2365', 'credit'), reteiva: this.sum(g, '2367', 'credit'), reteica: this.sum(g, '2368', 'credit') };
      const tpId = g.entries.find((e) => e.thirdPartyId)?.thirdPartyId ?? null;
      const tp = tpId ? tps.get(tpId) : undefined;
      const warnings: string[] = [];
      let docRows: PurchaseWithholding[] | null = null;
      let sign = 1;
      if (g.sourceType === 'PURCHASE_INVOICE' && g.sourceId) {
        const inv = await tx.purchaseInvoice.findFirst({ where: { id: g.sourceId }, select: { withholdings: true } });
        docRows = (inv?.withholdings ?? []) as PurchaseWithholding[];
        if (g.reversal) sign = -1;
      } else if (g.sourceType === 'PURCHASE_CREDIT_NOTE' && g.sourceId) {
        const cn = await tx.purchaseCreditNote.findFirst({ where: { id: g.sourceId }, select: { withholdings: true } });
        docRows = (cn?.withholdings ?? []) as PurchaseWithholding[];
        sign = -1;
      } else warnings.push('Retención registrada sin documento de compra (movimiento manual u otro origen): el concepto se tomó de la cuenta.');
      const rows: WithholdingRow[] = [];
      const document = docRows
        ? (['RETEFUENTE', 'RETEIVA', 'RETEICA'] as const).reduce((acc, k) => ({ ...acc, [k === 'RETEFUENTE' ? 'retefuente' : k === 'RETEIVA' ? 'reteiva' : 'reteica']: sign * docRows!.filter((w) => w.kind === k).reduce((s, w) => s + w.amount, 0) }), { retefuente: 0, reteiva: 0, reteica: 0 })
        : null;
      for (const [kind, total] of [['RETEFUENTE', ledger.retefuente], ['RETEIVA', ledger.reteiva], ['RETEICA', ledger.reteica]] as const) {
        if (!total) continue;
        const doc = (docRows ?? []).filter((w) => w.kind === kind && w.amount > 0);
        if (doc.length) {
          distributeExact(total, doc.map((w) => w.amount)).forEach((amount, i) => {
            const w = doc[i]!;
            rows.push({ kind, concept: kind === 'RETEFUENTE' ? (w.concept ?? 'OTROS') : kind, label: w.label, base: sign * w.base, rate: w.rate, amount, annulled: amount < 0 });
          });
        } else {
          let concept: string = kind;
          if (kind === 'RETEFUENTE') {
            const byAccount = new Map<string, number>();
            for (const e of g.entries) if (e.code.startsWith('2365')) byAccount.set(e.code, (byAccount.get(e.code) ?? 0) + e.credit - e.debit);
            for (const [code, amount] of byAccount) {
              const c = ACCOUNT_CONCEPT.find(([p]) => code.startsWith(p))?.[1] ?? 'OTROS';
              rows.push({ kind, concept: c, label: WITHHOLDING_CONCEPTS[c as keyof typeof WITHHOLDING_CONCEPTS]?.label ?? 'Otros pagos sujetos a retención', base: 0, rate: null, amount, annulled: amount < 0 });
            }
            continue;
          }
          concept = kind;
          rows.push({ kind, concept, label: kind === 'RETEIVA' ? 'ReteIVA' : 'ReteICA', base: 0, rate: null, amount: total, annulled: total < 0 });
        }
      }
      const difference = document ? ledger.retefuente + ledger.reteiva + ledger.reteica - (document.retefuente + document.reteiva + document.reteica) : 0;
      if (difference) warnings.push(`Las retenciones contabilizadas difieren del documento en $${Math.abs(difference).toLocaleString('es-CO')}.`);
      items.push({
        voucherId: g.voucherId,
        voucher: voucherDisplayNumber(g.type as VoucherType, g.number),
        date: g.date,
        description: g.description,
        sourceType: g.sourceType,
        sourceId: g.sourceId,
        sourceKind: g.sourceKind,
        reversal: g.reversal,
        thirdPartyId: tpId,
        thirdPartyName: tp?.name ?? null,
        personType: tp?.personType ?? null,
        rows,
        ledger,
        document,
        difference,
        warnings,
        links: { voucher: voucherLink(g.voucherId), source: sourceLink(g.sourceType, g.sourceId) },
      });
    }
    return items;
  }

  /** Saldo crédito del mes por cuenta y proveedor en 2365/2367 (lo que se paga con el formulario 350). */
  async withholdingLiabilities(tx: Tx, gte: Date, lt: Date) {
    const m = requireMerchantId();
    const rows = await tx.$queryRaw<Array<{ accountId: string; code: string; thirdPartyId: string | null; t: bigint }>>`
      SELECT e."accountId", a.code, e."thirdPartyId", coalesce(sum(e.credit - e.debit), 0)::bigint AS t
      FROM "AccountingEntry" e JOIN "AccountingVoucher" v ON v.id = e."voucherId" JOIN "AccountingAccount" a ON a.id = e."accountId"
      WHERE e."merchantId" = ${m}::uuid AND v.status = 'POSTED' AND e.date >= ${gte} AND e.date < ${lt}
        AND coalesce(v."sourceType", '') <> 'TAX_DECLARATION' AND (a.code LIKE '2365%' OR a.code LIKE '2367%')
      GROUP BY e."accountId", a.code, e."thirdPartyId"`;
    return rows.map((r) => ({ accountId: r.accountId, code: r.code, thirdPartyId: r.thirdPartyId, amount: Number(r.t) })).filter((r) => r.amount !== 0);
  }

  // ───────────── Retenciones sufridas ─────────────

  async sufferedEntries(tx: Tx, gte: Date, lt: Date) {
    const groups = await this.rows(tx, gte, lt, ['135515', '135517', '135518']);
    const tps = await this.names(tx, groups.flatMap((g) => g.entries.map((e) => e.thirdPartyId)));
    return groups.flatMap((g) =>
      g.entries.map((e) => {
        const tp = e.thirdPartyId ? tps.get(e.thirdPartyId) : undefined;
        return {
          voucherId: g.voucherId,
          voucher: voucherDisplayNumber(g.type as VoucherType, g.number),
          date: g.date,
          description: g.description,
          kind: e.code.startsWith('135515') ? ('RETEFUENTE' as const) : e.code.startsWith('135517') ? ('RETEIVA' as const) : ('RETEICA' as const),
          accountCode: e.code,
          amount: e.debit - e.credit,
          thirdPartyId: e.thirdPartyId,
          thirdPartyName: tp?.name ?? null,
          thirdPartyDocument: tp ? `${tp.docNumber}${tp.dv !== null && tp.docType === 'NIT' ? `-${tp.dv}` : ''}` : null,
          sourceType: g.sourceType,
          sourceId: g.sourceId,
          links: { voucher: voucherLink(g.voucherId), source: sourceLink(g.sourceType, g.sourceId) },
        };
      }),
    );
  }

  /** Movimientos pendientes y documentos sin contabilizar del rango (la liquidación no los incluye). */
  async postingGaps(tx: Tx, gte: Date, lt: Date, scope: 'IVA' | 'RETENCION') {
    const m = requireMerchantId();
    const pending = await tx.accountingSourceLog.count({ where: { status: 'PENDING', OR: [{ sourceDate: { gte, lt } }, { sourceDate: null, createdAt: { gte, lt } }] } });
    const [row] = await tx.$queryRaw<Array<{ edocs: bigint; purchases: bigint }>>`
      SELECT
        ${scope === 'IVA'
          ? Prisma.sql`(SELECT count(*) FROM "ElectronicDocument" d WHERE d."merchantId" = ${m}::uuid AND d.status = 'ACCEPTED' AND d.type IN ('INVOICE', 'CREDIT_NOTE')
              AND d."issueDate" >= ${gte} AND d."issueDate" < ${lt}
              AND NOT EXISTS (SELECT 1 FROM "AccountingSourceLog" l WHERE l."merchantId" = d."merchantId" AND l."sourceType" = 'EDOC' AND l."sourceId" = d.id::text AND l.status IN ('POSTED', 'SKIPPED')))`
          : Prisma.sql`0`}::bigint AS edocs,
        (SELECT count(*) FROM "PurchaseInvoice" p WHERE p."merchantId" = ${m}::uuid AND p.status <> 'VOIDED' AND p."issueDate" >= ${gte} AND p."issueDate" < ${lt}
          AND NOT EXISTS (SELECT 1 FROM "AccountingSourceLog" l WHERE l."merchantId" = p."merchantId" AND l."sourceType" = 'PURCHASE_INVOICE' AND l."sourceId" = p.id::text AND l.kind = 'PURCHASE' AND l.status IN ('POSTED', 'SKIPPED')))::bigint AS purchases`;
    return { pendingPostings: pending, unpostedSalesDocuments: Number(row?.edocs ?? 0), unpostedPurchases: Number(row?.purchases ?? 0) };
  }
}
