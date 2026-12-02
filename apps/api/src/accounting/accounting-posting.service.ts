import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  ACCOUNTING_DEFAULTS_VERSION,
  ACCOUNTING_MESSAGES,
  ACCOUNTING_METHODS,
  backfillSchema,
  reclassifySchema,
  computeInvoice,
  formatCOP,
  normalizeAccountingMethod,
  paymentFee,
  SOURCE_KINDS,
  SOURCE_STATUSES,
  SOURCE_TYPES,
  TAX_CODES,
  taxCodeFromRate,
  thirdPartyDocFromIdType,
  type AccountingMethod,
  type SourceKind,
  type SourceStatus,
  type SourceType,
  type TaxCode,
} from '@vendeya/shared';
import { AlertService, AuditService } from '../audit/audit.service';
import { ctx, requireMerchantId, runAsMerchant } from '../common/context';
import { EventBus } from '../common/events';
import { QUEUES, QueueService } from '../common/queues';
import { PlansService } from '../plans/plans.service';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import { AccountingCoreService, type LineSpec, type VoucherSpec } from './accounting-core.service';
import { payablesSnapshot, PurchasePostingPlans } from './accounting-purchases.plans';
import { AccountingSetupService } from './accounting-setup.service';
import { TaxPostingPlans } from './accounting-taxes.plans';
import { AccountingPendingError, accountingConflict, accountingDate, bogotaDay, dayStart, distribute, isPeriodClosedError } from './accounting.util';

export type SourceRef = { sourceType: SourceType; sourceId: string; kind: SourceKind };
export type ProcessResult = { status: SourceStatus | 'NOT_READY'; voucherId?: string | null; reason?: string | null; replayed?: boolean };

/** Tipos de asiento posibles por documento de origen. */
export const KINDS_BY_TYPE: Record<SourceType, SourceKind[]> = {
  ORDER: ['SALE', 'COST', 'REVERSAL', 'COST_REVERSAL'],
  PAYMENT: ['RECEIPT'],
  EDOC: ['SALE', 'CREDIT_NOTE'],
  CASH_SESSION: ['OPEN', 'CLOSE'],
  CASH_MOVEMENT: ['MOVEMENT'],
  STOCK_ENTRY: ['PURCHASE'],
  STOCK_ADJUSTMENT: ['ADJUSTMENT'],
  PURCHASE_INVOICE: ['PURCHASE', 'RECEPTION', 'ENTRY_REVERSAL', 'VOID', 'RECEPTION_VOID'],
  PURCHASE_CREDIT_NOTE: ['CREDIT_NOTE'],
  SUPPLIER_PAYMENT: ['PAYMENT', 'VOID'],
  PETTY_CASH: ['OPEN', 'LEGALIZE', 'REPLENISH', 'COUNT'],
  TAX_DECLARATION: ['SETTLEMENT', 'TAX_PAYMENT'],
};

export type Plan =
  | { state: 'NOT_READY' }
  | { state: 'SKIP'; reason: string; date?: Date }
  | { state: 'POST'; voucher: VoucherSpec }
  | { state: 'REVERSE'; voucherId: string; reason: string; date: Date };

const NOT_READY: Plan = { state: 'NOT_READY' };
const RECOGNIZED = ['CONFIRMED', 'PREPARING', 'READY', 'SHIPPED', 'DELIVERED'];
const UNDONE = ['RETURNED', 'CANCELLED'];
const pesos = (cents: bigint | number) => Math.round(Number(cents) / 100);

/**
 * Contabilización automática idempotente por documento de origen. Una bitácora única
 * (comercio, tipo, id, clase) garantiza un solo comprobante por evento aunque se procese dos veces o
 * en paralelo (la segunda transacción espera el candado de la fila y ve el resultado de la primera).
 * Si falta una regla o una cuenta, queda PENDIENTE con un motivo legible y una alerta.
 */
@Injectable()
export class AccountingPostingService {
  private readonly logger = new Logger('Accounting');

  constructor(
    private readonly prisma: PrismaService,
    private readonly core: AccountingCoreService,
    private readonly setup: AccountingSetupService,
    private readonly queues: QueueService,
    private readonly alerts: AlertService,
    private readonly audit: AuditService,
    private readonly plans: PlansService,
    private readonly events: EventBus,
    private readonly purchases: PurchasePostingPlans,
    private readonly taxes: TaxPostingPlans,
  ) {}

  // ───────────── Productores (eventos de dominio → cola) ─────────────

  onModuleInit() {
    this.events.on('order.status', (e) => this.enqueue(e.merchantId, 'ORDER', e.orderId));
    this.events.on('order.created', (e) => (e.channel === 'POS' ? this.enqueue(e.merchantId, 'ORDER', e.orderId) : undefined));
    this.events.on('payment.created', (e) => this.enqueue(e.merchantId, 'PAYMENT', e.paymentId));
    this.events.on('einvoice.status', (e) => (e.status === 'ACCEPTED' ? this.enqueue(e.merchantId, 'EDOC', e.documentId) : undefined));
    this.events.on('accounting.source', (e) => (e.sourceType in KINDS_BY_TYPE ? this.enqueue(e.merchantId, e.sourceType as SourceType, e.sourceId) : undefined));
  }

  /** ¿El comercio tiene la función en su plan y ya configuró la contabilidad? */
  async isActive(merchantId: string) {
    if (!(await this.plans.hasFeature('accounting', merchantId).catch(() => false))) return false;
    const s = await this.prisma.system.accountingSettings.findUnique({ where: { merchantId }, select: { configured: true } });
    return !!s?.configured;
  }

  async enqueue(merchantId: string, sourceType: SourceType, sourceId: string, kinds: SourceKind[] = KINDS_BY_TYPE[sourceType]) {
    if (!(await this.isActive(merchantId))) return 0;
    for (const kind of kinds) {
      await this.queues.add(QUEUES.accounting, 'process', { merchantId, sourceType, sourceId, kind }, { jobId: `acc-${merchantId}-${sourceType}-${sourceId}-${kind}-${Date.now()}` });
    }
    return kinds.length;
  }

  /** Consumidor de la cola `accounting` (worker). */
  async handleJob(name: string, data: Record<string, unknown>) {
    if (name === 'process') {
      const { merchantId, sourceType, sourceId, kind } = data as { merchantId: string } & SourceRef;
      if (!merchantId || !(sourceType in KINDS_BY_TYPE)) return;
      return runAsMerchant(merchantId, () => this.processSource({ sourceType, sourceId, kind }));
    }
    if (name === 'sweep') return this.sweepAll();
    return undefined;
  }

  /** Barrido periódico: recoge lo que se haya perdido (caída del proceso, cola vacía) y reintenta pendientes. */
  async sweepAll() {
    const rows = await this.prisma.system.accountingSettings.findMany({ where: { configured: true }, select: { merchantId: true } });
    for (const r of rows) {
      if (!(await this.isActive(r.merchantId))) continue;
      try {
        await runAsMerchant(r.merchantId, () => this.sweep());
      } catch (e) {
        this.logger.warn(`Barrido contable de ${r.merchantId} falló: ${(e as Error).message}`);
      }
    }
  }

  // ───────────── Procesamiento ─────────────

  /** Contabiliza un documento de origen (idempotente). Requiere contexto de comercio. */
  async processSource(src: SourceRef): Promise<ProcessResult> {
    const merchantId = requireMerchantId();
    let settings = await this.setup.settingsRow();
    if (!settings?.configured) return { status: 'NOT_READY', reason: 'La contabilidad no está configurada' };
    if ((settings.defaultsVersion ?? 1) < ACCOUNTING_DEFAULTS_VERSION) {
      await this.setup.upgradeDefaults();
      settings = (await this.setup.settingsRow()) ?? settings;
    }
    const startDate = settings.startDate;
    let result: ProcessResult;
    try {
      result = await this.prisma.tx(
        async (tx) => {
          const inserted = await tx.$queryRaw<Array<{ id: string }>>`
            INSERT INTO "AccountingSourceLog" (id, "merchantId", "sourceType", "sourceId", kind, status, attempts, "createdAt", "updatedAt")
            VALUES (gen_random_uuid(), ${merchantId}::uuid, ${src.sourceType}, ${src.sourceId}, ${src.kind}, 'PENDING', 0, now(), now())
            ON CONFLICT ("merchantId", "sourceType", "sourceId", kind) DO NOTHING
            RETURNING id`;
          const [log] = await tx.$queryRaw<Array<{ id: string; status: string; voucherId: string | null; reason: string | null }>>`
            SELECT id, status, "voucherId", reason FROM "AccountingSourceLog"
            WHERE "merchantId" = ${merchantId}::uuid AND "sourceType" = ${src.sourceType} AND "sourceId" = ${src.sourceId} AND kind = ${src.kind}
            FOR UPDATE`;
          if (!log) return { status: 'NOT_READY' } as ProcessResult;
          if (log.status !== 'PENDING') return { status: log.status as SourceStatus, voucherId: log.voucherId, reason: log.reason, replayed: true };
          const fresh = inserted.length > 0;
          const setLog = (data: { status: SourceStatus; voucherId?: string | null; reason?: string | null; sourceDate?: Date | null }) =>
            tx.accountingSourceLog.update({ where: { id: log.id }, data: { ...data, attempts: { increment: 1 } } });
          let plan: Plan;
          try {
            plan = await this.plan(tx, src);
            if (plan.state === 'NOT_READY') {
              if (fresh) await tx.accountingSourceLog.delete({ where: { id: log.id } });
              return { status: 'NOT_READY' } as ProcessResult;
            }
            const date = plan.state === 'POST' ? plan.voucher.date : plan.date;
            if (date && startDate && date < startDate) {
              if (fresh) await tx.accountingSourceLog.delete({ where: { id: log.id } });
              return { status: 'NOT_READY', reason: 'Anterior a la fecha de inicio de la contabilidad' } as ProcessResult;
            }
            if (plan.state === 'SKIP') {
              await setLog({ status: 'SKIPPED', reason: plan.reason, sourceDate: date ?? null });
              return { status: 'SKIPPED', reason: plan.reason } as ProcessResult;
            }
            const source = { type: src.sourceType, id: src.sourceId, kind: src.kind };
            const voucher =
              plan.state === 'POST'
                ? await this.core.createAndPost(tx, { ...plan.voucher, source }, 'auto')
                : (await this.core.reverse(tx, plan.voucherId, plan.reason, { date: plan.date, mode: 'auto', source })).reversal;
            await setLog({ status: 'POSTED', voucherId: voucher.id, reason: null, sourceDate: date ?? null });
            return { status: 'POSTED', voucherId: voucher.id } as ProcessResult;
          } catch (e) {
            const reason = e instanceof AccountingPendingError ? e.message : isPeriodClosedError(e) ? `El mes de este movimiento está cerrado. Pídele a tu contador que lo reabra y reintenta.` : null;
            if (!reason) throw e;
            await setLog({ status: 'PENDING', reason });
            return { status: 'PENDING', reason } as ProcessResult;
          }
        },
        { timeout: 30_000, maxWait: 20_000 },
      );
    } catch (e) {
      // Error inesperado: queda PENDIENTE (nunca se pierde) para reintentar desde el panel o el barrido.
      const reason = 'No se pudo contabilizar por un error interno. Reintenta en unos minutos; si persiste, escríbenos.';
      this.logger.warn(`Contabilización ${src.sourceType}/${src.sourceId}/${src.kind} falló: ${(e as Error).message}`);
      await this.prisma.db.accountingSourceLog.upsert({
        where: { merchantId_sourceType_sourceId_kind: { merchantId, sourceType: src.sourceType, sourceId: src.sourceId, kind: src.kind } },
        create: { sourceType: src.sourceType, sourceId: src.sourceId, kind: src.kind, status: 'PENDING', reason, attempts: 1 } as never,
        update: { reason, attempts: { increment: 1 } },
      }).catch(() => undefined);
      result = { status: 'PENDING', reason };
    }
    if (result.status === 'PENDING') {
      await this.alerts.raise('accounting.posting_pending', 'MEDIUM', { sourceType: src.sourceType, sourceId: src.sourceId, kind: src.kind, reason: result.reason }, merchantId).catch(() => undefined);
    }
    return result;
  }

  /** Procesa todas las clases de un documento de origen. */
  async processAll(sourceType: SourceType, sourceId: string) {
    const out: Array<ProcessResult & { kind: SourceKind }> = [];
    for (const kind of KINDS_BY_TYPE[sourceType]) out.push({ kind, ...(await this.processSource({ sourceType, sourceId, kind })) });
    return out;
  }

  // ───────────── Reglas de cada evento ─────────────

  private async plan(tx: Tx, src: SourceRef): Promise<Plan> {
    switch (`${src.sourceType}:${src.kind}`) {
      case 'ORDER:SALE':
        return this.orderSale(tx, src.sourceId);
      case 'ORDER:COST':
        return this.orderCost(tx, src.sourceId);
      case 'ORDER:REVERSAL':
        return this.orderReversal(tx, src.sourceId);
      case 'ORDER:COST_REVERSAL':
        return this.orderCostReversal(tx, src.sourceId);
      case 'PAYMENT:RECEIPT':
        return this.paymentReceipt(tx, src.sourceId);
      case 'EDOC:SALE':
        return this.edocSale(tx, src.sourceId);
      case 'EDOC:CREDIT_NOTE':
        return this.edocCreditNote(tx, src.sourceId);
      case 'CASH_SESSION:OPEN':
        return this.cashOpen(tx, src.sourceId);
      case 'CASH_SESSION:CLOSE':
        return this.cashClose(tx, src.sourceId);
      case 'CASH_MOVEMENT:MOVEMENT':
        return this.cashMovement(tx, src.sourceId);
      case 'STOCK_ENTRY:PURCHASE':
        return this.purchase(tx, src.sourceId);
      case 'STOCK_ADJUSTMENT:ADJUSTMENT':
        return this.inventoryAdjustment(tx, src.sourceId);
      case 'PURCHASE_INVOICE:PURCHASE':
        return this.purchases.invoice(tx, src.sourceId);
      case 'PURCHASE_INVOICE:RECEPTION':
        return this.purchases.reception(tx, src.sourceId);
      case 'PURCHASE_INVOICE:ENTRY_REVERSAL':
        return this.purchases.entryReversal(tx, src.sourceId);
      case 'PURCHASE_INVOICE:VOID':
        return this.purchases.invoiceVoid(tx, src.sourceId, 'PURCHASE');
      case 'PURCHASE_INVOICE:RECEPTION_VOID':
        return this.purchases.invoiceVoid(tx, src.sourceId, 'RECEPTION');
      case 'PURCHASE_CREDIT_NOTE:CREDIT_NOTE':
        return this.purchases.creditNote(tx, src.sourceId);
      case 'SUPPLIER_PAYMENT:PAYMENT':
        return this.purchases.payment(tx, src.sourceId);
      case 'SUPPLIER_PAYMENT:VOID':
        return this.purchases.paymentVoid(tx, src.sourceId);
      case 'PETTY_CASH:OPEN':
      case 'PETTY_CASH:LEGALIZE':
      case 'PETTY_CASH:REPLENISH':
      case 'PETTY_CASH:COUNT':
        return this.purchases.pettyCash(tx, src.sourceId, src.kind);
      case 'TAX_DECLARATION:SETTLEMENT':
      case 'TAX_DECLARATION:TAX_PAYMENT':
        return this.taxes.plan(tx, src.sourceId, src.kind);
      default:
        return NOT_READY;
    }
  }

  private async fees(tx: Tx) {
    const s = await tx.accountingSettings.findFirst({ select: { fees: true } });
    const list = (s?.fees ?? []) as Array<{ method: AccountingMethod; pct: number; fixed: number }>;
    return new Map(list.map((f) => [f.method, f]));
  }

  /** Líneas de dinero recibido por un medio de pago (neto de comisión + gasto de comisión). */
  private async moneyIn(tx: Tx, method: AccountingMethod, amount: number, extra: Partial<LineSpec>, posCash = false): Promise<LineSpec[]> {
    if (amount <= 0) return [];
    const account = posCash ? await this.core.ruleAccount(tx, 'POS_SALE', 'cash') : await this.core.ruleAccount(tx, 'RECEIPT', 'payment', { method });
    const fee = method === 'CASH' || method === 'CASH_ON_DELIVERY' ? 0 : paymentFee(amount, (await this.fees(tx)).get(method));
    const lines: LineSpec[] = [{ accountId: account.id, debit: amount - fee, credit: 0, description: `${ACCOUNTING_METHODS[method]}`, ...extra }];
    if (fee > 0) {
      const feeAcc = await this.core.ruleAccount(tx, 'RECEIPT', 'fee', { method });
      lines.push({ accountId: feeAcc.id, debit: fee, credit: 0, description: `Comisión ${ACCOUNTING_METHODS[method]}`, ...extra });
    }
    return lines;
  }

  /** ¿La venta del pedido ya se reconoce como ingreso? (POS siempre; en línea: pagado o entregado). */
  private recognized(o: { status: string; paymentStatus: string }, isPos: boolean) {
    if (isPos) return true;
    return o.status === 'DELIVERED' || (o.paymentStatus === 'PAID' && RECOGNIZED.includes(o.status));
  }

  private async orderContext(tx: Tx, orderId: string) {
    const o = await tx.order.findFirst({ where: { id: orderId }, include: { items: true } });
    if (!o) return null;
    const pos = await tx.posSale.findFirst({ where: { orderId } });
    return { o, pos };
  }

  /** Venta: Db caja/bancos (POS) o clientes; Cr ingresos (por categoría), IVA e INC; retenciones que te practican. */
  private async orderSale(tx: Tx, orderId: string): Promise<Plan> {
    const c = await this.orderContext(tx, orderId);
    if (!c) return NOT_READY;
    const { o, pos } = c;
    if (!this.recognized(o, !!pos)) return NOT_READY;
    if (o.total <= 0) return { state: 'SKIP', reason: 'Venta en $0: no requiere asiento' };
    const date = pos ? pos.clientCreatedAt : (o.confirmedAt ?? o.createdAt);
    const tp = await this.core.thirdPartyForCustomer(tx, o.customerId);
    const cc = await this.core.costCenterForLocation(tx, o.locationId);
    const extra = { thirdPartyId: tp, costCenterId: cc };

    // Líneas con impuesto (precios CON impuesto, como en la factura).
    type L = { gross: number; taxCode: TaxCode; variantId: string };
    const raw: L[] = pos
      ? (pos.lines as Array<{ total: number; taxCode: TaxCode; variantId: string }>).map((l) => ({ gross: l.total, taxCode: l.taxCode in TAX_CODES ? l.taxCode : 'EXCLUIDO', variantId: l.variantId }))
      : o.items.map((i) => ({ gross: i.total, taxCode: taxCodeFromRate(i.taxRate), variantId: i.variantId }));
    const goods = o.total - (pos ? 0 : o.deliveryCost);
    const grossByLine = raw.length ? distribute(Math.max(0, goods), raw.map((l) => Math.max(0, l.gross))) : [];
    const lines = raw.map((l, i) => ({ ...l, gross: grossByLine[i]! })).filter((l) => l.gross > 0);
    const inv = lines.length ? computeInvoice(lines.map((l) => ({ description: 'x', quantity: 1, unitPriceGross: l.gross, taxCode: l.taxCode }))) : null;
    const variants = await tx.variant.findMany({ where: { id: { in: lines.map((l) => l.variantId) } }, select: { id: true, product: { select: { categoryId: true } } } });
    const catOf = new Map(variants.map((v) => [v.id, v.product.categoryId]));
    const credit: LineSpec[] = [];
    const incomeBy = new Map<string, number>();
    for (const [i, l] of lines.entries()) {
      const acc = await this.core.ruleAccount(tx, 'SALE', 'income', { categoryId: catOf.get(l.variantId) ?? null });
      incomeBy.set(acc.id, (incomeBy.get(acc.id) ?? 0) + inv!.lines[i]!.base);
    }
    if (!lines.length && goods > 0) {
      const acc = await this.core.ruleAccount(tx, 'SALE', 'income');
      incomeBy.set(acc.id, goods);
    }
    // Bolsas plásticas: el impuesto (bolsas × tarifa del año, guardado en el pedido) se separa del ingreso (art. 512-15 E.T.).
    let bagTax = Math.min(o.plasticBagTax ?? 0, [...incomeBy.values()].reduce((s, v) => s + v, 0));
    if (bagTax > 0) {
      let rest = bagTax;
      for (const [accountId, amount] of [...incomeBy.entries()].sort((a, b) => b[1] - a[1])) {
        const take = Math.min(rest, amount);
        incomeBy.set(accountId, amount - take);
        rest -= take;
        if (!rest) break;
      }
      bagTax -= rest;
    }
    for (const [accountId, amount] of incomeBy) if (amount || !(o.plasticBagTax > 0)) credit.push({ accountId, debit: 0, credit: amount, description: 'Ingreso por ventas', ...extra });
    if (inv?.ivaTotal) credit.push({ accountId: (await this.core.ruleAccount(tx, 'SALE', 'iva')).id, debit: 0, credit: inv.ivaTotal, description: 'IVA generado', ...extra });
    if (inv?.incTotal) credit.push({ accountId: (await this.core.ruleAccount(tx, 'SALE', 'inc')).id, debit: 0, credit: inv.incTotal, description: 'Impuesto al consumo (INC)', ...extra });
    if (bagTax > 0) credit.push({ accountId: (await this.core.ruleAccount(tx, 'SALE', 'plasticBags')).id, debit: 0, credit: bagTax, description: `Impuesto a las bolsas plásticas (${o.plasticBags} bolsa${o.plasticBags === 1 ? '' : 's'})`, ...extra });
    if (!pos && o.deliveryCost > 0) credit.push({ accountId: (await this.core.ruleAccount(tx, 'SALE', 'shipping')).id, debit: 0, credit: o.deliveryCost, description: 'Domicilio', ...extra });

    const debit: LineSpec[] = [];
    if (pos) {
      const byMethod = (pos.byMethod ?? {}) as Record<string, number>;
      let paid = 0;
      for (const [k, amount] of Object.entries(byMethod)) {
        if (!amount || amount <= 0) continue;
        paid += amount;
        debit.push(...(await this.moneyIn(tx, normalizeAccountingMethod(k), amount, extra, k === 'CASH')));
      }
      if (paid !== o.total) debit.push({ accountId: (await this.core.ruleAccount(tx, 'SALE', 'receivable')).id, debit: o.total - paid, credit: 0, description: 'Saldo por cobrar', ...extra });
    } else {
      // Retenciones que el cliente practicó (factura electrónica del pedido).
      const doc = await tx.electronicDocument.findFirst({ where: { type: 'INVOICE', status: { in: ['ACCEPTED', 'SENT', 'QUEUED'] }, orderIds: { equals: [orderId] } }, select: { withholdings: true } });
      let withheld = 0;
      for (const w of ((doc?.withholdings ?? []) as Array<{ scheme: string; amount: number }>)) {
        const amount = pesos(w.amount);
        const role = w.scheme === 'RETEFUENTE' ? 'retefuente' : w.scheme === 'RETEIVA' ? 'reteiva' : w.scheme === 'RETEICA' ? 'reteica' : null;
        if (!role || amount <= 0) continue;
        withheld += amount;
        debit.push({ accountId: (await this.core.ruleAccount(tx, 'SALE', role)).id, debit: amount, credit: 0, description: `Retención ${w.scheme}`, ...extra });
      }
      debit.push({ accountId: (await this.core.ruleAccount(tx, 'SALE', 'receivable')).id, debit: o.total - withheld, credit: 0, description: `Pedido #${o.number}`, ...extra });
    }
    return {
      state: 'POST',
      voucher: { type: 'SALE', date, description: pos ? `Venta POS ${pos.provisionalNumber} (pedido #${o.number})` : `Venta pedido #${o.number}`, lines: [...debit, ...credit] },
    };
  }

  /** Costo valorizado (costo promedio del kardex) de los movimientos de un documento. */
  private async kardexValue(tx: Tx, where: { referenceType: string; referenceId: string; type?: string | { in: string[] } }) {
    const moves = await tx.inventoryMovement.findMany({ where: { ...where, quantity: { not: 0 } }, select: { variantId: true, quantity: true, unitCost: true } });
    const variants = await tx.variant.findMany({ where: { id: { in: [...new Set(moves.map((m) => m.variantId))] } }, select: { id: true, product: { select: { categoryId: true } } } });
    const catOf = new Map(variants.map((v) => [v.id, v.product.categoryId]));
    const byCategory = new Map<string | null, number>();
    for (const m of moves) {
      const v = Math.abs(m.quantity) * Number(m.unitCost ?? 0);
      const k = catOf.get(m.variantId) ?? null;
      byCategory.set(k, (byCategory.get(k) ?? 0) + v);
    }
    const rounded = [...byCategory.entries()].map(([categoryId, v]) => ({ categoryId, value: Math.round(v) })).filter((x) => x.value > 0);
    return { moves: moves.length, total: rounded.reduce((s, x) => s + x.value, 0), byCategory: rounded, quantity: moves.reduce((s, m) => s + m.quantity, 0) };
  }

  /** Costo de ventas: Db costo de ventas (por categoría), Cr inventario. */
  private async orderCost(tx: Tx, orderId: string): Promise<Plan> {
    const c = await this.orderContext(tx, orderId);
    if (!c) return NOT_READY;
    const { o, pos } = c;
    if (!this.recognized(o, !!pos)) return NOT_READY;
    const k = await this.kardexValue(tx, { referenceType: 'Order', referenceId: orderId, type: 'SALE' });
    const date = pos ? pos.clientCreatedAt : (o.confirmedAt ?? o.createdAt);
    if (!k.moves) return pos || o.status === 'DELIVERED' || UNDONE.includes(o.status) ? { state: 'SKIP', reason: 'No hubo salida de inventario (productos bajo pedido o sin control de stock)', date } : NOT_READY;
    if (k.total <= 0) return { state: 'SKIP', reason: 'La mercancía vendida no tiene costo registrado. Registra el costo en las entradas de inventario.', date };
    const cc = await this.core.costCenterForLocation(tx, o.locationId);
    const lines: LineSpec[] = [];
    for (const x of k.byCategory) lines.push({ accountId: (await this.core.ruleAccount(tx, 'COST_OF_SALES', 'cost', { categoryId: x.categoryId })).id, debit: x.value, credit: 0, description: 'Costo de lo vendido', costCenterId: cc });
    lines.push({ accountId: (await this.core.ruleAccount(tx, 'COST_OF_SALES', 'inventory')).id, debit: 0, credit: k.total, description: 'Salida de inventario', costCenterId: cc });
    return { state: 'POST', voucher: { type: 'SALE', date, description: `Costo de la venta ${pos ? `POS ${pos.provisionalNumber}` : `pedido #${o.number}`}`, lines } };
  }

  private async logOf(tx: Tx, sourceType: SourceType, sourceId: string, kind: SourceKind) {
    return tx.accountingSourceLog.findFirst({ where: { sourceType, sourceId, kind } });
  }

  private async undoneAt(tx: Tx, o: { id: string; updatedAt: Date }, pos: { voidedAt: Date | null } | null) {
    if (pos?.voidedAt) return pos.voidedAt;
    const h = await tx.orderStatusHistory.findFirst({ where: { orderId: o.id, toStatus: { in: UNDONE } }, orderBy: { createdAt: 'desc' } });
    return h?.createdAt ?? o.updatedAt;
  }

  /** Anulación/devolución/cancelación: reverso enlazado del comprobante de la venta. */
  private async orderReversal(tx: Tx, orderId: string): Promise<Plan> {
    const c = await this.orderContext(tx, orderId);
    if (!c || !UNDONE.includes(c.o.status)) return NOT_READY;
    const sale = await this.logOf(tx, 'ORDER', orderId, 'SALE');
    if (!sale || sale.status !== 'POSTED' || !sale.voucherId) return NOT_READY;
    const v = await tx.accountingVoucher.findFirst({ where: { id: sale.voucherId }, select: { reversedById: true } });
    if (v?.reversedById) return { state: 'SKIP', reason: 'La venta ya fue reversada manualmente' };
    const reason = c.pos?.voidReason ? `Anulación venta POS: ${c.pos.voidReason}` : c.o.status === 'RETURNED' ? 'Devolución del pedido' : 'Pedido cancelado';
    return { state: 'REVERSE', voucherId: sale.voucherId, reason, date: await this.undoneAt(tx, c.o, c.pos) };
  }

  /** Reingreso al inventario de la mercancía devuelta: Db inventario, Cr costo de ventas. */
  private async orderCostReversal(tx: Tx, orderId: string): Promise<Plan> {
    const c = await this.orderContext(tx, orderId);
    if (!c || !UNDONE.includes(c.o.status)) return NOT_READY;
    const cost = await this.logOf(tx, 'ORDER', orderId, 'COST');
    if (!cost || cost.status !== 'POSTED') return NOT_READY;
    const date = await this.undoneAt(tx, c.o, c.pos);
    const k = await this.kardexValue(tx, { referenceType: 'Order', referenceId: orderId, type: 'RETURN' });
    if (!k.moves || k.total <= 0) return { state: 'SKIP', reason: 'No reingresó mercancía al inventario', date };
    const cc = await this.core.costCenterForLocation(tx, c.o.locationId);
    const lines: LineSpec[] = [{ accountId: (await this.core.ruleAccount(tx, 'COST_OF_SALES', 'inventory')).id, debit: k.total, credit: 0, description: 'Reingreso de mercancía', costCenterId: cc }];
    for (const x of k.byCategory) lines.push({ accountId: (await this.core.ruleAccount(tx, 'COST_OF_SALES', 'cost', { categoryId: x.categoryId })).id, debit: 0, credit: x.value, description: 'Reverso del costo', costCenterId: cc });
    return { state: 'POST', voucher: { type: 'NOTE', date, description: `Reverso del costo ${c.pos ? `venta POS ${c.pos.provisionalNumber}` : `pedido #${c.o.number}`}`, lines } };
  }

  /** Recaudo: Db caja/banco/billetera (neto) + comisión; Cr clientes. */
  private async paymentReceipt(tx: Tx, paymentId: string): Promise<Plan> {
    const p = await tx.payment.findFirst({ where: { id: paymentId } });
    if (!p || p.status !== 'CONFIRMED') return NOT_READY;
    const date = p.confirmedAt ?? p.createdAt;
    if (await tx.posSale.findFirst({ where: { orderId: p.orderId }, select: { id: true } })) return { state: 'SKIP', reason: 'Incluido en el asiento de la venta del punto de venta', date };
    const o = await tx.order.findFirst({ where: { id: p.orderId }, select: { number: true, customerId: true, locationId: true } });
    if (!o) return NOT_READY;
    const method = normalizeAccountingMethod(p.method);
    const extra = { thirdPartyId: await this.core.thirdPartyForCustomer(tx, o.customerId), costCenterId: await this.core.costCenterForLocation(tx, o.locationId) };
    const lines = await this.moneyIn(tx, method, p.amount, extra);
    lines.push({ accountId: (await this.core.ruleAccount(tx, 'RECEIPT', 'receivable')).id, debit: 0, credit: p.amount, description: `Pago pedido #${o.number}`, ...extra });
    return { state: 'POST', voucher: { type: 'RECEIPT', date, description: `Pago ${ACCOUNTING_METHODS[method]} pedido #${o.number}`, lines } };
  }

  private async edocParty(tx: Tx, d: { customer: unknown; customerId: string | null }) {
    const c = (d.customer ?? {}) as { idType?: string; idNumber?: string; name?: string; finalConsumer?: boolean; email?: string };
    if (d.customerId) {
      const linked = await tx.accountingThirdParty.findFirst({ where: { customerId: d.customerId }, select: { id: true } });
      if (linked) return linked.id;
    }
    if (c.finalConsumer || !c.idNumber || !c.idType || c.idNumber === '222222222222') return this.core.genericThirdParty(tx);
    return this.core.upsertThirdParty(tx, { docType: thirdPartyDocFromIdType(c.idType), docNumber: c.idNumber, name: c.name ?? 'Cliente', email: c.email ?? null }, 'CUSTOMER', { customerId: d.customerId });
  }

  /** Factura electrónica sin pedido (facturación directa): Db clientes y retenciones; Cr ingresos e impuestos. */
  private async edocSale(tx: Tx, documentId: string): Promise<Plan> {
    const d = await tx.electronicDocument.findFirst({ where: { id: documentId } });
    if (!d || d.type !== 'INVOICE' || d.status !== 'ACCEPTED') return NOT_READY;
    const date = d.issueDate ?? d.createdAt;
    if (d.orderIds.length) return { state: 'SKIP', reason: 'Contabilizada con la venta del pedido', date };
    const payable = pesos(d.payable);
    const iva = pesos(d.ivaTotal);
    const inc = pesos(d.incTotal);
    const extra = { thirdPartyId: await this.edocParty(tx, d), costCenterId: null };
    const lines: LineSpec[] = [];
    let withheld = 0;
    for (const w of (d.withholdings ?? []) as Array<{ scheme: string; amount: number }>) {
      const amount = pesos(w.amount);
      const role = w.scheme === 'RETEFUENTE' ? 'retefuente' : w.scheme === 'RETEIVA' ? 'reteiva' : w.scheme === 'RETEICA' ? 'reteica' : null;
      if (!role || amount <= 0) continue;
      withheld += amount;
      lines.push({ accountId: (await this.core.ruleAccount(tx, 'SALE', role)).id, debit: amount, credit: 0, description: `Retención ${w.scheme}`, ...extra });
    }
    lines.push({ accountId: (await this.core.ruleAccount(tx, 'SALE', 'receivable')).id, debit: payable - withheld, credit: 0, description: `Factura ${d.fullNumber ?? ''}`.trim(), ...extra });
    lines.push({ accountId: (await this.core.ruleAccount(tx, 'SALE', 'income')).id, debit: 0, credit: payable - iva - inc, description: 'Ingreso por ventas', ...extra });
    if (iva) lines.push({ accountId: (await this.core.ruleAccount(tx, 'SALE', 'iva')).id, debit: 0, credit: iva, description: 'IVA generado', ...extra });
    if (inc) lines.push({ accountId: (await this.core.ruleAccount(tx, 'SALE', 'inc')).id, debit: 0, credit: inc, description: 'Impuesto al consumo (INC)', ...extra });
    return { state: 'POST', voucher: { type: 'SALE', date, description: `Factura electrónica ${d.fullNumber ?? ''}`.trim(), lines } };
  }

  /** Nota crédito que no corresponde a una anulación ya reversada: Db devoluciones e impuestos; Cr clientes. */
  private async edocCreditNote(tx: Tx, documentId: string): Promise<Plan> {
    const d = await tx.electronicDocument.findFirst({ where: { id: documentId } });
    if (!d || d.type !== 'CREDIT_NOTE' || d.status !== 'ACCEPTED') return NOT_READY;
    const date = d.issueDate ?? d.createdAt;
    const related = d.relatedDocumentId ? await tx.electronicDocument.findFirst({ where: { id: d.relatedDocumentId }, select: { orderIds: true } }) : null;
    const orderIds = [...new Set([...d.orderIds, ...(related?.orderIds ?? [])])];
    if (orderIds.length) {
      const undone = await tx.order.findMany({ where: { id: { in: orderIds }, status: { in: UNDONE } }, select: { id: true } });
      for (const u of undone) {
        const sale = await this.logOf(tx, 'ORDER', u.id, 'SALE');
        if (sale?.status === 'POSTED') return { state: 'SKIP', reason: 'Incluida en el reverso de la venta anulada', date };
      }
    }
    const payable = pesos(d.payable);
    const iva = pesos(d.ivaTotal);
    const inc = pesos(d.incTotal);
    const extra = { thirdPartyId: await this.edocParty(tx, d), costCenterId: null };
    const lines: LineSpec[] = [{ accountId: (await this.core.ruleAccount(tx, 'SALE_RETURN', 'returns')).id, debit: payable - iva - inc, credit: 0, description: 'Devolución en ventas', ...extra }];
    if (iva) lines.push({ accountId: (await this.core.ruleAccount(tx, 'SALE_RETURN', 'iva')).id, debit: iva, credit: 0, description: 'Reverso IVA', ...extra });
    if (inc) lines.push({ accountId: (await this.core.ruleAccount(tx, 'SALE_RETURN', 'inc')).id, debit: inc, credit: 0, description: 'Reverso INC', ...extra });
    lines.push({ accountId: (await this.core.ruleAccount(tx, 'SALE_RETURN', 'receivable')).id, debit: 0, credit: payable, description: `Nota crédito ${d.fullNumber ?? ''}`.trim(), ...extra });
    return { state: 'POST', voucher: { type: 'NOTE', date, description: `Nota crédito ${d.fullNumber ?? ''}`.trim(), lines } };
  }

  private async registerName(tx: Tx, registerId: string) {
    return (await tx.cashRegister.findFirst({ where: { id: registerId }, select: { name: true } }))?.name ?? 'caja';
  }

  /** Apertura de caja: traslado de la base de la caja general a la caja del POS. */
  private async cashOpen(tx: Tx, sessionId: string): Promise<Plan> {
    const s = await tx.cashSession.findFirst({ where: { id: sessionId } });
    if (!s) return NOT_READY;
    if (s.openingFloat <= 0) return { state: 'SKIP', reason: 'Turno abierto sin base de efectivo', date: s.openedAt };
    const cc = await this.core.costCenterForLocation(tx, s.locationId);
    return {
      state: 'POST',
      voucher: {
        type: 'ADJUSTMENT',
        date: s.openedAt,
        description: `Base de apertura ${await this.registerName(tx, s.registerId)}`,
        lines: [
          { accountId: (await this.core.ruleAccount(tx, 'CASH_OPEN', 'cashPos')).id, debit: s.openingFloat, credit: 0, description: 'Base de la caja', costCenterId: cc },
          { accountId: (await this.core.ruleAccount(tx, 'CASH_OPEN', 'cashGeneral')).id, debit: 0, credit: s.openingFloat, description: 'Traslado a la caja del POS', costCenterId: cc },
        ],
      },
    };
  }

  /**
   * Cierre (arqueo): lo contado pasa a la caja general. El faltante es gasto del negocio o, si así se
   * configuró, una cuenta por cobrar al cajero; el sobrante es otro ingreso.
   */
  private async cashClose(tx: Tx, sessionId: string): Promise<Plan> {
    const s = await tx.cashSession.findFirst({ where: { id: sessionId } });
    if (!s || s.status !== 'CLOSED') return NOT_READY;
    const date = s.closedAt ?? s.serverClosedAt ?? s.updatedAt;
    const expected = Math.max(0, s.cashExpected ?? 0);
    const counted = Math.max(0, s.cashCounted ?? 0);
    if (!expected && !counted) return { state: 'SKIP', reason: 'Turno sin efectivo', date };
    const cc = await this.core.costCenterForLocation(tx, s.locationId);
    const name = await this.registerName(tx, s.registerId);
    const settings = await tx.accountingSettings.findFirst({ select: { cashShortageTreatment: true } });
    const toCashier = settings?.cashShortageTreatment === 'EMPLOYEE';
    const cashierId = s.userId ?? s.closedById ?? null;
    const cashier = cashierId ? ((await tx.user.findFirst({ where: { id: cashierId }, select: { name: true } }))?.name ?? null) : null;
    const lines: LineSpec[] = [
      { accountId: (await this.core.ruleAccount(tx, 'CASH_CLOSE', 'cashGeneral')).id, debit: counted, credit: 0, description: 'Efectivo contado al cierre', costCenterId: cc },
      { accountId: (await this.core.ruleAccount(tx, 'CASH_CLOSE', 'cashPos')).id, debit: 0, credit: expected, description: 'Efectivo esperado en la caja', costCenterId: cc },
    ];
    if (expected > counted) {
      const role = toCashier ? 'shortageEmployee' : 'shortage';
      const who = cashier ? ` (cajero: ${cashier.slice(0, 60)})` : '';
      lines.push({ accountId: (await this.core.ruleAccount(tx, 'CASH_CLOSE', role)).id, debit: expected - counted, credit: 0, description: `${toCashier ? 'Faltante de caja a cargo del cajero' : 'Faltante de caja'} ${formatCOP(expected - counted)}${who}`, costCenterId: cc });
    }
    if (counted > expected) lines.push({ accountId: (await this.core.ruleAccount(tx, 'CASH_CLOSE', 'overage')).id, debit: 0, credit: counted - expected, description: `Sobrante de caja ${formatCOP(counted - expected)}`, costCenterId: cc });
    return { state: 'POST', voucher: { type: 'ADJUSTMENT', date, description: `Cierre de ${name}${expected !== counted ? (expected > counted ? ' (con faltante)' : ' (con sobrante)') : ''}`, lines } };
  }

  /** Ingreso (traslado a la caja), egreso (gasto pagado con la caja) o retiro a caja fuerte. */
  private async cashMovement(tx: Tx, movementId: string): Promise<Plan> {
    const m = await tx.cashMovement.findFirst({ where: { id: movementId } });
    if (!m || !['IN', 'OUT', 'WITHDRAWAL'].includes(m.type)) return NOT_READY;
    const s = await tx.cashSession.findFirst({ where: { id: m.sessionId }, select: { locationId: true } });
    const cc = await this.core.costCenterForLocation(tx, s?.locationId);
    const pos = (await this.core.ruleAccount(tx, 'CASH_MOVEMENT', 'cashPos')).id;
    const reason = m.reason.slice(0, 150);
    if (m.type === 'OUT') {
      const exp = (await this.core.ruleAccount(tx, 'CASH_MOVEMENT', 'expense')).id;
      return { state: 'POST', voucher: { type: 'DISBURSEMENT', date: m.createdAt, description: `Egreso de caja: ${reason}`, lines: [{ accountId: exp, debit: m.amount, credit: 0, description: reason, costCenterId: cc }, { accountId: pos, debit: 0, credit: m.amount, description: 'Sale de la caja', costCenterId: cc }] } };
    }
    const general = (await this.core.ruleAccount(tx, 'CASH_MOVEMENT', 'cashGeneral')).id;
    const inbound = m.type === 'IN';
    return {
      state: 'POST',
      voucher: {
        type: 'ADJUSTMENT',
        date: m.createdAt,
        description: `${inbound ? 'Ingreso a la caja' : 'Retiro a caja fuerte'}: ${reason}`,
        lines: [
          { accountId: inbound ? pos : general, debit: m.amount, credit: 0, description: reason, costCenterId: cc },
          { accountId: inbound ? general : pos, debit: 0, credit: m.amount, description: reason, costCenterId: cc },
        ],
      },
    };
  }

  /**
   * Entrada de inventario sin factura (fase 1): Db inventario, Cr proveedores. Las entradas que crea una
   * factura de compra (o que se convirtieron en factura) se contabilizan con la compra: SKIPPED.
   */
  private async purchase(tx: Tx, entryId: string): Promise<Plan> {
    const e = await tx.stockEntry.findFirst({ where: { id: entryId }, include: { items: true } });
    if (!e) return NOT_READY;
    // Cualquier compra vinculada (aunque luego se anule: su anulación reversa su propio asiento).
    const linked = await tx.purchaseInvoice.findFirst({ where: { stockEntryId: entryId }, select: { convertedFromEntry: true } });
    if (linked) return { state: 'SKIP', reason: linked.convertedFromEntry ? 'Convertida en factura de compra: se contabiliza con la compra' : 'Entrada creada por una factura de compra: se contabiliza con la compra', date: e.createdAt };
    const total = Math.round(e.items.reduce((s, i) => s + i.quantity * Number(i.unitCost), 0));
    if (total <= 0) return { state: 'SKIP', reason: 'Entrada de mercancía sin costo', date: e.createdAt };
    const cc = await this.core.costCenterForLocation(tx, e.locationId);
    const tp = await this.core.thirdPartyForSupplier(tx, e.supplierId);
    return {
      state: 'POST',
      voucher: {
        type: 'NOTE',
        date: e.createdAt,
        description: `Compra de mercancía${e.reference ? ` ${e.reference.slice(0, 60)}` : ''}`,
        lines: [
          { accountId: (await this.core.ruleAccount(tx, 'PURCHASE', 'inventory')).id, debit: total, credit: 0, description: 'Entrada de mercancía', costCenterId: cc, thirdPartyId: tp },
          { accountId: (await this.core.ruleAccount(tx, 'PURCHASE', 'payable')).id, debit: 0, credit: total, description: 'Por pagar al proveedor', costCenterId: cc, thirdPartyId: tp },
        ],
      },
    };
  }

  /**
   * Ajustes de inventario. Por defecto (práctica común con NIIF para Pymes) corrigen el COSTO DE VENTAS:
   *  - sobrante (conteo o ajuste positivo): Db inventario, Cr costo de ventas (el costo baja);
   *  - faltante o merma: Db costo de ventas, Cr inventario (el costo sube).
   * Las cuentas salen de las reglas (gain / loss / waste), configurables por el contador.
   * Inventario inicial: comprobante de APERTURA, Db inventario, Cr saldos iniciales (patrimonio).
   */
  private async inventoryAdjustment(tx: Tx, adjustmentId: string): Promise<Plan> {
    const a = await tx.stockAdjustment.findFirst({ where: { id: adjustmentId } });
    if (!a || a.status !== 'APPROVED') return NOT_READY;
    const k = await this.kardexValue(tx, { referenceType: 'StockAdjustment', referenceId: adjustmentId });
    if (!k.moves) return NOT_READY;
    const date = a.decidedAt ?? a.createdAt;
    if (k.total <= 0) return { state: 'SKIP', reason: 'El producto no tiene costo registrado', date };
    return { state: 'POST', voucher: await this.adjustmentVoucher(tx, a, k.total, date) };
  }

  /** Comprobante de un ajuste de inventario con las reglas vigentes (también para reclasificar). */
  async adjustmentVoucher(tx: Tx, a: { id: string; locationId: string; quantity: number; type: string; reason: string }, total: number, date: Date): Promise<VoucherSpec> {
    const cc = await this.core.costCenterForLocation(tx, a.locationId);
    const reason = a.reason.slice(0, 150);
    if (a.type === 'INITIAL' && a.quantity > 0) {
      const inv = (await this.core.ruleAccount(tx, 'INITIAL_INVENTORY', 'inventory')).id;
      const equity = (await this.core.ruleAccount(tx, 'INITIAL_INVENTORY', 'equity')).id;
      return {
        type: 'OPENING',
        date,
        description: `Inventario inicial: ${reason}`,
        lines: [
          { accountId: inv, debit: total, credit: 0, description: 'Mercancía con la que empiezas', costCenterId: cc },
          { accountId: equity, debit: 0, credit: total, description: 'Saldo inicial', costCenterId: cc },
        ],
      };
    }
    const inv = (await this.core.ruleAccount(tx, 'INVENTORY_ADJUSTMENT', 'inventory')).id;
    const loss = a.quantity < 0;
    const role = a.type === 'WASTE' && loss ? 'waste' : loss ? 'loss' : 'gain';
    const other = (await this.core.ruleAccount(tx, 'INVENTORY_ADJUSTMENT', role)).id;
    const label = a.type === 'WASTE' ? 'Merma' : loss ? 'Faltante de inventario' : 'Sobrante de inventario';
    return {
      type: 'ADJUSTMENT',
      date,
      description: `${label}: ${reason}`,
      lines: loss
        ? [
            { accountId: other, debit: total, credit: 0, description: reason, costCenterId: cc },
            { accountId: inv, debit: 0, credit: total, description: 'Sale del inventario', costCenterId: cc },
          ]
        : [
            { accountId: inv, debit: total, credit: 0, description: 'Entra al inventario', costCenterId: cc },
            { accountId: other, debit: 0, credit: total, description: reason, costCenterId: cc },
          ],
    };
  }

  // ───────────── Reclasificación (Avanzado) ─────────────

  /**
   * Reclasifica los ajustes de inventario de un mes ABIERTO con las reglas vigentes. Nunca edita un
   * comprobante: reversa el original y contabiliza uno nuevo con las cuentas actuales (enlazados).
   * Idempotente: los ajustes que ya usan las cuentas actuales no se tocan. Queda en la auditoría.
   */
  async reclassifyAdjustments(body: unknown) {
    const { period } = reclassifySchema.parse(body);
    await this.setup.assertConfigured();
    await this.setup.upgradeDefaults();
    const closed = await this.prisma.db.accountingPeriod.findFirst({ where: { period, status: 'CLOSED' }, select: { id: true } });
    if (closed) accountingConflict(ACCOUNTING_MESSAGES.PERIOD_CLOSED, 'PERIOD_CLOSED');
    const originals = await this.prisma.db.accountingVoucher.findMany({
      where: { period, status: 'POSTED', sourceType: 'STOCK_ADJUSTMENT', sourceKind: 'ADJUSTMENT', reversedById: null, reversalOfId: null },
      select: { id: true, sourceId: true },
      orderBy: { date: 'asc' },
    });
    const done: Array<{ adjustmentId: string; from: string; to: string }> = [];
    let unchanged = 0;
    for (const o of originals) {
      if (!o.sourceId) continue;
      const out = await this.prisma.tx(
        async (tx) => {
          // Candado: el mismo comprobante no se reclasifica dos veces en paralelo.
          await tx.$queryRaw`SELECT id FROM "AccountingVoucher" WHERE id = ${o.id}::uuid FOR UPDATE`;
          const v = await tx.accountingVoucher.findFirst({ where: { id: o.id }, include: { entries: true } });
          if (!v || v.reversedById) return null;
          const a = await tx.stockAdjustment.findFirst({ where: { id: o.sourceId! } });
          if (!a) return null;
          const total = v.entries.reduce((sum, e) => sum + e.debit, 0);
          const spec = await this.adjustmentVoucher(tx, a, total, v.date);
          const key = (lines: Array<{ accountId: string; debit: number; credit: number }>) =>
            lines
              .map((l) => `${l.accountId}:${l.debit}:${l.credit}`)
              .sort()
              .join('|');
          if (spec.type === v.type && key(spec.lines) === key(v.entries)) return 'same' as const;
          const source = { type: 'STOCK_ADJUSTMENT', id: a.id, kind: 'ADJUSTMENT' };
          const { reversal } = await this.core.reverse(tx, v.id, 'Reclasificación con las reglas actuales', { date: v.date, mode: 'manual', source });
          const fresh = await this.core.createAndPost(tx, { ...spec, description: `${spec.description} (reclasificado)`.slice(0, 300), source }, 'manual');
          await tx.accountingSourceLog.updateMany({ where: { sourceType: 'STOCK_ADJUSTMENT', sourceId: a.id, kind: 'ADJUSTMENT' }, data: { voucherId: fresh.id, status: 'POSTED', reason: null } });
          return { adjustmentId: a.id, from: v.id, to: fresh.id, reversal: reversal.id };
        },
        { timeout: 30_000, maxWait: 20_000 },
      );
      if (out === 'same') unchanged++;
      else if (out) done.push({ adjustmentId: out.adjustmentId, from: out.from, to: out.to });
    }
    await this.audit.log('accounting.reclassify_adjustments', 'AccountingVoucher', null, { period }, { reclassified: done.length, unchanged, vouchers: done });
    return { period, reclassified: done.length, unchanged };
  }

  // ───────────── Barrido, retroactiva y pendientes ─────────────

  /** Documentos de origen desde una fecha que aún no tienen asiento (ni se omitieron). */
  async candidates(since: Date, limit = 2000): Promise<SourceRef[]> {
    const db = this.prisma.db;
    const take = limit;
    const [orders, payments, docs, sessions, movements, entries, adjustments] = await Promise.all([
      db.order.findMany({ where: { updatedAt: { gte: since }, status: { in: [...RECOGNIZED, ...UNDONE] } }, select: { id: true, status: true }, take, orderBy: { updatedAt: 'asc' } }),
      db.payment.findMany({ where: { status: 'CONFIRMED', OR: [{ confirmedAt: { gte: since } }, { confirmedAt: null, createdAt: { gte: since } }] }, select: { id: true }, take }),
      db.electronicDocument.findMany({ where: { type: { in: ['INVOICE', 'CREDIT_NOTE'] }, status: 'ACCEPTED', updatedAt: { gte: since } }, select: { id: true, type: true }, take }),
      db.cashSession.findMany({ where: { OR: [{ openedAt: { gte: since } }, { closedAt: { gte: since } }] }, select: { id: true, status: true }, take }),
      db.cashMovement.findMany({ where: { createdAt: { gte: since }, type: { in: ['IN', 'OUT', 'WITHDRAWAL'] } }, select: { id: true }, take }),
      db.stockEntry.findMany({ where: { createdAt: { gte: since } }, select: { id: true }, take }),
      db.stockAdjustment.findMany({ where: { status: 'APPROVED', OR: [{ decidedAt: { gte: since } }, { decidedAt: null, createdAt: { gte: since } }] }, select: { id: true }, take }),
    ]);
    const refs: SourceRef[] = [];
    for (const o of orders) {
      refs.push({ sourceType: 'ORDER', sourceId: o.id, kind: 'SALE' }, { sourceType: 'ORDER', sourceId: o.id, kind: 'COST' });
      if (UNDONE.includes(o.status)) refs.push({ sourceType: 'ORDER', sourceId: o.id, kind: 'REVERSAL' }, { sourceType: 'ORDER', sourceId: o.id, kind: 'COST_REVERSAL' });
    }
    for (const p of payments) refs.push({ sourceType: 'PAYMENT', sourceId: p.id, kind: 'RECEIPT' });
    for (const d of docs) refs.push({ sourceType: 'EDOC', sourceId: d.id, kind: d.type === 'INVOICE' ? 'SALE' : 'CREDIT_NOTE' });
    for (const s of sessions) {
      refs.push({ sourceType: 'CASH_SESSION', sourceId: s.id, kind: 'OPEN' });
      if (s.status === 'CLOSED') refs.push({ sourceType: 'CASH_SESSION', sourceId: s.id, kind: 'CLOSE' });
    }
    for (const m of movements) refs.push({ sourceType: 'CASH_MOVEMENT', sourceId: m.id, kind: 'MOVEMENT' });
    for (const e of entries) refs.push({ sourceType: 'STOCK_ENTRY', sourceId: e.id, kind: 'PURCHASE' });
    for (const a of adjustments) refs.push({ sourceType: 'STOCK_ADJUSTMENT', sourceId: a.id, kind: 'ADJUSTMENT' });
    refs.push(...(await this.purchases.candidates(db as unknown as Tx, since, take)));
    // Fuera los que ya están contabilizados u omitidos (los PENDIENTES se reintentan).
    const done = new Set<string>();
    const ids = [...new Set(refs.map((r) => r.sourceId))];
    for (let i = 0; i < ids.length; i += 500) {
      const logs = await db.accountingSourceLog.findMany({ where: { sourceId: { in: ids.slice(i, i + 500) }, status: { in: ['POSTED', 'SKIPPED'] } }, select: { sourceType: true, sourceId: true, kind: true } });
      for (const l of logs) done.add(`${l.sourceType}:${l.sourceId}:${l.kind}`);
    }
    // Orden lógico: ventas y costos antes de sus reversos.
    const rank: Record<string, number> = { SALE: 0, COST: 1, PURCHASE: 1, RECEIPT: 2, RECEPTION: 3, ENTRY_REVERSAL: 3, PAYMENT: 3, CREDIT_NOTE: 3, REVERSAL: 3, COST_REVERSAL: 4, VOID: 5, RECEPTION_VOID: 5 };
    return refs.filter((r) => !done.has(`${r.sourceType}:${r.sourceId}:${r.kind}`)).sort((a, b) => (rank[a.kind] ?? 2) - (rank[b.kind] ?? 2));
  }

  /** Barrido de un comercio (contexto actual). Ventana por defecto: últimos 7 días (sin pasar la fecha de inicio). */
  async sweep(opts: { since?: Date } = {}) {
    const s = await this.setup.settingsRow();
    if (!s?.configured) return { processed: 0, posted: 0, pending: 0 };
    // Cuentas y reglas nuevas para comercios existentes (una sola vez), aunque no haya nada que contabilizar.
    if ((s.defaultsVersion ?? 1) < ACCOUNTING_DEFAULTS_VERSION) await this.setup.upgradeDefaults();
    const floor = s.startDate ?? new Date(0);
    const since = opts.since ?? new Date(Date.now() - 7 * 86_400_000);
    const refs = await this.candidates(since < floor ? floor : since, opts.since ? 20_000 : 2000);
    // Pendientes antiguos (por ejemplo, mes cerrado que ya se reabrió).
    const pending = await this.prisma.db.accountingSourceLog.findMany({ where: { status: 'PENDING', attempts: { lt: 50 } }, select: { sourceType: true, sourceId: true, kind: true }, take: 200 });
    const seen = new Set(refs.map((r) => `${r.sourceType}:${r.sourceId}:${r.kind}`));
    for (const p of pending) if (!seen.has(`${p.sourceType}:${p.sourceId}:${p.kind}`)) refs.push(p as SourceRef);
    let posted = 0;
    let pend = 0;
    for (const r of refs) {
      const out = await this.processSource(r);
      if (out.status === 'POSTED' && !out.replayed) posted++;
      if (out.status === 'PENDING') pend++;
    }
    await this.payablesAlert().catch((e) => this.logger.warn(`Alerta de cuentas por pagar falló: ${(e as Error).message}`));
    return { processed: refs.length, posted, pending: pend };
  }

  /**
   * Alerta diaria (una por día y comercio) de lo que se debe a proveedores y vence en los próximos 7 días
   * o ya venció. La muestra el panel con las demás alertas.
   */
  async payablesAlert(now = new Date()) {
    const merchantId = requireMerchantId();
    const snap = await this.prisma.tx((tx) => payablesSnapshot(tx, now));
    if (!snap.dueThisWeek && !snap.overdue) return null;
    const since = dayStart(bogotaDay(now));
    const already = await this.prisma.system.securityAlert.findFirst({ where: { merchantId, type: 'purchases.payables_due', createdAt: { gte: since } }, select: { id: true } });
    if (already) return null;
    await this.alerts.raise('purchases.payables_due', snap.overdue ? 'MEDIUM' : 'LOW', { dueThisWeek: snap.dueThisWeek, overdue: snap.overdue, total: snap.total, link: '/compras/por-pagar' }, merchantId);
    return snap;
  }

  /**
   * Contabilización retroactiva desde una fecha (idempotente): si la fecha es anterior a la de inicio,
   * la fecha de inicio se mueve. Encola un trabajo por documento y devuelve cuántos quedaron en cola.
   */
  async backfill(body: unknown) {
    const { from } = backfillSchema.parse(body);
    const since = await this.prepareBackfill(from);
    if (!since) return { queued: 0 };
    const refs = await this.candidates(since, 20_000);
    const merchantId = requireMerchantId();
    for (const r of refs) await this.queues.add(QUEUES.accounting, 'process', { merchantId, ...r }, { jobId: `acc-${merchantId}-${r.sourceType}-${r.sourceId}-${r.kind}-bf${Date.now()}` });
    await this.audit.log('accounting.backfill', 'AccountingSettings', merchantId, null, { from, queued: refs.length });
    return { queued: refs.length };
  }

  /** Mueve la fecha de inicio si hace falta e importa terceros. Devuelve la fecha desde la que se contabiliza. */
  private async prepareBackfill(from: string) {
    const s = await this.setup.assertConfigured();
    const since = dayStart(from);
    if (since > new Date()) return null;
    if (!s.startDate || since < s.startDate) {
      await this.prisma.db.accountingSettings.update({ where: { merchantId: requireMerchantId() }, data: { startDate: since } });
      await this.audit.log('accounting.start_date', 'AccountingSettings', requireMerchantId(), { startDate: s.startDate ? bogotaDay(s.startDate) : null }, { startDate: from });
    }
    await this.setup.importThirdParties();
    return since;
  }

  /** Retroactiva síncrona (comando de script): procesa todo desde la fecha en este proceso. */
  async backfillNow(from: string) {
    backfillSchema.parse({ from });
    const since = await this.prepareBackfill(from);
    if (!since) return { processed: 0, posted: 0, pending: 0 };
    return this.sweep({ since });
  }

  /** Lo que no se pudo contabilizar solo, con el motivo en lenguaje sencillo. */
  async pending() {
    const rows = await this.prisma.db.accountingSourceLog.findMany({ where: { status: 'PENDING' }, orderBy: { updatedAt: 'desc' }, take: 500 });
    return rows.map((r) => ({
      id: r.id,
      sourceType: r.sourceType,
      sourceId: r.sourceId,
      kind: r.kind,
      label: `${SOURCE_KINDS[r.kind as SourceKind] ?? r.kind} · ${SOURCE_TYPES[r.sourceType as SourceType] ?? r.sourceType}`,
      status: r.status,
      statusLabel: SOURCE_STATUSES[r.status as SourceStatus] ?? r.status,
      reason: r.reason,
      attempts: r.attempts,
      sourceDate: r.sourceDate ? bogotaDay(r.sourceDate) : null,
      updatedAt: r.updatedAt,
      action: { label: 'Reintentar', to: '/contabilidad/pendientes' },
    }));
  }

  async retry(id: string) {
    const r = await this.prisma.db.accountingSourceLog.findFirst({ where: { id } });
    if (!r) throw new NotFoundException({ message: 'Pendiente no encontrado', code: 'PENDING_NOT_FOUND' });
    if (r.status !== 'PENDING') return { id, status: r.status, voucherId: r.voucherId, reason: r.reason };
    const out = await this.processSource({ sourceType: r.sourceType as SourceType, sourceId: r.sourceId, kind: r.kind as SourceKind });
    await this.audit.log('accounting.pending.retry', 'AccountingSourceLog', id, { reason: r.reason }, { status: out.status, voucherId: out.voucherId ?? null, userId: ctx().userId });
    if (out.status === 'NOT_READY') {
      // El documento ya no aplica (p. ej. se anuló antes de contabilizarse): se omite con motivo.
      await this.prisma.db.accountingSourceLog.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'SKIPPED', reason: 'El documento ya no requiere asiento' } });
      return { id, status: 'SKIPPED', voucherId: null, reason: 'El documento ya no requiere asiento' };
    }
    return { id, status: out.status, voucherId: out.voucherId ?? null, reason: out.reason ?? null };
  }

  /** Fecha contable de un documento (para mensajes). */
  dateLabel(d: Date) {
    return bogotaDay(accountingDate(d));
  }
}
