import { BadRequestException, ConflictException, HttpException, Injectable, Logger, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { Prisma, type ElectronicDocument, type FiscalProfile } from '@prisma/client';
import {
  computeInvoice,
  CREDIT_NOTE_REASONS,
  DEBIT_NOTE_REASONS,
  DOCUMENT_TYPES,
  EDOC_STATUS_LABELS,
  FINAL_CONSUMER,
  isSupportDocumentType,
  NUMBERING_ALERT_USED_PCT,
  SUPPORT_DOCUMENT_TYPES,
  RESOLUTION_ALERT_DAYS,
  TAX_CODES,
  taxCodeFromRate,
  type EDocStatus,
  type EDocumentType,
  type InvoiceLineInput,
  type InvoiceLineResult,
  type TaxCode,
  type TaxSubtotal,
  type WithholdingResult,
} from '@vendeya/shared';
import { randomUUID } from 'node:crypto';
import { AlertService, AuditService } from '../audit/audit.service';
import { ctx, requireMerchantId, runAsMerchant } from '../common/context';
import { EventBus } from '../common/events';
import { QUEUES, QueueService } from '../common/queues';
import { RedisService } from '../common/redis.service';
import { DEV_EINVOICING_SECRET, env } from '../config/env';
import { PrismaService, Tx } from '../prisma/prisma.service';
import { EInvoicingDeliveryService } from './einvoicing-delivery.service';
import { bogotaToday, dateOnly, EInvoicingSettingsService } from './einvoicing-settings.service';
import { ProviderConfigError, ProviderUnavailableError, type ProviderWebhookEvent } from './einvoicing.port';
import { creditNoteSchema, debitNoteSchema, IDEMPOTENCY_KEY, invoiceRequestSchema, listQuerySchema, type InvoiceRequest } from './einvoicing.schemas';
import type { PartySnapshot, ResolutionSnapshot, UblDocument } from './ubl';

/** Estados en los que un documento "existe" para efectos de saldo y de pedidos ya facturados. */
const LIVE_STATUSES = ['QUEUED', 'SENT', 'ACCEPTED', 'REJECTED'];
const MAX_SEND_ATTEMPTS = 8;

type Line = InvoiceLineResult & { sourceLineNumber?: number };

const n = (v: bigint | number | null | undefined) => Number(v ?? 0);

function finalConsumer(email?: string | null): PartySnapshot {
  return {
    personType: 'NATURAL',
    idType: FINAL_CONSUMER.idType,
    idNumber: FINAL_CONSUMER.idNumber,
    name: FINAL_CONSUMER.name,
    responsibilities: ['R-99-PN'],
    email: email ?? '',
    finalConsumer: true,
  };
}

function conflict(message: string | string[], code: string): never {
  throw new ConflictException({ message, code });
}

@Injectable()
export class EInvoicingService {
  private readonly logger = new Logger('EInvoicing');

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: EInvoicingSettingsService,
    private readonly audit: AuditService,
    private readonly alerts: AlertService,
    private readonly queues: QueueService,
    private readonly redis: RedisService,
    private readonly delivery: EInvoicingDeliveryService,
    private readonly bus: EventBus,
  ) {}

  // ───────────── Vistas ─────────────

  view(d: ElectronicDocument) {
    const totals = {
      lineExtension: n(d.lineExtension),
      taxExclusive: n(d.taxExclusive),
      taxInclusive: n(d.lineExtension) + n(d.taxTotal),
      taxTotal: n(d.taxTotal),
      ivaTotal: n(d.ivaTotal),
      incTotal: n(d.incTotal),
      payable: n(d.payable),
      withholdingTotal: n(d.withholdingTotal),
      netAfterWithholdings: n(d.payable) - n(d.withholdingTotal),
    };
    return {
      id: d.id,
      type: d.type,
      typeLabel: DOCUMENT_TYPES[d.type as EDocumentType]?.label ?? d.type,
      status: d.status,
      statusLabel: EDOC_STATUS_LABELS[d.status as EDocStatus] ?? d.status,
      environment: d.environment,
      prefix: d.prefix,
      number: d.number,
      fullNumber: d.fullNumber,
      issueDate: d.issueDate,
      issuedAt: d.issueDate,
      dueDate: d.dueDate,
      customerId: d.customerId,
      customer: d.customer as unknown as PartySnapshot,
      seller: d.seller as unknown as PartySnapshot,
      lines: d.lines as unknown as Line[],
      taxSubtotals: d.taxSubtotals as unknown as TaxSubtotal[],
      withholdings: d.withholdings as unknown as WithholdingResult[],
      totals,
      ...totals,
      paymentMeans: d.paymentMeans,
      notes: d.notes,
      orderIds: d.orderIds,
      relatedDocumentId: d.relatedDocumentId,
      reasonCode: d.reasonCode,
      reasonDescription: d.reasonDescription,
      fullCredit: d.fullCredit,
      contingency: d.contingency,
      resolution: d.resolution as unknown as ResolutionSnapshot | null,
      cufe: d.cufe,
      qrData: d.qrData,
      providerName: d.providerName,
      providerTrackingId: d.providerTrackingId,
      attempts: d.attempts,
      lastErrorCode: d.lastErrorCode,
      lastErrorMessage: d.lastErrorMessage,
      errorCode: d.lastErrorCode,
      errorMessage: d.lastErrorMessage,
      errors: (d.errors as unknown as Array<{ code: string; message: string }> | null) ?? [],
      pdfAvailable: !!d.pdfKey || !!d.cufe,
      xmlAvailable: !!d.xmlKey,
      retainUntil: d.retainUntil,
      createdAt: d.createdAt,
      sentAt: d.sentAt,
      acceptedAt: d.acceptedAt,
      rejectedAt: d.rejectedAt,
      voidedAt: d.voidedAt,
    };
  }

  toUbl(d: ElectronicDocument, related: ElectronicDocument | null): UblDocument {
    return {
      id: d.id,
      type: d.type as EDocumentType,
      environment: d.environment as UblDocument['environment'],
      prefix: d.prefix,
      number: d.number,
      fullNumber: d.fullNumber,
      issueDate: d.issueDate ?? d.createdAt,
      dueDate: d.dueDate,
      customer: d.customer as unknown as PartySnapshot,
      seller: d.seller as unknown as PartySnapshot,
      lines: d.lines as unknown as Line[],
      taxSubtotals: d.taxSubtotals as unknown as TaxSubtotal[],
      withholdings: d.withholdings as unknown as WithholdingResult[],
      lineExtension: n(d.lineExtension),
      taxExclusive: n(d.taxExclusive),
      taxTotal: n(d.taxTotal),
      ivaTotal: n(d.ivaTotal),
      incTotal: n(d.incTotal),
      payable: n(d.payable),
      paymentMeans: d.paymentMeans,
      notes: d.notes,
      orderIds: d.orderIds,
      resolution: d.resolution as unknown as ResolutionSnapshot | null,
      reasonCode: d.reasonCode,
      reasonDescription: d.reasonDescription,
      related: related ? { fullNumber: related.fullNumber ?? '', cufe: related.cufe ?? '', issueDate: related.issueDate ?? related.createdAt } : null,
      contingency: d.contingency,
      supplierResidency: (d.seller as unknown as { residency?: 'RESIDENT' | 'NON_RESIDENT' }).residency,
    };
  }

  /**
   * Historial de estados. `docType` evita anunciar como venta (einvoice.status, que dispara la
   * contabilización de ventas) los cambios de estado del documento soporte, que es una COMPRA.
   */
  async event(tx: Tx | null, documentId: string, fromStatus: string | null, toStatus: string, source: 'USER' | 'WORKER' | 'WEBHOOK' | 'SYSTEM', code?: string | null, message?: string | null, docType?: string) {
    const data = { documentId, fromStatus, toStatus, source, code: code ?? null, message: message?.slice(0, 1000) ?? null, userId: ctx().userId ?? null } as never;
    if (tx) await tx.electronicDocumentEvent.create({ data });
    else await this.prisma.db.electronicDocumentEvent.create({ data });
    if (fromStatus !== toStatus && !(docType && isSupportDocumentType(docType))) this.bus.emit('einvoice.status', { merchantId: requireMerchantId(), documentId, status: toStatus });
  }

  // ───────────── Pedidos ya facturados ─────────────

  /** Pedido → factura vigente (la más reciente que no esté anulada). Para la lista y detalle de pedidos. */
  async invoicesForOrders(orderIds: string[]) {
    const map = new Map<string, { invoiceId: string; invoiceStatus: string; invoiceNumber: string | null }>();
    if (!orderIds.length) return map;
    const docs = await this.prisma.db.electronicDocument.findMany({
      where: { type: { in: ['INVOICE', 'POS'] }, orderIds: { hasSome: orderIds } },
      select: { id: true, status: true, fullNumber: true, orderIds: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
    });
    for (const d of docs) {
      for (const o of d.orderIds) {
        const prev = map.get(o);
        // Una factura anulada no oculta a una posterior vigente.
        if (!prev || prev.invoiceStatus === 'VOIDED' || d.status !== 'VOIDED') map.set(o, { invoiceId: d.id, invoiceStatus: d.status, invoiceNumber: d.fullNumber });
      }
    }
    return map;
  }

  // ───────────── Cálculo (vista previa) ─────────────

  private async build(body: InvoiceRequest, profile: FiscalProfile | null) {
    const warnings: string[] = [];
    let customerId = body.customerId ?? null;
    const inputs: InvoiceLineInput[] = [];
    let orderTotal: number | null = null;
    const orderIds = [...new Set(body.orderIds ?? [])];
    const seller = this.settings.sellerParty(profile);
    const regime = seller?.regime ?? 'RESPONSABLE_IVA';

    if (orderIds.length) {
      const orders = await this.prisma.db.order.findMany({ where: { id: { in: orderIds } }, include: { items: true }, orderBy: { number: 'asc' } });
      if (orders.length !== orderIds.length) throw new NotFoundException('Pedido no encontrado');
      for (const o of orders) {
        if (['CANCELLED', 'RETURNED', 'DRAFT', 'PENDING'].includes(o.status)) {
          throw new BadRequestException(`El pedido #${o.number} no se puede facturar en estado ${o.status}: solo pedidos confirmados o entregados`);
        }
      }
      const customers = new Set(orders.map((o) => o.customerId ?? 'none'));
      if (customers.size > 1) throw new BadRequestException('Los pedidos deben ser del mismo cliente');
      const orderCustomer = orders[0]!.customerId;
      if (customerId && orderCustomer && customerId !== orderCustomer) throw new BadRequestException('El cliente no coincide con el de los pedidos');
      customerId = customerId ?? orderCustomer;
      const invoiced = await this.invoicesForOrders(orderIds);
      const already = [...invoiced.entries()].filter(([, v]) => v.invoiceStatus !== 'VOIDED');
      if (already.length) {
        const nums = orders.filter((o) => already.some(([id]) => id === o.id)).map((o) => `#${o.number}`);
        conflict(`Ya existe factura electrónica para el pedido ${nums.join(', ')}`, 'ORDER_ALREADY_INVOICED');
      }
      const variants = await this.prisma.db.variant.findMany({
        where: { id: { in: orders.flatMap((o) => o.items.map((i) => i.variantId)) } },
        select: { id: true, sku: true, product: { select: { taxCode: true } } },
      });
      const vmap = new Map(variants.map((v) => [v.id, v]));
      let delivery = false;
      for (const o of orders) {
        for (const i of o.items) {
          const v = vmap.get(i.variantId);
          const taxCode = (v?.product.taxCode && v.product.taxCode in TAX_CODES ? v.product.taxCode : taxCodeFromRate(i.taxRate, i.taxRate === 8)) as TaxCode;
          if (TAX_CODES[taxCode].rate !== i.taxRate && !(taxCode === 'IVA_0' && i.taxRate === 0)) {
            warnings.push(`${i.productName}: el pedido se cotizó con tarifa ${i.taxRate} % y el producto hoy está como ${TAX_CODES[taxCode].label}.`);
          }
          const gross = i.unitPrice * i.quantity;
          inputs.push({
            description: [i.productName, i.variantTitle !== 'Única' ? i.variantTitle : null].filter(Boolean).join(' - ') + (i.saleUnitName && i.saleUnitName !== 'Unidad' ? ` (${i.saleUnitName})` : ''),
            quantity: i.quantity,
            unitPriceGross: i.unitPrice * 100,
            discountGross: gross > i.total ? (gross - i.total) * 100 : undefined,
            taxCode,
            sku: v?.sku,
          });
        }
        if (o.deliveryCost > 0) {
          delivery = true;
          // Domicilio como línea aparte EXCLUIDA: así cuadra con el IVA del pedido (que no grava el envío).
          inputs.push({ description: `Domicilio pedido #${o.number}`, quantity: 1, unitPriceGross: o.deliveryCost * 100, taxCode: 'EXCLUIDO' });
        }
        if (o.discountTotal > 0) warnings.push(`El pedido #${o.number} tiene un descuento global que no se refleja línea a línea: revisa el total.`);
      }
      if (delivery) warnings.push('El domicilio se factura como línea aparte excluida de IVA: valida el tratamiento con tu contador.');
      orderTotal = orders.reduce((s, o) => s + o.total, 0) * 100;
    }
    if (body.lines?.length) inputs.push(...body.lines);

    let customer: PartySnapshot;
    let customerEmail: string | null = null;
    if (customerId) {
      const c = await this.prisma.db.customer.findFirst({ where: { id: customerId, deletedAt: null }, select: { id: true, email: true, anonymizedAt: true } });
      if (!c) throw new NotFoundException('Cliente no encontrado');
      customerEmail = c.email;
    }
    if (body.finalConsumer || !customerId) {
      customer = finalConsumer(customerEmail);
    } else {
      const party = await this.settings.customerParty(customerId);
      if (!party) {
        warnings.push('El cliente no tiene datos fiscales registrados: se factura a consumidor final (222222222222).');
        customer = finalConsumer(customerEmail);
      } else customer = party;
    }
    if (customer.idType === 'NIT' && !customer.email) warnings.push('La DIAN exige el correo del adquiriente con NIT: sin correo el documento será rechazado.');

    const defaults = (profile?.retentionDefaults ?? {}) as { retefuenteBp?: number; reteivaBp?: number; reteicaPerMilThousandths?: number };
    const retentions = body.retentions ?? (customer.personType === 'JURIDICA' && !customer.finalConsumer ? defaults : undefined);
    const year = Number(bogotaToday().slice(0, 4));
    const params = await this.settings.paramsFor(year);
    if (retentions && Object.values(retentions).some((v) => v)) {
      if (!params) warnings.push(`No hay parámetros tributarios para ${year}: las retenciones se calculan sin base mínima.`);
      else if (!params.verified) warnings.push(`Los parámetros tributarios de ${year} (UVT y bases de retención) no están verificados: las retenciones son informativas.`);
    }
    let calc;
    try {
      calc = computeInvoice(inputs, { retentions, params: params ?? undefined });
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
    if (orderTotal !== null && calc.payable !== orderTotal) {
      warnings.push(`El total facturado no coincide con el total de los pedidos (diferencia de ${(calc.payable - orderTotal) / 100} pesos).`);
    }
    if (regime === 'NO_RESPONSABLE_IVA' && calc.ivaTotal > 0) warnings.push('Tu régimen es no responsable de IVA pero hay productos con IVA: revisa el tratamiento tributario.');
    if (body.paymentMeans === 'CREDIT' && body.dueDate && body.dueDate < bogotaToday()) throw new BadRequestException('La fecha de vencimiento no puede ser anterior a hoy');

    const totals = {
      lineExtension: calc.lineExtension,
      taxExclusive: calc.taxExclusive,
      taxInclusive: calc.taxInclusive,
      taxTotal: calc.taxTotal,
      ivaTotal: calc.ivaTotal,
      incTotal: calc.incTotal,
      payable: calc.payable,
      withholdingTotal: calc.withholdingTotal,
      netAfterWithholdings: calc.netAfterWithholdings,
    };
    return {
      customerId,
      customer,
      seller,
      lines: calc.lines,
      taxSubtotals: calc.taxSubtotals,
      withholdings: calc.withholdings,
      totals,
      ...totals,
      orderTotal,
      paymentMeans: body.paymentMeans,
      dueDate: body.dueDate ?? null,
      notes: body.notes ?? null,
      orderIds,
      warnings,
    };
  }

  async preview(body: unknown) {
    await this.settings.assertPlan();
    const dto = invoiceRequestSchema.parse(body);
    const profile = await this.settings.profile();
    const b = await this.build(dto, profile);
    const issues = this.settings.readinessIssues(profile, await this.prisma.db.numberingResolution.findMany({ where: { active: true } }));
    return { ...b, ready: issues.length === 0, readinessIssues: issues };
  }

  // ───────────── Numeración sin huecos ─────────────

  /**
   * Toma el siguiente consecutivo de la numeración ACTIVA con bloqueo de fila (SELECT … FOR UPDATE)
   * dentro de la transacción de emisión: dos emisiones concurrentes nunca obtienen el mismo número
   * y, como el documento se crea en la misma transacción, no quedan huecos.
   */
  async nextNumber(tx: Tx, type: EDocumentType) {
    const merchantId = requireMerchantId();
    const rows = await tx.$queryRaw<Array<{ id: string; resolutionNumber: string; prefix: string; rangeFrom: number; rangeTo: number; nextNumber: number; validFrom: Date; validTo: Date; technicalKeyEnc: string | null; internal: boolean }>>`
      SELECT id, "resolutionNumber", prefix, "rangeFrom", "rangeTo", "nextNumber", "validFrom", "validTo", "technicalKeyEnc", internal
      FROM "NumberingResolution" WHERE "merchantId" = ${merchantId}::uuid AND "documentType" = ${type} AND active = true
      FOR UPDATE`;
    const r = rows[0];
    if (!r) conflict('No hay una resolución de numeración activa para este tipo de documento', 'NO_ACTIVE_RESOLUTION');
    const today = bogotaToday();
    if (dateOnly(r.validTo) < today) conflict(`La resolución de numeración ${r.resolutionNumber} venció el ${dateOnly(r.validTo)}. Registra una nueva resolución.`, 'RESOLUTION_EXPIRED');
    if (dateOnly(r.validFrom) > today) conflict(`La resolución de numeración ${r.resolutionNumber} aún no está vigente.`, 'RESOLUTION_NOT_YET_VALID');
    if (r.nextNumber > r.rangeTo) conflict(`La resolución ${r.resolutionNumber} agotó su rango (${r.rangeFrom}–${r.rangeTo}). Solicita una nueva numeración a la DIAN.`, 'RANGE_EXHAUSTED');
    await tx.$executeRaw`UPDATE "NumberingResolution" SET "nextNumber" = "nextNumber" + 1, "updatedAt" = now() WHERE id = ${r.id}::uuid`;
    const snapshot: ResolutionSnapshot = { resolutionNumber: r.resolutionNumber, prefix: r.prefix, rangeFrom: r.rangeFrom, rangeTo: r.rangeTo, validFrom: dateOnly(r.validFrom), validTo: dateOnly(r.validTo), internal: r.internal };
    return { resolutionId: r.id, number: r.nextNumber, prefix: r.prefix, fullNumber: `${r.prefix}${r.nextNumber}`, snapshot };
  }

  private async assertReady(profile: FiscalProfile | null) {
    const issues = this.settings.readinessIssues(profile, await this.prisma.db.numberingResolution.findMany({ where: { active: true } }));
    if (issues.length) throw new ConflictException({ message: issues, code: 'EINVOICING_NOT_READY' });
  }

  retainUntil(profile: FiscalProfile | null, issue: Date) {
    const d = new Date(issue);
    d.setUTCFullYear(d.getUTCFullYear() + (profile?.retentionYears ?? 10));
    return d;
  }

  async byIdempotency(key: string) {
    return this.prisma.db.electronicDocument.findFirst({ where: { idempotencyKey: key } });
  }

  isUniqueViolation(e: unknown) {
    return e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';
  }

  // ───────────── Emisión de factura ─────────────

  async emit(body: unknown, idempotencyKey: string | undefined) {
    await this.settings.assertPlan();
    if (!idempotencyKey || !IDEMPOTENCY_KEY.test(idempotencyKey)) throw new BadRequestException('Falta el encabezado Idempotency-Key (16 a 64 caracteres)');
    const key = `inv:${idempotencyKey}`;
    const prev = await this.byIdempotency(key);
    if (prev) return { ...(await this.detail(prev.id)), replayed: true };
    const dto = invoiceRequestSchema.parse(body);
    const profile = await this.settings.profile();
    await this.assertReady(profile);
    const b = await this.build(dto, profile);
    if (!b.seller) conflict('Completa los datos fiscales del comercio', 'EINVOICING_NOT_READY');
    let doc: ElectronicDocument;
    try {
      doc = await this.prisma.tx(
        async (tx) => {
          if (b.orderIds.length) {
            // Bloqueo de los pedidos: dos facturas simultáneas del mismo pedido no pueden pasar.
            await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ANY(${b.orderIds}::uuid[]) FOR UPDATE`;
            const dup = await tx.electronicDocument.findFirst({ where: { type: { in: ['INVOICE', 'POS'] }, status: { in: LIVE_STATUSES }, orderIds: { hasSome: b.orderIds } }, select: { fullNumber: true } });
            if (dup) conflict(`Ya existe la factura ${dup.fullNumber} para este pedido`, 'ORDER_ALREADY_INVOICED');
          }
          const num = await this.nextNumber(tx, 'INVOICE');
          const issueDate = new Date();
          const created = await tx.electronicDocument.create({
            data: {
              type: 'INVOICE',
              status: 'QUEUED',
              environment: profile?.environment ?? 'HABILITACION',
              prefix: num.prefix,
              number: num.number,
              fullNumber: num.fullNumber,
              resolutionId: num.resolutionId,
              resolution: num.snapshot as never,
              issueDate,
              dueDate: b.dueDate ? new Date(`${b.dueDate}T12:00:00-05:00`) : null,
              customerId: b.customerId,
              customer: b.customer as never,
              seller: b.seller as never,
              lines: b.lines as never,
              taxSubtotals: b.taxSubtotals as never,
              withholdings: b.withholdings as never,
              lineExtension: BigInt(b.lineExtension),
              taxExclusive: BigInt(b.taxExclusive),
              taxTotal: BigInt(b.taxTotal),
              ivaTotal: BigInt(b.ivaTotal),
              incTotal: BigInt(b.incTotal),
              payable: BigInt(b.payable),
              withholdingTotal: BigInt(b.withholdingTotal),
              paymentMeans: b.paymentMeans,
              notes: b.notes,
              orderIds: b.orderIds,
              providerName: this.settings.providers.for(profile).name,
              retainUntil: this.retainUntil(profile, issueDate),
              idempotencyKey: key,
              createdById: ctx().userId ?? null,
            } as never,
          });
          await this.event(tx, created.id, null, 'QUEUED', 'USER', null, `Factura ${num.fullNumber} emitida y en cola para el proveedor`);
          await this.audit.log('einvoicing.invoice.emit', 'ElectronicDocument', created.id, null, { fullNumber: num.fullNumber, payable: b.payable, orderIds: b.orderIds, customerId: b.customerId }, tx);
          return created;
        },
        { timeout: 30_000, maxWait: 20_000 },
      );
    } catch (e) {
      if (this.isUniqueViolation(e)) {
        const again = await this.byIdempotency(key);
        if (again) return { ...(await this.detail(again.id)), replayed: true };
      }
      throw e;
    }
    await this.enqueueSend(doc.id);
    return { ...(await this.detail(doc.id)), warnings: b.warnings, replayed: false };
  }

  async enqueueSend(documentId: string, delay = 0) {
    await this.queues.add(QUEUES.einvoicing, 'send', { merchantId: requireMerchantId(), documentId }, { attempts: MAX_SEND_ATTEMPTS, backoff: { type: 'exponential', delay: 15_000 }, delay, jobId: `send-${documentId}-${Date.now()}` });
  }

  // ───────────── Punto de venta: documento equivalente POS y factura de mostrador ─────────────

  /**
   * ¿El comercio puede emitir este tipo de documento desde el POS? `enabled` = tiene facturación
   * electrónica en el plan y un perfil fiscal; `issues` = lo que falta para emitir (resolución, etc.).
   */
  async posReadiness(type: 'POS' | 'INVOICE') {
    if (!(await this.settings.hasPlan())) return { enabled: false, ready: false, issues: ['Tu plan no incluye facturación electrónica.'] };
    const profile = await this.settings.profile();
    const resolutions = await this.prisma.db.numberingResolution.findMany({ where: { active: true } });
    const issues = this.settings.posReadinessIssues(profile, resolutions, type);
    return { enabled: !!this.settings.sellerParty(profile), ready: issues.length === 0, issues };
  }

  /**
   * Prepara (fuera de la transacción de la venta) el cálculo y las partes del documento. El
   * documento POS va a consumidor final; la factura usa los datos fiscales del cliente.
   */
  async preparePosDocument(p: { type: 'POS' | 'INVOICE'; customerId: string | null; lines: InvoiceLineInput[] }) {
    const warnings: string[] = [];
    const profile = await this.settings.profile();
    const seller = this.settings.sellerParty(profile);
    if (!seller) conflict('Completa los datos fiscales del comercio', 'EINVOICING_NOT_READY');
    let customer: PartySnapshot = finalConsumer(null);
    if (p.type === 'INVOICE') {
      const party = p.customerId ? await this.settings.customerParty(p.customerId) : null;
      if (party) customer = party;
      else warnings.push('El cliente no tiene datos fiscales registrados: la factura se emite a consumidor final (222222222222).');
      if (customer.idType === 'NIT' && !customer.email) warnings.push('La DIAN exige el correo del adquiriente con NIT: sin correo el documento será rechazado.');
    }
    let calc;
    try {
      calc = computeInvoice(p.lines);
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
    return { profile, seller: seller!, customer, calc, warnings };
  }

  /**
   * Crea el documento DENTRO de la transacción de la venta (numeración con bloqueo de fila, sin
   * huecos). En contingencia (venta offline) la fecha de emisión es la de la venta.
   */
  async insertPosDocument(
    tx: Tx,
    prep: Awaited<ReturnType<EInvoicingService['preparePosDocument']>>,
    p: { type: 'POS' | 'INVOICE'; orderId: string; customerId: string | null; issueDate: Date; contingency: boolean; idempotencyKey: string; paymentMeans: string; notes?: string | null },
  ) {
    const num = await this.nextNumber(tx, p.type);
    const { calc, profile } = prep;
    const created = await tx.electronicDocument.create({
      data: {
        type: p.type,
        status: 'QUEUED',
        environment: profile?.environment ?? 'HABILITACION',
        prefix: num.prefix,
        number: num.number,
        fullNumber: num.fullNumber,
        resolutionId: num.resolutionId,
        resolution: num.snapshot as never,
        issueDate: p.issueDate,
        customerId: p.type === 'INVOICE' ? p.customerId : null,
        customer: prep.customer as never,
        seller: prep.seller as never,
        lines: calc.lines as never,
        taxSubtotals: calc.taxSubtotals as never,
        withholdings: [] as never,
        lineExtension: BigInt(calc.lineExtension),
        taxExclusive: BigInt(calc.taxExclusive),
        taxTotal: BigInt(calc.taxTotal),
        ivaTotal: BigInt(calc.ivaTotal),
        incTotal: BigInt(calc.incTotal),
        payable: BigInt(calc.payable),
        withholdingTotal: BigInt(0),
        paymentMeans: p.paymentMeans,
        notes: p.notes ?? null,
        orderIds: [p.orderId],
        contingency: p.contingency,
        providerName: this.settings.providers.for(profile).name,
        retainUntil: this.retainUntil(profile, p.issueDate),
        idempotencyKey: p.idempotencyKey,
        createdById: ctx().userId ?? null,
      } as never,
    });
    const label = p.type === 'POS' ? 'Documento equivalente POS' : 'Factura';
    await this.event(tx, created.id, null, 'QUEUED', 'USER', p.contingency ? 'CONTINGENCIA' : null, `${label} ${num.fullNumber} emitido desde el punto de venta${p.contingency ? ' en contingencia (venta sin conexión)' : ''}`);
    await this.audit.log(`einvoicing.pos.emit`, 'ElectronicDocument', created.id, null, { type: p.type, fullNumber: num.fullNumber, payable: calc.payable, orderId: p.orderId, contingency: p.contingency }, tx);
    return created;
  }

  /** Vista mínima para el POS (tirilla y respuesta de la venta). */
  async posDocumentView(id: string | null) {
    if (!id) return null;
    const d = await this.prisma.db.electronicDocument.findFirst({ where: { id } });
    if (!d) return null;
    return {
      id: d.id,
      type: d.type,
      typeLabel: DOCUMENT_TYPES[d.type as EDocumentType]?.label ?? d.type,
      status: d.status,
      statusLabel: EDOC_STATUS_LABELS[d.status as EDocStatus] ?? d.status,
      fullNumber: d.fullNumber,
      cufe: d.cufe,
      qrData: d.qrData,
      contingency: d.contingency,
      environment: d.environment,
      issueDate: d.issueDate,
      resolution: d.resolution as unknown as ResolutionSnapshot | null,
      customer: { name: (d.customer as unknown as PartySnapshot).name, idType: (d.customer as unknown as PartySnapshot).idType, idNumber: (d.customer as unknown as PartySnapshot).idNumber },
      lastErrorMessage: d.lastErrorMessage,
    };
  }

  /** Estado actual del documento (para la anulación de una venta POS). */
  async documentStatus(id: string) {
    const d = await this.prisma.db.electronicDocument.findFirst({ where: { id }, select: { id: true, status: true, type: true, fullNumber: true } });
    if (!d) throw new NotFoundException('Documento no encontrado');
    return d;
  }

  // ───────────── Consulta ─────────────

  async list(query: unknown) {
    const q = listQuerySchema.parse(query ?? {});
    const where: Prisma.ElectronicDocumentWhereInput = {
      // El documento soporte (compras) tiene su propia lista: solo aparece aquí si se filtra por su tipo.
      ...(q.type ? { type: q.type } : { type: { notIn: [...SUPPORT_DOCUMENT_TYPES] } }),
      ...(q.status ? { status: q.status } : {}),
      ...(q.customerId ? { customerId: q.customerId } : {}),
      ...(q.from || q.to ? { issueDate: { ...(q.from ? { gte: new Date(`${q.from}T00:00:00-05:00`) } : {}), ...(q.to ? { lte: new Date(`${q.to}T23:59:59.999-05:00`) } : {}) } } : {}),
      ...(q.q ? { OR: [{ fullNumber: { contains: q.q.toUpperCase() } }, { customer: { path: ['name'], string_contains: q.q } }, { customer: { path: ['idNumber'], string_contains: q.q } }] } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.db.electronicDocument.findMany({ where, orderBy: [{ issueDate: 'desc' }, { createdAt: 'desc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      this.prisma.db.electronicDocument.count({ where }),
    ]);
    const items = rows.map((d) => {
      const v = this.view(d);
      return {
        id: v.id,
        type: v.type,
        typeLabel: v.typeLabel,
        status: v.status,
        statusLabel: v.statusLabel,
        fullNumber: v.fullNumber,
        issueDate: v.issueDate,
        issuedAt: v.issueDate,
        createdAt: v.createdAt,
        customerName: v.customer.name,
        customer: { name: v.customer.name, idType: v.customer.idType, idNumber: v.customer.idNumber, finalConsumer: !!v.customer.finalConsumer },
        customerId: v.customerId,
        payable: v.payable,
        ivaTotal: v.ivaTotal,
        incTotal: v.incTotal,
        orderIds: v.orderIds,
        relatedDocumentId: v.relatedDocumentId,
        cufe: v.cufe,
        lastErrorCode: v.lastErrorCode,
        lastErrorMessage: v.lastErrorMessage,
      };
    });
    return { items, total, page: q.page, pageSize: q.pageSize, pages: Math.max(1, Math.ceil(total / q.pageSize)) };
  }

  private async find(id: string) {
    const d = await this.prisma.db.electronicDocument.findFirst({ where: { id } });
    if (!d) throw new NotFoundException('Documento no encontrado');
    return d;
  }

  /** Saldo de una factura: total + notas débito − notas crédito (las notas vigentes reservan saldo). */
  balanceOf(inv: ElectronicDocument, notes: ElectronicDocument[]) {
    const live = notes.filter((x) => LIVE_STATUSES.includes(x.status));
    const credited = live.filter((x) => x.type === 'CREDIT_NOTE' || x.type === 'SUPPORT_ADJUSTMENT_NOTE').reduce((s, x) => s + n(x.payable), 0);
    const debited = live.filter((x) => x.type === 'DEBIT_NOTE').reduce((s, x) => s + n(x.payable), 0);
    return { credited, debited, balance: n(inv.payable) + debited - credited };
  }

  async detail(id: string) {
    const d = await this.find(id);
    const [events, notes, related] = await Promise.all([
      this.prisma.db.electronicDocumentEvent.findMany({ where: { documentId: id }, orderBy: { createdAt: 'asc' } }),
      this.prisma.db.electronicDocument.findMany({ where: { relatedDocumentId: id }, orderBy: { createdAt: 'asc' } }),
      d.relatedDocumentId ? this.prisma.db.electronicDocument.findFirst({ where: { id: d.relatedDocumentId } }) : Promise.resolve(null),
    ]);
    const bal = d.type === 'INVOICE' || d.type === 'POS' || d.type === 'SUPPORT_DOCUMENT' ? this.balanceOf(d, notes) : null;
    const credited = new Map<number, number>();
    for (const nt of notes.filter((x) => (x.type === 'CREDIT_NOTE' || x.type === 'SUPPORT_ADJUSTMENT_NOTE') && LIVE_STATUSES.includes(x.status))) {
      for (const l of nt.lines as unknown as Line[]) if (l.sourceLineNumber) credited.set(l.sourceLineNumber, (credited.get(l.sourceLineNumber) ?? 0) + l.quantity);
    }
    const v = this.view(d);
    return {
      ...v,
      lines: v.lines.map((l) => ({ ...l, creditedQuantity: credited.get(l.lineNumber) ?? 0 })),
      reference: related ? { id: related.id, fullNumber: related.fullNumber } : null,
      events: events.map((e) => ({ id: e.id, status: e.toStatus, fromStatus: e.fromStatus, toStatus: e.toStatus, source: e.source, code: e.code, message: e.message, createdAt: e.createdAt })),
      relatedNotes: notes.map((x) => ({ id: x.id, type: x.type, status: x.status, fullNumber: x.fullNumber, payable: n(x.payable), reasonCode: x.reasonCode, reasonDescription: x.reasonDescription, issueDate: x.issueDate })),
      relatedInvoice: related ? { id: related.id, fullNumber: related.fullNumber, status: related.status, cufe: related.cufe } : null,
      balance: bal?.balance ?? null,
      creditedTotal: bal?.credited ?? 0,
      debitedTotal: bal?.debited ?? 0,
    };
  }

  /** Los documentos emitidos no se editan nunca: correcciones solo con notas. */
  rejectEdit(): never {
    throw new ConflictException({ message: 'Los documentos electrónicos emitidos no se pueden modificar ni eliminar. Usa una nota crédito o débito.', code: 'DOCUMENT_IMMUTABLE' });
  }

  // ───────────── Reintento ─────────────

  async retry(id: string) {
    await this.settings.assertPlan();
    const d = await this.find(id);
    if (d.status === 'REJECTED') {
      // La DIAN no validó el documento: se reenvía con el MISMO número. Solo se puede corregir el
      // adquiriente (datos fiscales actualizados del cliente); líneas y totales son inmutables.
      let customer = d.customer as unknown as PartySnapshot;
      if (d.customerId && !customer.finalConsumer && d.type === 'INVOICE') {
        const party = await this.settings.customerParty(d.customerId);
        if (party) customer = party;
      } else if (d.relatedDocumentId) {
        const inv = await this.prisma.db.electronicDocument.findFirst({ where: { id: d.relatedDocumentId } });
        if (inv) customer = inv.customer as unknown as PartySnapshot;
      }
      const c = await this.prisma.db.electronicDocument.updateMany({
        where: { id, status: 'REJECTED' },
        data: { status: 'QUEUED', customer: customer as never, lastErrorCode: null, lastErrorMessage: null, errors: Prisma.DbNull },
      });
      if (c.count !== 1) conflict('El documento cambió de estado. Recarga e intenta de nuevo.', 'STATE_CHANGED');
      await this.event(null, id, 'REJECTED', 'QUEUED', 'USER', null, 'Reenvío del documento rechazado con el mismo número', d.type);
    } else if (d.status === 'QUEUED' && d.lastErrorCode) {
      await this.prisma.db.electronicDocument.update({ where: { id }, data: { lastErrorMessage: 'Reintento manual en cola' } });
      await this.event(null, id, 'QUEUED', 'QUEUED', 'USER', d.lastErrorCode, 'Reintento manual', d.type);
    } else {
      conflict('Solo se reintentan documentos rechazados o con falla del proveedor', 'NOT_RETRYABLE');
    }
    await this.audit.log('einvoicing.retry', 'ElectronicDocument', id, { status: d.status, lastErrorCode: d.lastErrorCode }, { status: 'QUEUED' });
    await this.enqueueSend(id);
    return this.detail(id);
  }

  // ───────────── Notas crédito y débito ─────────────

  private async lockedInvoice(tx: Tx, id: string) {
    await tx.$queryRaw`SELECT id FROM "ElectronicDocument" WHERE id = ${id}::uuid FOR UPDATE`;
    const inv = await tx.electronicDocument.findFirst({ where: { id } });
    if (!inv || !['INVOICE', 'POS'].includes(inv.type)) throw new NotFoundException('Factura no encontrada');
    if (inv.status !== 'ACCEPTED') conflict(inv.status === 'VOIDED' ? 'La factura ya fue anulada con una nota crédito' : 'Solo se pueden hacer notas sobre facturas aceptadas por la DIAN', 'INVOICE_NOT_ACCEPTED');
    const notes = await tx.electronicDocument.findMany({ where: { relatedDocumentId: id } });
    return { inv, notes };
  }

  async creditNote(invoiceId: string, body: unknown, idempotencyKey?: string) {
    await this.settings.assertPlan();
    const dto = creditNoteSchema.parse(body);
    const key = idempotencyKey && IDEMPOTENCY_KEY.test(idempotencyKey) ? `nc:${idempotencyKey}` : `nc:${randomUUID()}`;
    const prev = await this.byIdempotency(key);
    if (prev) return { ...(await this.detail(prev.id)), replayed: true };
    await this.settings.ensureNoteNumbering('CREDIT_NOTE');
    const profile = await this.settings.profile();
    const doc = await this.prisma.tx(
      async (tx) => {
        const { inv, notes } = await this.lockedInvoice(tx, invoiceId);
        const lines = inv.lines as unknown as Line[];
        // Cantidades ya acreditadas por línea de la factura.
        const creditedQty = new Map<number, number>();
        for (const nt of notes.filter((x) => x.type === 'CREDIT_NOTE' && LIVE_STATUSES.includes(x.status))) {
          for (const l of nt.lines as unknown as Line[]) if (l.sourceLineNumber) creditedQty.set(l.sourceLineNumber, (creditedQty.get(l.sourceLineNumber) ?? 0) + l.quantity);
        }
        const requested = dto.full
          ? lines.map((l) => ({ lineNumber: l.lineNumber, quantity: l.quantity - (creditedQty.get(l.lineNumber) ?? 0) })).filter((x) => x.quantity > 0)
          : dto.lines!;
        if (!requested.length) conflict('La factura ya fue acreditada por completo', 'NOTHING_TO_CREDIT');
        const seen = new Set<number>();
        const inputs: Array<InvoiceLineInput & { sourceLineNumber: number }> = requested.map((r) => {
          const src = lines.find((l) => l.lineNumber === r.lineNumber);
          if (!src) throw new BadRequestException(`La línea ${r.lineNumber} no existe en la factura`);
          if (seen.has(r.lineNumber)) throw new BadRequestException(`La línea ${r.lineNumber} está repetida`);
          seen.add(r.lineNumber);
          const left = src.quantity - (creditedQty.get(r.lineNumber) ?? 0);
          if (r.quantity > left) throw new BadRequestException(`Línea ${r.lineNumber}: solo quedan ${left} unidades por acreditar`);
          const discount = src.discountGross ? Math.round((src.discountGross * r.quantity) / src.quantity) : undefined;
          return { description: src.description, quantity: r.quantity, unitPriceGross: src.unitPriceGross, discountGross: discount, taxCode: src.taxCode, sku: src.sku, sourceLineNumber: src.lineNumber };
        });
        const calc = computeInvoice(inputs);
        const bal = this.balanceOf(inv, notes);
        if (calc.payable > bal.balance) conflict(`La nota crédito (${calc.payable / 100}) supera el saldo de la factura (${bal.balance / 100})`, 'EXCEEDS_BALANCE');
        const remainingAfter = lines.every((l) => l.quantity - (creditedQty.get(l.lineNumber) ?? 0) - (requested.find((r) => r.lineNumber === l.lineNumber)?.quantity ?? 0) === 0);
        const resultLines: Line[] = calc.lines.map((l, i) => ({ ...l, sourceLineNumber: inputs[i]!.sourceLineNumber }));
        return this.createNote(tx, 'CREDIT_NOTE', inv, profile, {
          key,
          reasonCode: dto.reason,
          reasonDescription: `${CREDIT_NOTE_REASONS[dto.reason]}: ${dto.description}`,
          lines: resultLines,
          calc,
          fullCredit: remainingAfter,
        });
      },
      { timeout: 30_000, maxWait: 20_000 },
    );
    await this.enqueueSend(doc.id);
    return { ...(await this.detail(doc.id)), replayed: false };
  }

  async debitNote(invoiceId: string, body: unknown, idempotencyKey?: string) {
    await this.settings.assertPlan();
    const dto = debitNoteSchema.parse(body);
    const key = idempotencyKey && IDEMPOTENCY_KEY.test(idempotencyKey) ? `nd:${idempotencyKey}` : `nd:${randomUUID()}`;
    const prev = await this.byIdempotency(key);
    if (prev) return { ...(await this.detail(prev.id)), replayed: true };
    await this.settings.ensureNoteNumbering('DEBIT_NOTE');
    const profile = await this.settings.profile();
    let calc;
    try {
      calc = computeInvoice(dto.lines);
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
    const doc = await this.prisma.tx(
      async (tx) => {
        const { inv } = await this.lockedInvoice(tx, invoiceId);
        return this.createNote(tx, 'DEBIT_NOTE', inv, profile, { key, reasonCode: dto.reason, reasonDescription: `${DEBIT_NOTE_REASONS[dto.reason]}: ${dto.description}`, lines: calc.lines, calc, fullCredit: false });
      },
      { timeout: 30_000, maxWait: 20_000 },
    );
    await this.enqueueSend(doc.id);
    return { ...(await this.detail(doc.id)), replayed: false };
  }

  async createNote(
    tx: Tx,
    type: 'CREDIT_NOTE' | 'DEBIT_NOTE' | 'SUPPORT_ADJUSTMENT_NOTE',
    inv: ElectronicDocument,
    profile: FiscalProfile | null,
    p: { key: string; reasonCode: string; reasonDescription: string; lines: Line[]; calc: ReturnType<typeof computeInvoice>; fullCredit: boolean },
  ) {
    const num = await this.nextNumber(tx, type);
    const issueDate = new Date();
    const created = await tx.electronicDocument.create({
      data: {
        type,
        status: 'QUEUED',
        environment: inv.environment,
        prefix: num.prefix,
        number: num.number,
        fullNumber: num.fullNumber,
        resolutionId: num.resolutionId,
        resolution: num.snapshot as never,
        issueDate,
        customerId: inv.customerId,
        customer: inv.customer as unknown as never,
        seller: inv.seller as unknown as never,
        lines: p.lines as never,
        taxSubtotals: p.calc.taxSubtotals as never,
        withholdings: [] as never,
        lineExtension: BigInt(p.calc.lineExtension),
        taxExclusive: BigInt(p.calc.taxExclusive),
        taxTotal: BigInt(p.calc.taxTotal),
        ivaTotal: BigInt(p.calc.ivaTotal),
        incTotal: BigInt(p.calc.incTotal),
        payable: BigInt(p.calc.payable),
        withholdingTotal: BigInt(0),
        paymentMeans: inv.paymentMeans,
        orderIds: inv.orderIds,
        relatedDocumentId: inv.id,
        reasonCode: p.reasonCode,
        reasonDescription: p.reasonDescription.slice(0, 600),
        fullCredit: p.fullCredit,
        providerName: this.settings.providers.for(profile).name,
        retainUntil: this.retainUntil(profile, issueDate),
        idempotencyKey: p.key,
        createdById: ctx().userId ?? null,
      } as never,
    });
    const label = type === 'CREDIT_NOTE' ? 'Nota crédito' : type === 'DEBIT_NOTE' ? 'Nota débito' : 'Nota de ajuste';
    const target = type === 'SUPPORT_ADJUSTMENT_NOTE' ? 'el documento soporte' : 'la factura';
    await this.event(tx, created.id, null, 'QUEUED', 'USER', p.reasonCode, `${label} ${num.fullNumber} sobre ${target} ${inv.fullNumber}`, type);
    await this.event(tx, inv.id, inv.status, inv.status, 'USER', p.reasonCode, `${label} ${num.fullNumber} emitida por ${p.calc.payable / 100} pesos`, inv.type);
    await this.audit.log(`einvoicing.${type === 'CREDIT_NOTE' ? 'credit' : type === 'DEBIT_NOTE' ? 'debit' : 'support_adjustment'}_note`, 'ElectronicDocument', created.id, null, { invoice: inv.fullNumber, fullNumber: num.fullNumber, payable: p.calc.payable, reason: p.reasonCode, full: p.fullCredit }, tx);
    return created;
  }

  // ───────────── Worker: envío al proveedor ─────────────

  /** Procesa el envío de un documento en cola. Lanza ProviderUnavailableError para que BullMQ reintente. */
  async processSend(merchantId: string, documentId: string, job?: { attemptsMade: number; maxAttempts: number }) {
    return runAsMerchant(merchantId, async () => {
      const d = await this.prisma.db.electronicDocument.findFirst({ where: { id: documentId } });
      if (!d || d.status !== 'QUEUED') return { skipped: true };
      const profile = await this.settings.profile();
      const provider = this.settings.providers.for(profile);
      const resolution = d.resolutionId ? await this.prisma.db.numberingResolution.findFirst({ where: { id: d.resolutionId }, select: { technicalKeyEnc: true } }) : null;
      const related = d.relatedDocumentId ? await this.prisma.db.electronicDocument.findFirst({ where: { id: d.relatedDocumentId } }) : null;
      const attempt = d.attempts + 1;
      await this.prisma.db.electronicDocument.update({ where: { id: d.id }, data: { attempts: attempt } });
      try {
        const r = await provider.send(this.toUbl(d, related), this.settings.providerContext(profile, resolution?.technicalKeyEnc ?? null, attempt));
        const year = (d.issueDate ?? d.createdAt).getUTCFullYear();
        const xmlKey = `m/${merchantId}/einvoices/${year}/${d.id}.xml`;
        await this.delivery.storeXml(xmlKey, r.xml);
        const c = await this.prisma.db.electronicDocument.updateMany({
          where: { id: d.id, status: 'QUEUED' },
          data: { status: 'SENT', sentAt: new Date(), cufe: r.documentKey, qrData: r.qrData, providerTrackingId: r.trackingId, providerName: provider.name, xmlKey, pdfKey: null, lastErrorCode: null, lastErrorMessage: null },
        });
        if (c.count !== 1) return { skipped: true };
        await this.event(null, d.id, 'QUEUED', 'SENT', 'WORKER', null, `Enviado a ${provider.name} (seguimiento ${r.trackingId})`, d.type);
        if (r.status !== 'PENDING') await this.applyResult(d.id, r.status, r.errors, 'WORKER');
        return { sent: true, trackingId: r.trackingId };
      } catch (e) {
        if (e instanceof ProviderUnavailableError) {
          const last = !!job && job.attemptsMade + 1 >= job.maxAttempts;
          const msg = last
            ? 'Contingencia: el proveedor tecnológico no respondió tras varios intentos. El documento sigue en cola; reintenta cuando el servicio se restablezca.'
            : 'El proveedor tecnológico no está disponible. El documento sigue en cola y se reintentará automáticamente.';
          await this.prisma.db.electronicDocument.update({ where: { id: d.id }, data: { lastErrorCode: 'PROVIDER_UNAVAILABLE', lastErrorMessage: msg } });
          await this.event(null, d.id, 'QUEUED', 'QUEUED', 'WORKER', 'PROVIDER_UNAVAILABLE', msg, d.type);
          if (last || attempt >= 3) await this.alerts.raise('einvoicing.provider_unavailable', last ? 'HIGH' : 'MEDIUM', { documentId: d.id, fullNumber: d.fullNumber, attempt }, merchantId);
          throw e;
        }
        if (e instanceof ProviderConfigError) {
          await this.prisma.db.electronicDocument.update({ where: { id: d.id }, data: { lastErrorCode: 'PROVIDER_NOT_CONFIGURED', lastErrorMessage: e.message } });
          await this.event(null, d.id, 'QUEUED', 'QUEUED', 'WORKER', 'PROVIDER_NOT_CONFIGURED', e.message, d.type);
          await this.alerts.raise('einvoicing.provider_config', 'HIGH', { documentId: d.id }, merchantId);
          return { configError: true };
        }
        throw e;
      }
    });
  }

  // ───────────── Acuse de la DIAN (webhook) ─────────────

  /** Webhook del proveedor: firma HMAC + ventana anti-replay + idempotencia por id de evento. */
  async handleWebhook(rawBody: Buffer | undefined, headers: Record<string, string | string[] | undefined>) {
    if (!rawBody || !rawBody.length || rawBody.length > 256 * 1024) throw new BadRequestException('Cuerpo inválido');
    const secret = env().EINVOICING_WEBHOOK_SECRET;
    if (env().NODE_ENV === 'production' && secret === DEV_EINVOICING_SECRET) {
      this.logger.error('EINVOICING_WEBHOOK_SECRET no está configurado: se rechazan los webhooks de facturación');
      throw new UnauthorizedException('Webhook no configurado');
    }
    const v = this.settings.providers.simulated.verifyWebhook(rawBody, headers, secret);
    if (!v.valid) {
      if (v.reason === 'MALFORMED') throw new BadRequestException('Evento inválido');
      throw new UnauthorizedException(v.reason === 'STALE' ? 'Evento fuera de la ventana permitida' : 'Firma inválida');
    }
    const e = v.event;
    try {
      await this.prisma.system.webhookEvent.create({ data: { provider: 'einvoicing', externalId: e.eventId } });
    } catch (err) {
      if (this.isUniqueViolation(err)) return { received: true, duplicate: true };
      throw err;
    }
    try {
      const r = await this.applyEvent(e);
      await this.prisma.system.webhookEvent.update({ where: { provider_externalId: { provider: 'einvoicing', externalId: e.eventId } }, data: { processedAt: new Date() } });
      return { received: true, ...r };
    } catch (err) {
      // Se libera el id para que el proveedor pueda reintentar el evento.
      await this.prisma.system.webhookEvent.delete({ where: { provider_externalId: { provider: 'einvoicing', externalId: e.eventId } } }).catch(() => undefined);
      throw err;
    }
  }

  private async applyEvent(e: ProviderWebhookEvent) {
    const ref = await this.prisma.system.electronicDocument.findUnique({ where: { providerTrackingId: e.trackingId }, select: { id: true, merchantId: true } });
    if (!ref) throw new NotFoundException('Documento no encontrado para el evento');
    return runAsMerchant(ref.merchantId, () => this.applyResult(ref.id, e.status, e.errors, 'WEBHOOK'));
  }

  private async applyResult(documentId: string, status: 'ACCEPTED' | 'REJECTED', errors: Array<{ code: string; message: string }>, source: 'WEBHOOK' | 'WORKER' | 'SYSTEM') {
    const d = await this.find(documentId);
    if (d.status !== 'SENT') return { status: d.status, ignored: true };
    if (status === 'ACCEPTED') {
      const c = await this.prisma.db.electronicDocument.updateMany({ where: { id: d.id, status: 'SENT' }, data: { status: 'ACCEPTED', acceptedAt: new Date(), lastErrorCode: null, lastErrorMessage: null, errors: Prisma.DbNull } });
      if (c.count !== 1) return { status: d.status, ignored: true };
      await this.event(null, d.id, 'SENT', 'ACCEPTED', source, null, 'Documento validado por la DIAN', d.type);
      if ((d.type === 'CREDIT_NOTE' || d.type === 'SUPPORT_ADJUSTMENT_NOTE') && d.fullCredit && d.relatedDocumentId) {
        const v = await this.prisma.db.electronicDocument.updateMany({ where: { id: d.relatedDocumentId, status: 'ACCEPTED' }, data: { status: 'VOIDED', voidedAt: new Date() } });
        if (v.count) {
          await this.event(null, d.relatedDocumentId, 'ACCEPTED', 'VOIDED', source, d.reasonCode, `Anulado por la ${d.type === 'CREDIT_NOTE' ? 'nota crédito' : 'nota de ajuste'} ${d.fullNumber}`, d.type);
          await this.audit.log('einvoicing.invoice.voided', 'ElectronicDocument', d.relatedDocumentId, { status: 'ACCEPTED' }, { status: 'VOIDED', creditNote: d.fullNumber });
        }
      }
      // Representación gráfica y entrega automática al adquiriente (sin bloquear el acuse).
      try {
        await this.delivery.ensurePdf(d.id);
        const fresh = await this.find(d.id);
        const email = (fresh.customer as unknown as PartySnapshot).email;
        // El documento soporte lo genera el propio comercio (es el adquiriente): no se envía por correo.
        if (email && !(fresh.customer as unknown as PartySnapshot).finalConsumer && !isSupportDocumentType(fresh.type)) await this.delivery.send(fresh, { email });
      } catch (err) {
        this.logger.warn(`Entrega automática de ${d.fullNumber} falló: ${(err as Error).message}`);
      }
      return { status: 'ACCEPTED' };
    }
    const list = errors.length ? errors : [{ code: 'RECHAZO', message: 'La DIAN rechazó el documento sin detalle.' }];
    const message = list.map((x) => `${x.code}: ${x.message}`).join(' · ').slice(0, 1000);
    const c = await this.prisma.db.electronicDocument.updateMany({ where: { id: d.id, status: 'SENT' }, data: { status: 'REJECTED', rejectedAt: new Date(), lastErrorCode: list[0]!.code, lastErrorMessage: message, errors: list as never } });
    if (c.count !== 1) return { status: d.status, ignored: true };
    await this.event(null, d.id, 'SENT', 'REJECTED', source, list[0]!.code, message, d.type);
    return { status: 'REJECTED' };
  }

  // ───────────── Tareas programadas ─────────────

  /** Diario: resolución activa con rango usado ≥ 90 % o que vence en ≤ 30 días (una alerta por día). */
  async resolutionAlerts(now = new Date()) {
    const rows = await this.prisma.system.numberingResolution.findMany({ where: { active: true, internal: false } });
    const today = bogotaToday(now);
    const raised: Array<{ merchantId: string; type: string; resolutionId: string }> = [];
    for (const r of rows) {
      const view = this.settings.resolutionView(r, today);
      const checks: Array<[boolean, string, Record<string, unknown>]> = [
        [view.usedPct >= NUMBERING_ALERT_USED_PCT, 'einvoicing.numbering_range_low', { usedPct: view.usedPct, remaining: view.remaining, resolutionNumber: r.resolutionNumber, prefix: r.prefix }],
        [view.daysToExpire <= RESOLUTION_ALERT_DAYS, 'einvoicing.resolution_expiring', { daysToExpire: view.daysToExpire, validTo: view.validTo, resolutionNumber: r.resolutionNumber, prefix: r.prefix }],
      ];
      for (const [hit, type, details] of checks) {
        if (!hit) continue;
        const first = await this.redis.client.set(`einv-alert:${type}:${r.id}:${today}`, '1', 'EX', 2 * 86_400, 'NX').catch(() => 'OK');
        if (first !== 'OK') continue;
        await this.alerts.raise(type, 'MEDIUM', { ...details, documentType: r.documentType }, r.merchantId);
        raised.push({ merchantId: r.merchantId, type, resolutionId: r.id });
      }
    }
    return raised;
  }

  /** Cada 5 min: documentos en contingencia (proveedor caído) se reencolan; se concilian acuses perdidos. */
  async sweep() {
    const stuck = await this.prisma.system.electronicDocument.findMany({
      where: { status: 'QUEUED', lastErrorCode: 'PROVIDER_UNAVAILABLE', updatedAt: { lt: new Date(Date.now() - 10 * 60_000) } },
      select: { id: true, merchantId: true },
      take: 200,
    });
    for (const s of stuck) await runAsMerchant(s.merchantId, () => this.enqueueSend(s.id));
    const sent = await this.prisma.system.electronicDocument.findMany({
      where: { status: 'SENT', sentAt: { lt: new Date(Date.now() - 30 * 60_000) }, providerTrackingId: { not: null } },
      select: { id: true, merchantId: true, providerTrackingId: true },
      take: 200,
    });
    for (const s of sent) {
      await runAsMerchant(s.merchantId, async () => {
        const profile = await this.settings.profile();
        const st = await this.settings.providers.for(profile).getStatus(s.providerTrackingId!, this.settings.providerContext(profile, null)).catch(() => null);
        if (st && (st.status === 'ACCEPTED' || st.status === 'REJECTED')) await this.applyResult(s.id, st.status, st.errors, 'SYSTEM');
      });
    }
    return { requeued: stuck.length, reconciled: sent.length };
  }

  /** Para errores HTTP en el worker (no deben reintentar). */
  static isPermanent(e: unknown) {
    return e instanceof HttpException;
  }
}
