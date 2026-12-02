import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type ElectronicDocument } from '@prisma/client';
import {
  computeInvoice,
  DOCUMENT_TYPES,
  EDOC_STATUS_LABELS,
  nitCheckDigit,
  SUPPORT_ADJUSTMENT_REASONS,
  SUPPORT_DOCUMENT_TYPES,
  type EDocStatus,
  type IdType,
  type InvoiceLineInput,
  type InvoiceLineResult,
} from '@vendeya/shared';
import { randomUUID } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import { ctx, requireMerchantId } from '../common/context';
import { EventBus } from '../common/events';
import { PrismaService } from '../prisma/prisma.service';
import { EInvoicingDeliveryService } from './einvoicing-delivery.service';
import { bogotaToday, EInvoicingSettingsService } from './einvoicing-settings.service';
import { IDEMPOTENCY_KEY, supportAdjustmentSchema, supportDocumentSchema, supportListQuerySchema, type SupportDocumentRequest } from './einvoicing.schemas';
import { EInvoicingService } from './einvoicing.service';
import type { PartySnapshot } from './ubl';

const LIVE_STATUSES = ['QUEUED', 'SENT', 'ACCEPTED', 'REJECTED'];
type Line = InvoiceLineResult & { sourceLineNumber?: number };
const n = (v: bigint | number | null | undefined) => Number(v ?? 0);

/** Tipo de documento del tercero (contabilidad) → tipo de identificación de facturación electrónica. */
const ID_FROM_THIRD_PARTY: Record<string, IdType> = { CC: 'CC', NIT: 'NIT', CE: 'CE', PP: 'PASAPORTE', NIT_EXT: 'DOC_EXTRANJERO', TI: 'TI', RC: 'RC', PEP: 'PEP', PPT: 'PPT' };

/** Vendedor del documento soporte (el no obligado a facturar). Se guarda en `seller` del documento. */
export type SupportSupplier = PartySnapshot & { residency: 'RESIDENT' | 'NON_RESIDENT' };

function conflict(message: string | string[], code: string): never {
  throw new ConflictException({ message, code });
}

/**
 * Documento soporte en adquisiciones a no obligados a facturar y su nota de ajuste.
 * Reutiliza ElectronicDocument (tipos SUPPORT_DOCUMENT / SUPPORT_ADJUSTMENT_NOTE): misma cola, mismos
 * estados (QUEUED → SENT → ACCEPTED/REJECTED), mismo webhook, PDF y XML. En el documento soporte el
 * comercio es el ADQUIRIENTE (`customer`) y el proveedor no obligado es el VENDEDOR (`seller`).
 * No es una venta: no dispara la contabilización de ventas ni suma en los reportes de facturación.
 */
@Injectable()
export class SupportDocumentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: EInvoicingSettingsService,
    private readonly docs: EInvoicingService,
    private readonly delivery: EInvoicingDeliveryService,
    private readonly audit: AuditService,
    private readonly bus: EventBus,
  ) {}

  private async supplierFrom(dto: SupportDocumentRequest, warnings: string[]): Promise<{ supplier: SupportSupplier; thirdPartyId: string | null }> {
    if (dto.thirdPartyId) {
      const t = await this.prisma.db.accountingThirdParty.findFirst({ where: { id: dto.thirdPartyId } });
      if (!t) throw new NotFoundException({ message: 'Tercero no encontrado', code: 'THIRD_PARTY_NOT_FOUND' });
      const idType = ID_FROM_THIRD_PARTY[t.docType] ?? 'CC';
      if (t.regime === 'RESPONSABLE_IVA') warnings.push(`${t.name} está registrado como responsable de IVA: debe expedirte factura electrónica. El documento soporte es para quienes no están obligados a facturar.`);
      return {
        thirdPartyId: t.id,
        supplier: {
          personType: t.personType === 'JURIDICA' ? 'JURIDICA' : 'NATURAL',
          idType,
          idNumber: t.docNumber,
          ...(idType === 'NIT' && /^\d{5,15}$/.test(t.docNumber) ? { dv: t.dv ?? nitCheckDigit(t.docNumber) } : {}),
          name: t.name,
          regime: (t.regime as PartySnapshot['regime']) ?? 'NO_RESPONSABLE_IVA',
          responsibilities: ['R-99-PN'],
          email: t.email ?? '',
          ...(t.address ? { address: t.address } : {}),
          ...(t.cityCode ? { cityCode: t.cityCode } : {}),
          ...(t.phone ? { phone: t.phone } : {}),
          residency: idType === 'DOC_EXTRANJERO' || idType === 'PASAPORTE' ? 'NON_RESIDENT' : 'RESIDENT',
        },
      };
    }
    const s = dto.supplier!;
    return {
      thirdPartyId: null,
      supplier: {
        personType: s.personType,
        idType: s.idType,
        idNumber: s.idNumber,
        ...(s.idType === 'NIT' ? { dv: s.dv ?? nitCheckDigit(s.idNumber) } : {}),
        name: s.name,
        regime: 'NO_RESPONSABLE_IVA',
        responsibilities: ['R-99-PN'],
        email: s.email ?? '',
        ...(s.address ? { address: s.address } : {}),
        ...(s.cityCode ? { cityCode: s.cityCode } : {}),
        ...(s.phone ? { phone: s.phone } : {}),
        residency: s.residency,
      },
    };
  }

  private async assertReady() {
    const profile = await this.settings.profile();
    const issues = this.settings.supportReadinessIssues(profile, await this.prisma.db.numberingResolution.findMany({ where: { active: true } }));
    if (issues.length) throw new ConflictException({ message: issues, code: 'EINVOICING_NOT_READY' });
    return profile;
  }

  /** ¿Qué falta para emitir documento soporte? (para el panel). */
  async readiness() {
    await this.settings.assertPlan();
    const profile = await this.settings.profile();
    const issues = this.settings.supportReadinessIssues(profile, await this.prisma.db.numberingResolution.findMany({ where: { active: true } }));
    return { ready: issues.length === 0, issues };
  }

  async create(body: unknown, idempotencyKey?: string) {
    await this.settings.assertPlan();
    const dto = supportDocumentSchema.parse(body);
    const key = idempotencyKey && IDEMPOTENCY_KEY.test(idempotencyKey) ? `ds:${idempotencyKey}` : `ds:${randomUUID()}`;
    const prev = await this.docs.byIdempotency(key);
    if (prev) return { ...(await this.detail(prev.id)), replayed: true };
    const profile = await this.assertReady();
    const buyer = this.settings.sellerParty(profile)!;
    const warnings: string[] = [];
    const { supplier, thirdPartyId } = await this.supplierFrom(dto, warnings);
    if (supplier.idNumber.replace(/\D/g, '') === buyer.idNumber.replace(/\D/g, '')) throw new BadRequestException({ message: 'El proveedor no puede ser tu mismo negocio.', code: 'SUPPLIER_IS_MERCHANT' });
    const today = bogotaToday();
    if (dto.purchaseDate && dto.purchaseDate > today) throw new BadRequestException({ message: 'La fecha de la compra no puede ser futura.', code: 'INVALID_DATE' });
    if (dto.dueDate && dto.dueDate < today) throw new BadRequestException({ message: 'La fecha de vencimiento no puede ser anterior a hoy.', code: 'INVALID_DATE' });
    const inputs: InvoiceLineInput[] = dto.lines.map((l) => ({ description: l.description, quantity: l.quantity, unitPriceGross: l.unitPrice, discountGross: l.discount, taxCode: l.taxCode, sku: l.sku }));
    const params = await this.settings.paramsFor(Number(today.slice(0, 4)));
    let calc;
    try {
      calc = computeInvoice(inputs, { retentions: dto.retentions, params: params ?? undefined });
    } catch (e) {
      throw new BadRequestException({ message: (e as Error).message, code: 'INVALID_LINES' });
    }
    if (calc.ivaTotal > 0) warnings.push('El documento soporte tiene IVA: normalmente quien no está obligado a facturar no cobra IVA. Valídalo con tu contador.');
    if (dto.purchaseDate && dto.purchaseDate < today) warnings.push(`La compra fue el ${dto.purchaseDate}: el documento soporte debe generarse al momento de la compra (o en el reporte semanal permitido).`);
    if (dto.purchaseInvoiceId) {
      const links = await this.prisma.db.supportDocumentLink.findMany({ where: { purchaseInvoiceId: dto.purchaseInvoiceId }, select: { documentId: true } });
      if (links.length) {
        const live = await this.prisma.db.electronicDocument.findFirst({ where: { id: { in: links.map((x) => x.documentId) }, type: 'SUPPORT_DOCUMENT', status: { in: LIVE_STATUSES } }, select: { fullNumber: true } });
        if (live) conflict(`La compra ya tiene el documento soporte ${live.fullNumber}.`, 'SUPPORT_DOCUMENT_EXISTS');
      }
    }
    const notes = [dto.purchaseDate && dto.purchaseDate !== today ? `Fecha de la compra: ${dto.purchaseDate}` : null, dto.notes ?? null].filter(Boolean).join('. ') || null;
    let doc: ElectronicDocument;
    try {
      doc = await this.prisma.tx(
        async (tx) => {
          const num = await this.docs.nextNumber(tx, 'SUPPORT_DOCUMENT');
          const issueDate = new Date();
          const created = await tx.electronicDocument.create({
            data: {
              type: 'SUPPORT_DOCUMENT',
              status: 'QUEUED',
              environment: profile?.environment ?? 'HABILITACION',
              prefix: num.prefix,
              number: num.number,
              fullNumber: num.fullNumber,
              resolutionId: num.resolutionId,
              resolution: num.snapshot as never,
              issueDate,
              dueDate: dto.dueDate ? new Date(`${dto.dueDate}T12:00:00-05:00`) : null,
              customerId: null,
              customer: buyer as never,
              seller: supplier as never,
              lines: calc.lines as never,
              taxSubtotals: calc.taxSubtotals as never,
              withholdings: calc.withholdings as never,
              lineExtension: BigInt(calc.lineExtension),
              taxExclusive: BigInt(calc.taxExclusive),
              taxTotal: BigInt(calc.taxTotal),
              ivaTotal: BigInt(calc.ivaTotal),
              incTotal: BigInt(calc.incTotal),
              payable: BigInt(calc.payable),
              withholdingTotal: BigInt(calc.withholdingTotal),
              paymentMeans: dto.paymentMeans,
              notes,
              orderIds: [],
              providerName: this.settings.providers.for(profile).name,
              retainUntil: this.docs.retainUntil(profile, issueDate),
              idempotencyKey: key,
              createdById: ctx().userId ?? null,
            } as never,
          });
          await tx.supportDocumentLink.create({ data: { documentId: created.id, thirdPartyId, purchaseInvoiceId: dto.purchaseInvoiceId ?? null } as never });
          await this.docs.event(tx, created.id, null, 'QUEUED', 'USER', null, `Documento soporte ${num.fullNumber} generado y en cola para el proveedor`, 'SUPPORT_DOCUMENT');
          await this.audit.log('einvoicing.support_document.emit', 'ElectronicDocument', created.id, null, { fullNumber: num.fullNumber, payable: calc.payable, supplier: supplier.idNumber, thirdPartyId, purchaseInvoiceId: dto.purchaseInvoiceId ?? null }, tx);
          return created;
        },
        { timeout: 30_000, maxWait: 20_000 },
      );
    } catch (e) {
      if (this.docs.isUniqueViolation(e)) {
        const again = await this.docs.byIdempotency(key);
        if (again) return { ...(await this.detail(again.id)), replayed: true };
      }
      throw e;
    }
    await this.docs.enqueueSend(doc.id);
    if (dto.purchaseInvoiceId) this.bus.emit('einvoice.support_document.issued', { merchantId: requireMerchantId(), supportDocumentId: doc.id, purchaseInvoiceId: dto.purchaseInvoiceId });
    return { ...(await this.detail(doc.id)), warnings, replayed: false };
  }

  async adjustmentNote(supportId: string, body: unknown, idempotencyKey?: string) {
    await this.settings.assertPlan();
    const dto = supportAdjustmentSchema.parse(body);
    const key = idempotencyKey && IDEMPOTENCY_KEY.test(idempotencyKey) ? `nas:${idempotencyKey}` : `nas:${randomUUID()}`;
    const prev = await this.docs.byIdempotency(key);
    if (prev) return { ...(await this.detail(prev.id)), replayed: true };
    await this.settings.ensureNoteNumbering('SUPPORT_ADJUSTMENT_NOTE');
    const profile = await this.settings.profile();
    const doc = await this.prisma.tx(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "ElectronicDocument" WHERE id = ${supportId}::uuid FOR UPDATE`;
        const ds = await tx.electronicDocument.findFirst({ where: { id: supportId } });
        if (!ds || ds.type !== 'SUPPORT_DOCUMENT') throw new NotFoundException({ message: 'Documento soporte no encontrado', code: 'NOT_FOUND' });
        if (ds.status !== 'ACCEPTED') conflict(ds.status === 'VOIDED' ? 'El documento soporte ya fue anulado con una nota de ajuste.' : 'Solo se pueden hacer notas de ajuste sobre documentos soporte aceptados por la DIAN.', 'SUPPORT_DOCUMENT_NOT_ACCEPTED');
        const notes = await tx.electronicDocument.findMany({ where: { relatedDocumentId: supportId } });
        const lines = ds.lines as unknown as Line[];
        const adjusted = new Map<number, number>();
        for (const nt of notes.filter((x) => x.type === 'SUPPORT_ADJUSTMENT_NOTE' && LIVE_STATUSES.includes(x.status))) {
          for (const l of nt.lines as unknown as Line[]) if (l.sourceLineNumber) adjusted.set(l.sourceLineNumber, (adjusted.get(l.sourceLineNumber) ?? 0) + l.quantity);
        }
        const full = dto.full || dto.reason === '2';
        const requested = full ? lines.map((l) => ({ lineNumber: l.lineNumber, quantity: l.quantity - (adjusted.get(l.lineNumber) ?? 0) })).filter((x) => x.quantity > 0) : dto.lines!;
        if (!requested.length) conflict('El documento soporte ya fue ajustado por completo.', 'NOTHING_TO_ADJUST');
        const seen = new Set<number>();
        const inputs: Array<InvoiceLineInput & { sourceLineNumber: number }> = requested.map((r) => {
          const src = lines.find((l) => l.lineNumber === r.lineNumber);
          if (!src) throw new BadRequestException({ message: `La línea ${r.lineNumber} no existe en el documento soporte`, code: 'INVALID_LINES' });
          if (seen.has(r.lineNumber)) throw new BadRequestException({ message: `La línea ${r.lineNumber} está repetida`, code: 'INVALID_LINES' });
          seen.add(r.lineNumber);
          const left = src.quantity - (adjusted.get(r.lineNumber) ?? 0);
          if (r.quantity > left) throw new BadRequestException({ message: `Línea ${r.lineNumber}: solo quedan ${left} unidades por ajustar`, code: 'INVALID_LINES' });
          const discount = src.discountGross ? Math.round((src.discountGross * r.quantity) / src.quantity) : undefined;
          return { description: src.description, quantity: r.quantity, unitPriceGross: src.unitPriceGross, discountGross: discount, taxCode: src.taxCode, sku: src.sku, sourceLineNumber: src.lineNumber };
        });
        const calc = computeInvoice(inputs);
        const bal = this.docs.balanceOf(ds, notes);
        if (calc.payable > bal.balance) conflict(`La nota de ajuste (${calc.payable / 100}) supera el saldo del documento soporte (${bal.balance / 100}).`, 'EXCEEDS_BALANCE');
        const remainingAfter = lines.every((l) => l.quantity - (adjusted.get(l.lineNumber) ?? 0) - (requested.find((r) => r.lineNumber === l.lineNumber)?.quantity ?? 0) === 0);
        const resultLines: Line[] = calc.lines.map((l, i) => ({ ...l, sourceLineNumber: inputs[i]!.sourceLineNumber }));
        return this.docs.createNote(tx, 'SUPPORT_ADJUSTMENT_NOTE', ds, profile, {
          key,
          reasonCode: dto.reason,
          reasonDescription: `${SUPPORT_ADJUSTMENT_REASONS[dto.reason]}: ${dto.description}`,
          lines: resultLines,
          calc,
          fullCredit: remainingAfter,
        });
      },
      { timeout: 30_000, maxWait: 20_000 },
    );
    const link = await this.prisma.db.supportDocumentLink.findFirst({ where: { documentId: supportId } });
    await this.prisma.db.supportDocumentLink.create({ data: { documentId: doc.id, thirdPartyId: link?.thirdPartyId ?? null, purchaseInvoiceId: link?.purchaseInvoiceId ?? null } as never });
    await this.docs.enqueueSend(doc.id);
    return { ...(await this.detail(doc.id)), replayed: false };
  }

  private async find(id: string) {
    const d = await this.prisma.db.electronicDocument.findFirst({ where: { id, type: { in: [...SUPPORT_DOCUMENT_TYPES] } } });
    if (!d) throw new NotFoundException({ message: 'Documento soporte no encontrado', code: 'NOT_FOUND' });
    return d;
  }

  async detail(id: string) {
    const d = await this.find(id);
    const [base, link] = await Promise.all([this.docs.detail(id), this.prisma.db.supportDocumentLink.findFirst({ where: { documentId: id } })]);
    const supplier = d.seller as unknown as SupportSupplier;
    return {
      ...base,
      /** En el documento soporte: `supplier` = vendedor no obligado, `buyer` = tu negocio (emisor del documento). */
      supplier,
      buyer: d.customer as unknown as PartySnapshot,
      keyName: 'CUDS',
      thirdPartyId: link?.thirdPartyId ?? null,
      purchaseInvoiceId: link?.purchaseInvoiceId ?? null,
    };
  }

  async list(query: unknown) {
    await this.settings.assertPlan();
    const q = supportListQuerySchema.parse(query ?? {});
    let ids: string[] | null = null;
    if (q.purchaseInvoiceId) ids = (await this.prisma.db.supportDocumentLink.findMany({ where: { purchaseInvoiceId: q.purchaseInvoiceId }, select: { documentId: true } })).map((x) => x.documentId);
    const where: Prisma.ElectronicDocumentWhereInput = {
      type: q.type ?? { in: [...SUPPORT_DOCUMENT_TYPES] },
      ...(q.status ? { status: q.status } : {}),
      ...(ids ? { id: { in: ids } } : {}),
      ...(q.from || q.to ? { issueDate: { ...(q.from ? { gte: new Date(`${q.from}T00:00:00-05:00`) } : {}), ...(q.to ? { lte: new Date(`${q.to}T23:59:59.999-05:00`) } : {}) } } : {}),
      ...(q.q ? { OR: [{ fullNumber: { contains: q.q.toUpperCase() } }, { seller: { path: ['name'], string_contains: q.q } }, { seller: { path: ['idNumber'], string_contains: q.q } }] } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.db.electronicDocument.findMany({ where, orderBy: [{ issueDate: 'desc' }, { createdAt: 'desc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      this.prisma.db.electronicDocument.count({ where }),
    ]);
    const links = await this.prisma.db.supportDocumentLink.findMany({ where: { documentId: { in: rows.map((r) => r.id) } } });
    const byDoc = new Map(links.map((l) => [l.documentId, l]));
    const items = rows.map((d) => {
      const s = d.seller as unknown as SupportSupplier;
      return {
        id: d.id,
        type: d.type,
        typeLabel: DOCUMENT_TYPES[d.type as keyof typeof DOCUMENT_TYPES]?.label ?? d.type,
        status: d.status,
        statusLabel: EDOC_STATUS_LABELS[d.status as EDocStatus] ?? d.status,
        fullNumber: d.fullNumber,
        issueDate: d.issueDate,
        supplier: { name: s.name, idType: s.idType, idNumber: s.idNumber },
        payable: n(d.payable),
        ivaTotal: n(d.ivaTotal),
        withholdingTotal: n(d.withholdingTotal),
        cufe: d.cufe,
        relatedDocumentId: d.relatedDocumentId,
        purchaseInvoiceId: byDoc.get(d.id)?.purchaseInvoiceId ?? null,
        thirdPartyId: byDoc.get(d.id)?.thirdPartyId ?? null,
        lastErrorCode: d.lastErrorCode,
        lastErrorMessage: d.lastErrorMessage,
        createdAt: d.createdAt,
      };
    });
    return { items, total, page: q.page, pageSize: q.pageSize, pages: Math.max(1, Math.ceil(total / q.pageSize)) };
  }

  async pdfUrl(id: string) {
    await this.find(id);
    return this.delivery.pdfUrl(id);
  }

  async xmlUrl(id: string) {
    await this.find(id);
    return this.delivery.xmlUrl(id);
  }

  async retry(id: string) {
    await this.find(id);
    await this.docs.retry(id);
    return this.detail(id);
  }
}
