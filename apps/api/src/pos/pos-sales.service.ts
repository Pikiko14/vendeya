import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type PosSale } from '@prisma/client';
import {
  computeInvoice,
  computePosTotals,
  formatCOP,
  POS_PAYMENT_KEYS,
  POS_PAYMENT_METHODS,
  posSaleSchema,
  settlePayments,
  TAX_CODES,
  taxCodeFromRate,
  type InvoiceLineInput,
  type PosPaymentInput,
  type PosPaymentMethod,
  type TaxCode,
} from '@vendeya/shared';
import { createHash, randomBytes } from 'node:crypto';
import { AlertService, AuditService } from '../audit/audit.service';
import { ctx, requireMerchantId } from '../common/context';
import { EventBus } from '../common/events';
import { assertLocationAccess } from '../common/location-scope';
import { RedisService } from '../common/redis.service';
import { EInvoicingDeliveryService } from '../einvoicing/einvoicing-delivery.service';
import { sendSchema } from '../einvoicing/einvoicing.schemas';
import { EInvoicingService } from '../einvoicing/einvoicing.service';
import { FiscalProfileService } from '../fiscal/fiscal-profile.service';
import { InsufficientStockError, StockEngine } from '../inventory/stock.engine';
import { storeCachePrefix } from '../merchants/merchants.service';
import { PrismaService } from '../prisma/prisma.service';
import { saleUnitPrice, unitPrice } from '../products/pricing';
import { PosSessionsService } from './pos-sessions.service';
import { PosSupervisorService, type VerifiedApproval } from './pos-supervisor.service';
import { bogota, isSupervisorRole, posConflict, voidSchema } from './pos.schemas';
import { PosService } from './pos.service';
import { plasticBagTaxFor } from '../taxes/plastic-bags';

/** Línea guardada en la venta (instantánea para la tirilla y reimpresiones). Pesos. */
export type SaleLineSnapshot = {
  variantId: string;
  productId: string;
  name: string;
  variantTitle: string;
  sku: string;
  saleUnitId: string | null;
  saleUnitName: string;
  factor: number;
  quantity: number;
  baseQuantity: number;
  unitPrice: number;
  /** Descuento propio de la línea (incluye diferencias de precio offline). */
  discount: number;
  /** Parte del descuento global asignada a la línea. */
  globalDiscount: number;
  total: number;
  taxCode: TaxCode;
  taxRate: number;
};

type ByMethod = Record<PosPaymentMethod, number>;

/** Medio de pago del documento electrónico (lista del anexo) según el medio POS. */
const PAYMENT_MEANS: Record<PosPaymentMethod, string> = { CASH: 'CASH', CARD: 'CARD', NEQUI: 'TRANSFER', BREB: 'TRANSFER', TRANSFER: 'TRANSFER' };

const isUnique = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

/** UUID determinístico (para movimientos derivados idempotentes, p. ej. devoluciones de una anulación). */
function stableUuid(seed: string) {
  const h = createHash('sha256').update(seed).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/**
 * Ventas del POS. Reglas: el servidor recalcula precios, impuestos y totales desde el catálogo
 * (solo acepta descuentos explícitos, y sobre el umbral exige supervisor), valida los pagos,
 * descuenta inventario con el motor de stock (kardex) y crea pedido + documento electrónico en una
 * sola transacción. Idempotente por clientId.
 */
@Injectable()
export class PosSalesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pos: PosService,
    private readonly sessions: PosSessionsService,
    private readonly supervisor: PosSupervisorService,
    private readonly engine: StockEngine,
    private readonly einvoicing: EInvoicingService,
    private readonly delivery: EInvoicingDeliveryService,
    private readonly audit: AuditService,
    private readonly alerts: AlertService,
    private readonly events: EventBus,
    private readonly redis: RedisService,
    private readonly fiscal: FiscalProfileService,
  ) {}

  // ───────────── Venta ─────────────

  async create(body: unknown, opts: { forceOffline?: boolean } = {}) {
    await this.pos.assertPlan();
    const parsed = posSaleSchema.parse(body);
    const dto = opts.forceOffline ? { ...parsed, offline: true } : parsed;
    const me = ctx().userId!;
    const merchantId = requireMerchantId();
    const prev = await this.prisma.db.posSale.findFirst({ where: { clientId: dto.clientId } });
    if (prev) {
      if (prev.userId !== me) posConflict('Ese identificador de venta ya se usó', 'SALE_CLIENT_ID_CONFLICT');
      return { ...(await this.result(prev)), replayed: true };
    }
    const session = await this.prisma.db.cashSession.findFirst({ where: { clientId: dto.sessionClientId } });
    if (!session) throw new NotFoundException({ message: 'Turno de caja no encontrado: sincroniza primero la apertura', code: 'SESSION_NOT_FOUND' });
    if (session.userId !== me) throw new ForbiddenException({ message: 'Solo quien abrió el turno puede vender en él', code: 'SESSION_NOT_YOURS' });
    assertLocationAccess(session.locationId);
    const offline = dto.offline;
    const warnings: string[] = [];
    const alertsToRaise: Array<[string, 'LOW' | 'MEDIUM' | 'HIGH', Record<string, unknown>]> = [];
    let saleAt = new Date(dto.createdAt);
    if (!offline || saleAt.getTime() > Date.now() + 5 * 60_000) saleAt = new Date();
    if (session.status !== 'OPEN') {
      if (!offline) posConflict('El turno de caja ya está cerrado', 'SESSION_CLOSED');
      warnings.push('La venta llegó después del cierre del turno: no está incluida en su arqueo.');
      alertsToRaise.push(['pos.sale_after_close', 'MEDIUM', { sessionId: session.id, saleClientId: dto.clientId }]);
    }
    const settings = await this.pos.settings();

    // ── Precios desde el catálogo (nunca los del cliente) ──
    const variantIds = [...new Set(dto.lines.map((l) => l.variantId))];
    const variants = await this.prisma.db.variant.findMany({
      where: { id: { in: variantIds } },
      select: {
        id: true,
        sku: true,
        title: true,
        price: true,
        salePrice: true,
        saleStartsAt: true,
        saleEndsAt: true,
        active: true,
        deletedAt: true,
        productId: true,
        product: { select: { name: true, taxCode: true, taxRate: true, status: true, locationIds: true, deletedAt: true, saleUnits: { where: { deletedAt: null }, select: { id: true, name: true, factor: true, price: true } } } },
      },
    });
    const vmap = new Map(variants.map((v) => [v.id, v]));
    const listPrices = await this.pos.defaultListPrices(variantIds);
    const mismatches: Array<{ variantId: string; name: string; expected: number; received: number }> = [];
    let offlinePriceDiff = false;
    const lines = dto.lines.map((l) => {
      const v = vmap.get(l.variantId);
      if (!v) throw new BadRequestException({ message: 'Producto no encontrado', code: 'PRODUCT_NOT_FOUND', details: { variantId: l.variantId } });
      const name = v.product.name;
      if (!v.active || v.deletedAt || v.product.deletedAt) {
        if (!offline) posConflict(`${name} ya no está disponible para la venta`, 'PRODUCT_UNAVAILABLE', { variantId: v.id });
        warnings.push(`${name} estaba desactivado cuando se sincronizó la venta.`);
      }
      if (v.product.locationIds?.length && !v.product.locationIds.includes(session.locationId)) {
        if (!offline) posConflict(`${name} no se vende en esta sede`, 'PRODUCT_UNAVAILABLE', { variantId: v.id });
        warnings.push(`${name} no está habilitado para esta sede.`);
      }
      const su = l.saleUnitId ? v.product.saleUnits.find((x) => x.id === l.saleUnitId) : null;
      if (l.saleUnitId && !su) throw new BadRequestException({ message: `Unidad de venta inválida para ${name}`, code: 'INVALID_SALE_UNIT' });
      const server = saleUnitPrice(unitPrice(v, listPrices.get(v.id), saleAt), su ?? null);
      let unit = server;
      let implicit = 0;
      if (l.unitPrice !== server) {
        if (offline) offlinePriceDiff = true;
        if (!offline) mismatches.push({ variantId: v.id, name, expected: server, received: l.unitPrice });
        else if (l.unitPrice < server) {
          // Se cobró menos que el precio vigente: la diferencia es un descuento (sujeto a la regla del supervisor).
          implicit = (server - l.unitPrice) * l.quantity;
          warnings.push(`${name}: se cobró ${formatCOP(l.unitPrice)} y el precio vigente es ${formatCOP(server)}; la diferencia se registra como descuento.`);
        } else {
          unit = l.unitPrice;
          warnings.push(`${name}: se cobró ${formatCOP(l.unitPrice)}, más que el precio vigente (${formatCOP(server)}).`);
        }
      }
      const taxCode = (v.product.taxCode in TAX_CODES ? v.product.taxCode : taxCodeFromRate(v.product.taxRate, v.product.taxRate === 8)) as TaxCode;
      return { v, su, name, quantity: l.quantity, unit, discount: l.discount + implicit, taxCode };
    });
    if (mismatches.length) {
      posConflict(mismatches.map((m) => `${m.name}: el precio vigente es ${formatCOP(m.expected)} (recibido ${formatCOP(m.received)}). Actualiza el catálogo del POS.`), 'PRICE_MISMATCH', { lines: mismatches });
    }
    if (offlinePriceDiff) alertsToRaise.push(['pos.price_mismatch', 'MEDIUM', { saleClientId: dto.clientId }]);
    let totals;
    try {
      totals = computePosTotals(lines.map((x) => ({ unitPrice: x.unit, quantity: x.quantity, discount: x.discount })), dto.globalDiscount);
    } catch (e) {
      throw new BadRequestException({ message: (e as Error).message, code: 'INVALID_TOTALS' });
    }

    // ── Descuentos: sobre el umbral exige aprobación de supervisor ──
    const discountTotal = totals.lineDiscounts + totals.globalDiscount;
    const discountPct = totals.subtotal ? (discountTotal * 100) / totals.subtotal : 0;
    let approval: VerifiedApproval | null = null;
    if (discountTotal > 0 && discountPct > settings.discountSupervisorPct) {
      const v = this.supervisor.verify(dto.supervisorApproval, { action: 'discount', amount: discountTotal, saleClientId: dto.clientId, offlineAt: offline ? saleAt : undefined });
      if (v.ok) approval = v;
      else if (!offline) {
        throw new ForbiddenException({
          message: `El descuento (${discountPct.toFixed(1)} %) supera el ${settings.discountSupervisorPct} % permitido: requiere aprobación de un supervisor. ${v.reason}.`,
          code: 'SUPERVISOR_REQUIRED',
          details: { discountPct: Math.round(discountPct * 10) / 10, discountTotal, thresholdPct: settings.discountSupervisorPct },
        });
      } else {
        warnings.push(`Descuento del ${discountPct.toFixed(1)} % sin aprobación válida de supervisor (${v.reason}).`);
        alertsToRaise.push(['pos.discount_unapproved', 'HIGH', { saleClientId: dto.clientId, discountTotal }]);
      }
    }

    // ── Bolsas plásticas (opcional): el impuesto se separa del ingreso al contabilizar; el total no cambia ──
    const bagInfo = await plasticBagTaxFor(this.prisma.system, dto.plasticBags, saleAt, totals.total);

    // ── Pagos (mixtos y cambio) ──
    let settle;
    try {
      settle = settlePayments(totals.total, dto.payments as PosPaymentInput[]);
    } catch (e) {
      throw new BadRequestException({ message: (e as Error).message, code: 'PAYMENT_INVALID', details: { total: totals.total } });
    }

    // ── Cliente y documento electrónico ──
    let customerId = dto.customerId ?? null;
    if (customerId && !(await this.prisma.db.customer.findFirst({ where: { id: customerId, deletedAt: null }, select: { id: true } }))) {
      if (!offline) throw new BadRequestException({ message: 'Cliente no encontrado', code: 'CUSTOMER_NOT_FOUND' });
      warnings.push('El cliente de la venta ya no existe: se registró sin cliente.');
      customerId = null;
    }
    let docType: 'NONE' | 'POS' | 'INVOICE' = dto.document;
    const posReady = await this.einvoicing.posReadiness('POS');
    if (docType === 'INVOICE' && !customerId) {
      if (!offline) throw new BadRequestException({ message: 'La factura electrónica requiere un cliente', code: 'CUSTOMER_REQUIRED' });
      warnings.push('La factura requería un cliente: se emitió documento equivalente POS.');
      docType = 'POS';
    }
    if (docType === 'INVOICE') {
      const inv = await this.einvoicing.posReadiness('INVOICE');
      if (!inv.ready) {
        warnings.push(`No se pudo emitir factura electrónica (${inv.issues.join(' ')}).`);
        docType = posReady.ready ? 'POS' : 'NONE';
      }
    }
    if (docType === 'POS' && !posReady.ready) {
      if (posReady.enabled) {
        warnings.push(`No se emitió documento electrónico: ${posReady.issues.join(' ')}`);
        alertsToRaise.push(['pos.einvoicing_not_ready', 'HIGH', { issues: posReady.issues }]);
      }
      docType = 'NONE';
    } else if (docType === 'NONE' && posReady.ready) {
      warnings.push('El comercio emite documento electrónico: la venta se registró con documento equivalente POS.');
      docType = 'POS';
    }
    const invoiceLines: InvoiceLineInput[] = lines.map((x, i) => {
      const disc = x.discount + totals.globalDiscountByLine[i]!;
      return {
        description: [x.name, x.v.title !== 'Única' ? x.v.title : null].filter(Boolean).join(' - ') + (x.su && x.su.name !== 'Unidad' ? ` (${x.su.name})` : ''),
        quantity: x.quantity,
        unitPriceGross: x.unit * 100,
        ...(disc ? { discountGross: disc * 100 } : {}),
        taxCode: x.taxCode,
        sku: x.v.sku,
      };
    });
    const prep = docType !== 'NONE' ? await this.einvoicing.preparePosDocument({ type: docType, customerId, lines: invoiceLines }) : null;
    if (prep) warnings.push(...prep.warnings);
    const calc = prep?.calc ?? computeInvoice(invoiceLines);
    const taxTotal = Math.round(calc.taxTotal / 100);

    const snapshot: SaleLineSnapshot[] = lines.map((x, i) => ({
      variantId: x.v.id,
      productId: x.v.productId,
      name: x.name,
      variantTitle: x.v.title,
      sku: x.v.sku,
      saleUnitId: x.su?.id ?? null,
      saleUnitName: x.su?.name ?? 'Unidad',
      factor: x.su?.factor ?? 1,
      quantity: x.quantity,
      baseQuantity: x.quantity * (x.su?.factor ?? 1),
      unitPrice: x.unit,
      discount: x.discount,
      globalDiscount: totals.globalDiscountByLine[i]!,
      total: totals.lineTotals[i]!,
      taxCode: x.taxCode,
      taxRate: TAX_CODES[x.taxCode].rate,
    }));
    const need = new Map<string, { qty: number; name: string }>();
    for (const [i, x] of lines.entries()) {
      if (x.v.product.status === 'ON_DEMAND') continue;
      const prevNeed = need.get(x.v.id);
      need.set(x.v.id, { qty: (prevNeed?.qty ?? 0) + snapshot[i]!.baseQuantity, name: x.name });
    }
    const mainMethod = (POS_PAYMENT_KEYS.filter((k) => settle.byMethod[k] > 0).sort((a, b) => settle.byMethod[b] - settle.byMethod[a])[0] ?? 'CASH') as PosPaymentMethod;
    const shortages: Array<{ variantId: string; name: string; missing: number }> = [];

    let created: { sale: PosSale; documentId: string | null };
    try {
      created = await this.prisma.tx(
        async (tx) => {
          const [{ orderSeq }] = await tx.$queryRaw<Array<{ orderSeq: number }>>`
            INSERT INTO "MerchantCounter" ("merchantId", "orderSeq") VALUES (${merchantId}::uuid, 1)
            ON CONFLICT ("merchantId") DO UPDATE SET "orderSeq" = "MerchantCounter"."orderSeq" + 1
            RETURNING "orderSeq"`;
          const costs = await tx.stockLevel.findMany({ where: { locationId: session.locationId, variantId: { in: variantIds } }, select: { variantId: true, avgCost: true } });
          const cmap = new Map(costs.map((c) => [c.variantId, Number(c.avgCost)]));
          const order = await tx.order.create({
            data: {
              number: orderSeq,
              publicToken: randomBytes(18).toString('base64url'),
              // Canal de mostrador (shared ORDER_CHANNELS); la venta POS se identifica por PosSale.orderId.
              channel: 'COUNTER',
              status: 'DELIVERED',
              customerId,
              locationId: session.locationId,
              sellerId: me,
              deliveryType: 'PICKUP',
              subtotal: totals.subtotal,
              taxTotal,
              discountTotal,
              total: totals.total,
              paidTotal: totals.total,
              plasticBags: bagInfo.bags,
              plasticBagTax: bagInfo.tax,
              paymentMethod: mainMethod,
              paymentStatus: 'PAID',
              notes: `Venta POS ${dto.provisionalNumber}`,
              idempotencyKey: `pos:${dto.clientId}`,
              confirmedAt: saleAt,
              items: {
                create: snapshot.map((l) => ({
                  merchantId,
                  variantId: l.variantId,
                  productName: l.name,
                  variantTitle: l.variantTitle,
                  saleUnitId: l.saleUnitId,
                  saleUnitName: l.saleUnitName,
                  factor: l.factor,
                  quantity: l.quantity,
                  baseQuantity: l.baseQuantity,
                  unitPrice: l.unitPrice,
                  taxRate: l.taxRate,
                  total: l.total,
                  costAtSale: new Prisma.Decimal(((cmap.get(l.variantId) ?? 0) * l.baseQuantity).toFixed(2)),
                })),
              },
              history: { create: [{ merchantId, fromStatus: null, toStatus: 'DELIVERED', userId: me, note: `Venta POS ${dto.provisionalNumber}${offline ? ' (sin conexión)' : ''}` }] },
              payments: {
                create: dto.payments.map((p) => ({ merchantId, method: p.method, amount: p.amount, status: 'CONFIRMED', reference: p.reference ?? null, confirmedById: me, confirmedAt: saleAt })),
              },
            } as never,
          });
          // Inventario de la sede de la caja (UPDATE condicional atómico del motor). En línea y sin el permiso
          // "vender sin stock" se rechaza la venta indicando el producto y el disponible. Sin conexión (ya se
          // entregó) o con el permiso: se registra como SOBREVENTA (kardex + alerta), sin violar stock ≥ 0.
          const oversellAllowed = offline || settings.allowOversell;
          for (const [variantId, { qty, name }] of need) {
            const ref = { referenceType: 'Order', referenceId: order.id };
            try {
              await this.engine.issue(tx, { variantId, locationId: session.locationId, quantity: qty, type: 'SALE', ...ref, note: `Venta POS ${dto.provisionalNumber}` });
            } catch (e) {
              if (!(e instanceof InsufficientStockError)) throw e;
              const rows = await tx.$queryRaw<Array<{ onHand: number; reserved: number }>>`
                SELECT "onHand", reserved FROM "StockLevel"
                WHERE "merchantId" = ${merchantId}::uuid AND "variantId" = ${variantId}::uuid AND "locationId" = ${session.locationId}::uuid FOR UPDATE`;
              const available = rows[0] ? Math.max(0, rows[0].onHand - rows[0].reserved) : 0;
              if (!oversellAllowed) {
                throw new ConflictException({
                  message: `Solo quedan ${available} unidad(es) de ${name} en esta sede (pediste ${qty}). Ajusta la cantidad o revisa el inventario.`,
                  code: 'INSUFFICIENT_STOCK',
                  details: { variantId, name, requested: qty, available },
                });
              }
              let balance = rows[0]?.onHand ?? 0;
              if (available > 0) balance = (await this.engine.issue(tx, { variantId, locationId: session.locationId, quantity: available, type: 'SALE', ...ref, note: `Venta POS ${dto.provisionalNumber} (parcial por faltante)` })).onHand;
              const missing = qty - available;
              await tx.inventoryMovement.create({
                data: { variantId, locationId: session.locationId, type: 'SALE', quantity: 0, balanceAfter: balance, unitCost: null, ...ref, note: `SOBREVENTA: venta POS ${offline ? 'sin conexión ' : ''}${dto.provisionalNumber} vendió ${missing} unidad(es) sin existencia registrada (revisar inventario)`, userId: me } as never,
              });
              shortages.push({ variantId, name, missing });
              warnings.push(`Sobreventa: ${name} (${missing} und. sin existencia registrada). Quedó marcada en el kardex y se generó una alerta para revisión.`);
            }
          }
          if (customerId) await tx.customer.update({ where: { id: customerId }, data: { ordersCount: { increment: 1 }, totalSpent: { increment: totals.total }, lastOrderAt: saleAt } });
          if (approval && !(await this.supervisor.consume(tx, approval.approvalId, order.id))) {
            if (!offline) throw new ForbiddenException({ message: 'La aprobación del supervisor ya se usó', code: 'APPROVAL_USED' });
            warnings.push('La aprobación del supervisor ya se había usado en otra operación.');
            approval = null;
          }
          const doc = prep
            ? await this.einvoicing.insertPosDocument(tx, prep, {
                type: docType as 'POS' | 'INVOICE',
                orderId: order.id,
                customerId,
                issueDate: saleAt,
                contingency: offline,
                idempotencyKey: `pos:${dto.clientId}`,
                paymentMeans: PAYMENT_MEANS[mainMethod],
              })
            : null;
          const sale = await tx.posSale.create({
            data: {
              clientId: dto.clientId,
              sessionId: session.id,
              registerId: session.registerId,
              locationId: session.locationId,
              userId: me,
              orderId: order.id,
              documentId: doc?.id ?? null,
              documentType: docType,
              provisionalNumber: dto.provisionalNumber,
              offline,
              clientCreatedAt: new Date(dto.createdAt),
              customerId,
              subtotal: totals.subtotal,
              lineDiscounts: totals.lineDiscounts,
              globalDiscount: totals.globalDiscount,
              total: totals.total,
              taxTotal,
              plasticBags: bagInfo.bags,
              payments: dto.payments as never,
              byMethod: settle.byMethod as never,
              cashIn: settle.cashIn,
              change: settle.change,
              lines: snapshot as never,
              warnings,
              shortage: shortages.length > 0,
              supervisorId: approval?.supervisorId ?? null,
            } as never,
          });
          return { sale, documentId: doc?.id ?? null };
        },
        { timeout: 30_000, maxWait: 20_000 },
      );
    } catch (e) {
      if (isUnique(e)) {
        const again = await this.prisma.db.posSale.findFirst({ where: { clientId: dto.clientId } });
        if (again) return { ...(await this.result(again)), replayed: true };
      }
      throw e;
    }

    if (created.documentId) await this.einvoicing.enqueueSend(created.documentId);
    if (shortages.length) alertsToRaise.push(['pos.stock_shortage', 'HIGH', { saleId: created.sale.id, provisionalNumber: dto.provisionalNumber, shortages }]);
    for (const [type, severity, details] of alertsToRaise) await this.alerts.raise(type, severity, { ...details, saleId: created.sale.id }, merchantId);
    await this.sessions.clearPending(session.id, dto.clientId);
    await this.audit.log('pos.sale', 'PosSale', created.sale.id, null, {
      provisionalNumber: dto.provisionalNumber,
      total: totals.total,
      discountTotal,
      document: docType,
      offline,
      shortage: shortages.length > 0,
      supervisorId: approval?.supervisorId ?? null,
    });
    this.events.emit('order.created', { merchantId, orderId: created.sale.orderId, channel: 'POS' });
    await this.redis.delPrefix(storeCachePrefix(merchantId)).catch(() => undefined);
    return { ...(await this.result(created.sale)), replayed: false };
  }

  // ───────────── Respuesta y tirilla ─────────────

  async result(sale: PosSale) {
    const [order, doc] = await Promise.all([
      this.prisma.db.order.findFirst({ where: { id: sale.orderId }, select: { number: true } }),
      this.einvoicing.posDocumentView(sale.documentId),
    ]);
    return {
      saleId: sale.id,
      clientId: sale.clientId,
      orderId: sale.orderId,
      orderNumber: order?.number ?? null,
      status: sale.status,
      total: sale.total,
      plasticBags: sale.plasticBags,
      change: sale.change,
      warnings: sale.warnings,
      document: doc ? { id: doc.id, type: doc.type, status: doc.status, fullNumber: doc.fullNumber, cufe: doc.cufe, qrData: doc.qrData } : null,
      receipt: await this.receiptData(sale, doc),
    };
  }

  private async receiptData(sale: PosSale, doc: Awaited<ReturnType<EInvoicingService['posDocumentView']>>) {
    const [merchant, profile, location, register, names, settings, customer] = await Promise.all([
      this.prisma.db.merchant.findFirstOrThrow({ select: { name: true, legalId: true, phone: true, city: true } }),
      this.fiscal.business(),
      this.prisma.db.location.findFirst({ where: { id: sale.locationId }, select: { id: true, name: true, address: true, phone: true } }),
      this.prisma.db.cashRegister.findFirst({ where: { id: sale.registerId }, select: { id: true, name: true } }),
      this.pos.userNames([sale.userId]),
      this.pos.settings(),
      sale.customerId ? this.prisma.db.customer.findFirst({ where: { id: sale.customerId }, select: { name: true } }) : Promise.resolve(null),
    ]);
    // Emisor: datos fiscales unificados.
    const party = profile.nit || profile.legalName ? { name: profile.legalName ?? undefined, tradeName: profile.tradeName ?? undefined, idNumber: profile.nit ?? undefined, dv: profile.idType === 'NIT' && profile.dv !== null ? profile.dv : undefined, address: profile.address ?? undefined, regime: profile.einvoicingRegime } : null;
    const lines = sale.lines as unknown as SaleLineSnapshot[];
    const calc = computeInvoice(
      lines.map((l) => ({ description: l.name, quantity: l.quantity, unitPriceGross: l.unitPrice * 100, ...(l.discount + l.globalDiscount ? { discountGross: (l.discount + l.globalDiscount) * 100 } : {}), taxCode: l.taxCode })),
    );
    const accepted = doc && (doc.status === 'ACCEPTED' || doc.status === 'VOIDED');
    const r = doc?.resolution;
    const order = await this.prisma.db.order.findFirst({ where: { id: sale.orderId }, select: { number: true } });
    return {
      merchant: {
        name: party?.tradeName ?? merchant.name,
        legalName: party?.name ?? merchant.name,
        nit: party?.idNumber ? `${party.idNumber}${party.dv !== undefined ? `-${party.dv}` : ''}` : merchant.legalId,
        regime: party?.regime ?? null,
        address: party?.address ?? location?.address ?? null,
        phone: location?.phone ?? merchant.phone,
        city: merchant.city,
      },
      location: { id: location?.id ?? sale.locationId, name: location?.name ?? '' },
      register: { id: register?.id ?? sale.registerId, name: register?.name ?? '' },
      cashier: names.get(sale.userId) ?? '',
      saleId: sale.id,
      clientId: sale.clientId,
      provisionalNumber: sale.provisionalNumber,
      orderNumber: order?.number ?? null,
      createdAt: sale.clientCreatedAt,
      createdAtLocal: bogota(sale.clientCreatedAt),
      offline: sale.offline,
      status: sale.status,
      customer: customer ? { name: customer.name } : null,
      lines: lines.map((l) => ({ name: l.name, variantTitle: l.variantTitle, sku: l.sku, saleUnitName: l.saleUnitName, quantity: l.quantity, unitPrice: l.unitPrice, discount: l.discount + l.globalDiscount, total: l.total, taxCode: l.taxCode })),
      subtotal: sale.subtotal,
      lineDiscounts: sale.lineDiscounts,
      globalDiscount: sale.globalDiscount,
      discountTotal: sale.lineDiscounts + sale.globalDiscount,
      total: sale.total,
      taxes: calc.taxSubtotals.map((t) => ({ label: `${t.scheme} ${t.rate} %`, base: Math.round(t.base / 100), tax: Math.round(t.tax / 100) })),
      taxTotal: sale.taxTotal,
      payments: (sale.payments as unknown as PosPaymentInput[]).map((p) => ({ method: p.method, label: POS_PAYMENT_METHODS[p.method], amount: p.amount, received: p.received ?? null, reference: p.reference ?? null })),
      change: sale.change,
      document: doc
        ? {
            type: doc.type,
            typeLabel: doc.typeLabel,
            status: doc.status,
            statusLabel: doc.statusLabel,
            fullNumber: doc.fullNumber,
            keyName: doc.type === 'INVOICE' ? 'CUFE' : 'CUDE',
            cufe: accepted ? doc.cufe : null,
            qrData: accepted ? doc.qrData : null,
            contingency: doc.contingency,
            environment: doc.environment,
            customer: doc.customer,
            resolutionText: r && !r.internal ? `Resolución DIAN ${r.resolutionNumber} del ${r.validFrom}, ${r.prefix}${r.rangeFrom} a ${r.prefix}${r.rangeTo}, vigente hasta ${r.validTo}` : null,
          }
        : null,
      legend: doc ? null : 'Comprobante de venta sin validez fiscal (no es factura electrónica).',
      footer: settings.receiptFooter,
    };
  }

  async getSale(id: string) {
    const sale = await this.prisma.db.posSale.findFirst({ where: { id } });
    if (!sale) throw new NotFoundException('Venta no encontrada');
    assertLocationAccess(sale.locationId);
    // El cajero (y el vendedor) solo ve las ventas de sus propios turnos.
    const c = ctx();
    if (!isSupervisorRole(c.role) && sale.userId !== c.userId) throw new NotFoundException('Venta no encontrada');
    return sale;
  }

  /**
   * Ventas de un turno (panel "Ventas del turno"), la más reciente primero, con búsqueda por número
   * o cliente y filtro por medio de pago. Los totales netos excluyen las anuladas (cuadran con el arqueo).
   */
  async sessionSales(sessionClientId: string, query: Record<string, unknown>) {
    await this.pos.assertPlan();
    const c = ctx();
    const session = await this.prisma.db.cashSession.findFirst({ where: { clientId: sessionClientId } });
    if (!session) throw new NotFoundException('Turno no encontrado');
    if (!isSupervisorRole(c.role) && session.userId !== c.userId) throw new NotFoundException('Turno no encontrado');
    const q = typeof query.q === 'string' ? query.q.trim().slice(0, 80).toLowerCase() : '';
    const method = typeof query.method === 'string' && (POS_PAYMENT_KEYS as readonly string[]).includes(query.method) ? (query.method as PosPaymentMethod) : null;
    const rows = await this.prisma.db.posSale.findMany({ where: { sessionId: session.id }, orderBy: { clientCreatedAt: 'desc' }, take: 500 });
    const [orders, customers, docs] = await Promise.all([
      this.prisma.db.order.findMany({ where: { id: { in: rows.map((r) => r.orderId) } }, select: { id: true, number: true } }),
      this.prisma.db.customer.findMany({ where: { id: { in: rows.map((r) => r.customerId).filter((x): x is string => !!x) } }, select: { id: true, name: true } }),
      this.prisma.db.electronicDocument.findMany({ where: { id: { in: rows.flatMap((r) => [r.documentId, r.creditNoteId]).filter((x): x is string => !!x) } }, select: { id: true, fullNumber: true, status: true, type: true, contingency: true } }),
    ]);
    const orderNo = new Map(orders.map((o) => [o.id, o.number]));
    const customer = new Map(customers.map((x) => [x.id, x.name]));
    const doc = new Map(docs.map((d) => [d.id, d]));
    const items = rows
      .map((r) => {
        const byMethod = r.byMethod as unknown as Partial<Record<PosPaymentMethod, number>>;
        return {
          id: r.id,
          clientId: r.clientId,
          provisionalNumber: r.provisionalNumber,
          orderNumber: orderNo.get(r.orderId) ?? null,
          createdAt: r.clientCreatedAt,
          customerName: r.customerId ? (customer.get(r.customerId) ?? null) : null,
          total: r.total,
          change: r.change,
          methods: POS_PAYMENT_KEYS.filter((k) => (byMethod[k] ?? 0) > 0),
          byMethod,
          status: r.status as 'COMPLETED' | 'VOIDED',
          offline: r.offline,
          voidedAt: r.voidedAt,
          voidReason: r.voidReason,
          document: r.documentId ? (doc.get(r.documentId) ?? null) : null,
          creditNote: r.creditNoteId ? (doc.get(r.creditNoteId) ?? null) : null,
          itemsCount: (r.lines as unknown as Array<{ quantity: number }>).reduce((t, l) => t + l.quantity, 0),
        };
      })
      .filter((it) => !method || it.methods.includes(method))
      .filter((it) => !q || [it.provisionalNumber, String(it.orderNumber ?? ''), it.customerName ?? 'consumidor final'].some((v) => v.toLowerCase().includes(q)));
    const active = rows.filter((r) => r.status === 'COMPLETED');
    const netByMethod = Object.fromEntries(POS_PAYMENT_KEYS.map((k) => [k, active.reduce((t, r) => t + ((r.byMethod as unknown as Record<string, number>)[k] ?? 0), 0)])) as Record<PosPaymentMethod, number>;
    return {
      session: { id: session.id, clientId: session.clientId, status: session.status, registerId: session.registerId, openedAt: session.serverOpenedAt },
      items,
      totals: { count: active.length, voided: rows.length - active.length, net: active.reduce((t, r) => t + r.total, 0), netByMethod },
    };
  }

  async receipt(id: string) {
    const sale = await this.getSale(id);
    return this.receiptData(sale, await this.einvoicing.posDocumentView(sale.documentId));
  }

  async send(id: string, body: unknown) {
    const dto = sendSchema.parse(body ?? {});
    const sale = await this.getSale(id);
    if (!sale.documentId) posConflict('La venta no tiene documento electrónico para enviar', 'NO_DOCUMENT');
    this.delivery.assertEmail(dto.email);
    return this.delivery.send(sale.documentId!, dto);
  }

  // ───────────── Anulación (nunca se borra) ─────────────

  async void(id: string, body: unknown) {
    await this.pos.assertPlan();
    const dto = voidSchema.parse(body);
    const sale = await this.getSale(id);
    if (sale.status === 'VOIDED') return this.voidResult(sale, [], true);
    const me = ctx().userId!;
    const v = this.supervisor.verify(dto.supervisorApproval, { action: 'void', amount: sale.total, saleClientId: sale.clientId });
    if (!v.ok) throw new ForbiddenException({ message: `Anular una venta requiere aprobación de un supervisor. ${v.reason}.`, code: 'SUPERVISOR_REQUIRED' });
    // Solo ventas del turno abierto de esa caja; la devolución se registra en ESE turno para que el
    // arqueo cuadre. Las de turnos cerrados se corrigen desde Pedidos o Facturación.
    const session = await this.prisma.db.cashSession.findFirst({ where: { id: sale.sessionId } });
    if (!session || session.status !== 'OPEN') {
      posConflict('Solo se pueden anular ventas del turno abierto. Las de turnos cerrados se manejan desde Pedidos o Facturación.', 'SESSION_CLOSED');
    }
    const warnings: string[] = [];
    let creditNoteId: string | null = null;
    if (sale.documentId) {
      const d = await this.einvoicing.documentStatus(sale.documentId);
      if (d.status === 'ACCEPTED') {
        const note = await this.einvoicing.creditNote(d.id, { reason: '2', description: `Anulación venta POS ${sale.provisionalNumber}: ${dto.reason}`.slice(0, 500), full: true }, `posvoid-${sale.id}`);
        creditNoteId = note.id;
      } else if (d.status === 'VOIDED') {
        const note = await this.prisma.db.electronicDocument.findFirst({ where: { relatedDocumentId: d.id, type: 'CREDIT_NOTE' }, orderBy: { createdAt: 'desc' }, select: { id: true } });
        creditNoteId = note?.id ?? null;
      } else if (d.status === 'REJECTED') {
        warnings.push(`El documento ${d.fullNumber} fue rechazado por la DIAN: no tiene efecto fiscal y no requiere nota crédito.`);
      } else {
        posConflict(`El documento ${d.fullNumber} aún no ha sido validado por la DIAN. Espera unos minutos para anular la venta.`, 'DOCUMENT_PENDING');
      }
    }
    const byMethod = sale.byMethod as unknown as ByMethod;
    const now = new Date();
    const reason = `Anulación venta ${sale.provisionalNumber}: ${dto.reason}`.slice(0, 200);
    await this.prisma.tx(
      async (tx) => {
        const c = await tx.posSale.updateMany({
          where: { id: sale.id, status: 'COMPLETED' },
          data: { status: 'VOIDED', voidedAt: now, voidedById: me, voidReason: dto.reason, voidSessionId: session!.id, creditNoteId },
        });
        if (c.count !== 1) posConflict('La venta ya fue anulada', 'ALREADY_VOIDED');
        if (!(await this.supervisor.consume(tx, v.approvalId, sale.id))) throw new ForbiddenException({ message: 'La aprobación del supervisor ya se usó', code: 'APPROVAL_USED' });
        // Reingreso de lo que realmente salió del inventario (kardex de la venta).
        const out = await tx.inventoryMovement.findMany({ where: { referenceType: 'Order', referenceId: sale.orderId, type: 'SALE' } });
        const sold = new Map<string, { qty: number; cost: number | null }>();
        for (const m of out) {
          const p = sold.get(m.variantId) ?? { qty: 0, cost: null };
          sold.set(m.variantId, { qty: p.qty - m.quantity, cost: m.unitCost !== null ? Number(m.unitCost) : p.cost });
        }
        for (const [variantId, { qty, cost }] of sold) {
          if (qty <= 0) continue;
          await this.engine.receive(tx, { variantId, locationId: sale.locationId, quantity: qty, unitCost: cost, type: 'RETURN', referenceType: 'Order', referenceId: sale.orderId, note: reason });
        }
        const o = await tx.order.updateMany({ where: { id: sale.orderId, status: 'DELIVERED' }, data: { status: 'RETURNED' } });
        if (o.count) await tx.orderStatusHistory.create({ data: { orderId: sale.orderId, fromStatus: 'DELIVERED', toStatus: 'RETURNED', userId: me, note: reason } as never });
        for (const k of POS_PAYMENT_KEYS) {
          if (!byMethod[k]) continue;
          await tx.cashMovement.create({
            data: { clientId: stableUuid(`void:${sale.id}:${k}`), sessionId: session!.id, type: 'REFUND', method: k, amount: byMethod[k], reason, saleId: sale.id, userId: me, createdAt: now } as never,
          });
        }
      },
      { timeout: 30_000, maxWait: 20_000 },
    );
    this.events.emit('accounting.source', { merchantId: requireMerchantId(), sourceType: 'ORDER', sourceId: sale.orderId });
    await this.audit.log('pos.sale.void', 'PosSale', sale.id, { status: 'COMPLETED' }, { status: 'VOIDED', reason: dto.reason, supervisorId: v.supervisorId, creditNoteId, refundSessionId: session!.id });
    await this.redis.delPrefix(storeCachePrefix(requireMerchantId())).catch(() => undefined);
    const fresh = (await this.prisma.db.posSale.findFirst({ where: { id: sale.id } }))!;
    return this.voidResult(fresh, warnings, false);
  }

  private async voidResult(sale: PosSale, warnings: string[], replayed: boolean) {
    const [note, refunds] = await Promise.all([
      sale.creditNoteId ? this.prisma.db.electronicDocument.findFirst({ where: { id: sale.creditNoteId }, select: { id: true, fullNumber: true, status: true } }) : Promise.resolve(null),
      this.prisma.db.cashMovement.findMany({ where: { saleId: sale.id, type: 'REFUND' }, select: { method: true, amount: true, sessionId: true } }),
    ]);
    return {
      saleId: sale.id,
      status: sale.status,
      voidedAt: sale.voidedAt,
      reason: sale.voidReason,
      creditNote: note,
      refunds: refunds.map((r) => ({ method: r.method, amount: r.amount })),
      refundSessionId: sale.voidSessionId,
      warnings,
      replayed,
    };
  }
}
