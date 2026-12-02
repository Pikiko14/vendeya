import { BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, Logger, NotFoundException, OnModuleInit, PayloadTooLargeException, ServiceUnavailableException, UnprocessableEntityException } from '@nestjs/common';
import { Prisma, type ReceivedDocument, type ReceivedDocumentEvent } from '@prisma/client';
import {
  allowedRadianEvents,
  isColombianHoliday,
  RADIAN_CLAIM_REASONS,
  RADIAN_DECISION_BUSINESS_DAYS,
  RADIAN_EVENT_STATUS,
  RADIAN_EVENTS,
  RECEIVED_STATUS_LABELS,
  type RadianClaimReason,
  type RadianEventCode,
  type ReceivedStatus,
} from '@vendeya/shared';
import { createHash, randomUUID } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import { ctx, requireMerchantId, runAsMerchant } from '../common/context';
import { EventBus } from '../common/events';
import { PlansService } from '../plans/plans.service';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { bogotaToday, EInvoicingSettingsService } from './einvoicing-settings.service';
import { ProviderConfigError, ProviderUnavailableError } from './einvoicing.port';
import { radianEventSchema, receivedListQuerySchema } from './einvoicing.schemas';
import { buildCreditNoteDraft, buildDebitNoteDraft, type PurchaseLite } from './received-notes';
import { parseReceivedUpload, RECEIVED_KIND_LABELS, ReceptionError, type ParsedBillingReference, type ParsedDiscrepancy, type ParsedInvoice, type ParsedLine, type ParsedUpload, type ReceivedKind } from './reception-parser';
import type { RadianEventDocument } from './radian';
import type { Environment } from './ubl';

const n = (v: bigint | number | null | undefined) => Number(v ?? 0);
/** Centavos → pesos enteros (mitad hacia arriba), como trabaja Compras. */
export const pesos = (cents: number) => (cents >= 0 ? Math.floor((cents + 50) / 100) : -Math.floor((-cents + 50) / 100));
const dateOnly = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/** Suma días hábiles (sin sábados, domingos ni festivos de Colombia) a una fecha YYYY-MM-DD. */
export function addBusinessDays(iso: string, days: number) {
  const d = new Date(`${iso}T12:00:00Z`);
  let left = days;
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    const day = d.getUTCDay();
    const s = d.toISOString().slice(0, 10);
    if (day !== 0 && day !== 6 && !isColombianHoliday(s)) left -= 1;
  }
  return d.toISOString().slice(0, 10);
}

type StoredLine = ParsedLine;
type Suggestion = { variantId: string; matchedBy: 'EQUIVALENCE' | 'BARCODE' | 'SKU'; sku: string; name: string };

function receptionHttpError(e: ReceptionError): HttpException {
  return e.status === 413 ? new PayloadTooLargeException({ message: e.message, code: e.code }) : new BadRequestException({ message: e.message, code: e.code });
}

/**
 * Recepción de facturas electrónicas de proveedores (compras) y eventos RADIAN.
 * Plan: la recepción (subir, listar, ver, descargar) exige `eInvoicing` O `accounting` (es parte de
 * Compras); los eventos RADIAN exigen `eInvoicing` porque se transmiten a la DIAN por el proveedor
 * tecnológico configurado en Facturación electrónica.
 */
@Injectable()
export class EInvoiceReceptionService implements OnModuleInit {
  private readonly logger = new Logger('EInvoiceReception');

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: EInvoicingSettingsService,
    private readonly plans: PlansService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly bus: EventBus,
  ) {}

  onModuleInit() {
    // Contrato con Compras: al registrar una compra desde una factura recibida, Compras emite este evento.
    this.bus.on('einvoice.received.linked', (e) => this.onLinked(e));
  }

  async onLinked(e: { merchantId: string; receivedDocumentId: string; purchaseInvoiceId: string }) {
    await runAsMerchant(e.merchantId, async () => {
      // Una nota crédito no se registra como compra (se registra como nota crédito de Compras): no se vincula.
      const r = await this.prisma.db.receivedDocument.updateMany({ where: { id: e.receivedDocumentId, kind: { in: ['INVOICE', 'DEBIT_NOTE'] } }, data: { purchaseInvoiceId: e.purchaseInvoiceId, linkedAt: new Date() } });
      if (r.count) await this.audit.log('einvoicing.received.linked', 'ReceivedDocument', e.receivedDocumentId, null, { purchaseInvoiceId: e.purchaseInvoiceId });
      else this.logger.warn(`Factura o nota débito recibida ${e.receivedDocumentId} no encontrada para vincular con la compra ${e.purchaseInvoiceId}`);
    });
  }

  /**
   * Notas crédito recibidas que ya se registraron en Compras: se detectan por el CUDE (el panel lo envía como
   * `cufe` a `POST /api/purchases/credit-notes`) y quedan vinculadas. Sin cambios en la API de Compras.
   */
  private async syncCreditNoteLinks(ids?: string[]) {
    const pending = await this.prisma.db.receivedDocument.findMany({ where: { kind: 'CREDIT_NOTE', purchaseCreditNoteId: null, ...(ids ? { id: { in: ids } } : {}) }, select: { id: true, cufe: true }, take: 200 });
    if (!pending.length) return;
    let notes: Array<{ id: string; cufe: string | null }> = [];
    try {
      notes = await this.prisma.db.purchaseCreditNote.findMany({ where: { cufe: { in: pending.flatMap((p) => [p.cufe, p.cufe.toUpperCase()]) } }, select: { id: true, cufe: true }, orderBy: { createdAt: 'asc' } });
    } catch (e) {
      return void this.logger.debug(`Notas crédito de Compras no disponibles: ${(e as Error).message}`);
    }
    for (const p of pending) {
      const hit = notes.find((n) => n.cufe?.toLowerCase() === p.cufe);
      if (!hit) continue;
      const r = await this.prisma.db.receivedDocument.updateMany({ where: { id: p.id, purchaseCreditNoteId: null }, data: { purchaseCreditNoteId: hit.id, linkedAt: new Date() } });
      if (r.count) await this.audit.log('einvoicing.received.linked', 'ReceivedDocument', p.id, null, { purchaseCreditNoteId: hit.id });
    }
  }

  /** Factura recibida que corrige una nota: por CUFE; si la nota no trae CUFE, por número del mismo proveedor. */
  private async findReferenced(supplierDocNumber: string, refs: ParsedBillingReference[]) {
    const ref = refs[0];
    if (!ref) return null;
    if (ref.cufe) return this.prisma.db.receivedDocument.findFirst({ where: { cufe: ref.cufe, kind: 'INVOICE', supplierDocNumber }, select: { id: true } });
    if (!ref.number) return null;
    const hits = await this.prisma.db.receivedDocument.findMany({ where: { number: ref.number, kind: 'INVOICE', supplierDocNumber }, select: { id: true }, take: 2 });
    return hits.length === 1 ? hits[0]! : null;
  }

  /** La recepción es parte de Compras: basta con Facturación electrónica o con Contabilidad en el plan. */
  async assertAccess() {
    if ((await this.plans.hasFeature('eInvoicing')) || (await this.plans.hasFeature('accounting'))) return;
    throw new ForbiddenException({ message: 'Tu plan no incluye la recepción de facturas electrónicas. Mejora tu plan para usarla.', code: 'PLAN_FEATURE_REQUIRED', feature: 'eInvoicing' });
  }

  // ───────────── Carga ─────────────

  private async merchantParty() {
    const party = this.settings.sellerParty(await this.settings.profile());
    if (!party) throw new ConflictException({ message: 'Completa los datos fiscales de tu negocio (NIT y razón social) en Facturación electrónica para poder recibir facturas.', code: 'FISCAL_PROFILE_REQUIRED' });
    return party;
  }

  private safeName(name: string | undefined, fallback: string) {
    const base = (name ?? '').split(/[\\/]/).pop() ?? '';
    const clean = base.replace(/[^\w.\- ()áéíóúÁÉÍÓÚñÑ]/g, '_').slice(0, 120);
    return clean || fallback;
  }

  /** Sube un XML / AttachedDocument / ZIP. Idempotente por CUFE: si ya existe, devuelve el existente. */
  async upload(file: Express.Multer.File | undefined) {
    await this.assertAccess();
    if (!file?.buffer?.length) throw new BadRequestException({ message: 'Adjunta el archivo XML o ZIP de la factura electrónica.', code: 'FILE_REQUIRED' });
    return this.ingest(file.buffer, file.originalname);
  }

  /** Carga masiva: varios archivos, resultado por archivo (un error no detiene a los demás). */
  async uploadMany(files: Express.Multer.File[] | undefined) {
    await this.assertAccess();
    if (!files?.length) throw new BadRequestException({ message: 'Adjunta al menos un archivo XML o ZIP.', code: 'FILE_REQUIRED' });
    const results = [];
    for (const f of files) {
      try {
        const doc = await this.ingest(f.buffer, f.originalname);
        results.push({ fileName: this.safeName(f.originalname, 'archivo'), ok: true, status: doc.duplicate ? 'EXISTING' : 'CREATED', document: doc });
      } catch (e) {
        const resp = e instanceof HttpException ? (e.getResponse() as { message?: string; code?: string }) : { message: 'No se pudo procesar el archivo.', code: 'UNEXPECTED' };
        if (!(e instanceof HttpException)) this.logger.warn(`Carga masiva: ${(e as Error).message}`);
        results.push({ fileName: this.safeName(f.originalname, 'archivo'), ok: false, status: 'ERROR', error: { message: resp.message ?? 'Error', code: resp.code ?? 'ERROR' } });
      }
    }
    return { total: files.length, created: results.filter((r) => r.status === 'CREATED').length, existing: results.filter((r) => r.status === 'EXISTING').length, failed: results.filter((r) => !r.ok).length, results };
  }

  private async ingest(buffer: Buffer, originalName: string | undefined) {
    let parsed: ParsedUpload;
    try {
      parsed = await parseReceivedUpload(buffer);
    } catch (e) {
      if (e instanceof ReceptionError) throw receptionHttpError(e);
      throw e;
    }
    const inv = parsed.invoice;
    const me = await this.merchantParty();
    const digits = (s: string) => s.replace(/\D/g, '');
    if (digits(inv.receiver.docNumber) !== digits(me.idNumber)) {
      const what = inv.kind === 'INVOICE' ? 'Esta factura no está' : inv.kind === 'CREDIT_NOTE' ? 'Esta nota crédito no está' : 'Esta nota débito no está';
      throw new BadRequestException({
        message: `${what} a nombre de tu negocio: el comprador es ${inv.receiver.name} (${inv.receiver.docNumber}) y tu NIT es ${me.idNumber}. Pide al proveedor que la corrija.`,
        code: 'RECEIVER_MISMATCH',
      });
    }
    // Idempotente por CUFE (facturas) o CUDE (notas).
    const existing = await this.prisma.db.receivedDocument.findFirst({ where: { cufe: inv.cufe } });
    if (existing) return { ...(await this.detail(existing.id)), duplicate: true };
    const isNote = inv.kind !== 'INVOICE';
    const referenced = isNote ? await this.findReferenced(inv.supplier.docNumber, inv.billingReferences) : null;
    if (isNote && inv.billingReferences.length && !referenced) inv.warnings.push('Aún no has cargado la factura que corrige esta nota. Cuando la cargues, quedarán relacionadas.');

    const thirdParty = await this.prisma.db.accountingThirdParty.findFirst({ where: { docNumber: inv.supplier.docNumber, ...(inv.supplier.docType === 'NIT' ? { docType: 'NIT' } : {}) }, select: { id: true } });
    const id = randomUUID();
    const ext = parsed.format === 'ZIP' ? 'zip' : 'xml';
    const fileKey = `m/${requireMerchantId()}/einvoices/received/${inv.issueDate.slice(0, 4)}/${id}.${ext}`;
    await this.storage.put(fileKey, buffer, parsed.format === 'ZIP' ? 'application/zip' : 'application/xml');
    const t = inv.totals;
    try {
      await this.prisma.db.receivedDocument.create({
        data: {
          id,
          cufe: inv.cufe,
          invoiceTypeCode: inv.invoiceTypeCode,
          environment: inv.environment,
          prefix: inv.prefix,
          number: inv.number,
          issueDate: new Date(`${inv.issueDate}T00:00:00Z`),
          issueTime: inv.issueTime,
          dueDate: inv.dueDate ? new Date(`${inv.dueDate}T00:00:00Z`) : null,
          currency: inv.currency,
          supplierDocType: inv.supplier.docType,
          supplierDocNumber: inv.supplier.docNumber,
          supplierDv: inv.supplier.dv,
          supplierName: inv.supplier.name,
          supplier: inv.supplier as never,
          receiver: inv.receiver as never,
          lines: inv.lines as never,
          taxSubtotals: inv.taxSubtotals as never,
          withholdings: inv.withholdings as never,
          lineExtension: BigInt(t.lineExtension),
          taxExclusive: BigInt(t.taxExclusive),
          ivaTotal: BigInt(t.iva),
          incTotal: BigInt(t.inc),
          taxTotal: BigInt(t.taxTotal),
          allowanceTotal: BigInt(t.allowance),
          chargeTotal: BigInt(t.charge),
          payable: BigInt(t.payable),
          withholdingTotal: BigInt(t.withholdingTotal),
          sourceFormat: parsed.format,
          fileKey,
          fileName: this.safeName(originalName, `factura.${ext}`),
          fileSize: buffer.length,
          fileSha256: createHash('sha256').update(buffer).digest('hex'),
          status: 'RECEIVED',
          thirdPartyId: thirdParty?.id ?? null,
          uploadedById: ctx().userId ?? null,
          kind: inv.kind,
          billingReferences: inv.billingReferences as never,
          discrepancy: (inv.discrepancy ?? Prisma.DbNull) as never,
          referencedCufe: isNote ? (inv.billingReferences[0]?.cufe ?? null) : null,
          referencedNumber: isNote ? inv.billingReferences[0]?.number || null : null,
          referencedDocumentId: referenced?.id ?? null,
        } as never,
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        await this.storage.delete(fileKey);
        const again = await this.prisma.db.receivedDocument.findFirst({ where: { cufe: inv.cufe } });
        if (again) return { ...(await this.detail(again.id)), duplicate: true };
      }
      throw e;
    }
    if (!isNote) {
      // Notas que llegaron antes que esta factura: quedan relacionadas ahora (por CUFE, o por número si no lo traían).
      await this.prisma.db.receivedDocument.updateMany({
        where: { kind: { in: ['CREDIT_NOTE', 'DEBIT_NOTE'] }, referencedDocumentId: null, supplierDocNumber: inv.supplier.docNumber, OR: [{ referencedCufe: inv.cufe }, { referencedCufe: null, referencedNumber: inv.number }] },
        data: { referencedDocumentId: id },
      });
    }
    await this.audit.log('einvoicing.received.upload', 'ReceivedDocument', id, null, { kind: inv.kind, cufe: inv.cufe, number: inv.number, supplier: inv.supplier.docNumber, payable: t.payable, format: parsed.format, referencedDocumentId: referenced?.id ?? null });
    const view = await this.detail(id, inv);
    return { ...view, duplicate: false };
  }

  // ───────────── Sugerencia de productos ─────────────

  /**
   * Sugiere la variante de cada línea: 1) equivalencias del proveedor (SupplierProductCode, las crea
   * Compras), 2) código de barras (Variant.barcode), 3) SKU igual al código del proveedor.
   */
  private async suggest(lines: StoredLine[], thirdPartyId: string | null) {
    const out = new Map<number, Suggestion>();
    const barcodes = [...new Set(lines.map((l) => l.barcode).filter((x): x is string => !!x))];
    const codes = [...new Set(lines.map((l) => l.supplierCode).filter((x): x is string => !!x))];
    if (!barcodes.length && !codes.length) return out;
    const variantInfo = async (ids: string[]) => {
      const vs = await this.prisma.db.variant.findMany({ where: { id: { in: ids }, deletedAt: null }, select: { id: true, sku: true, title: true, product: { select: { name: true } } } });
      return new Map(vs.map((v) => [v.id, { sku: v.sku, name: [v.product.name, v.title !== 'Única' ? v.title : null].filter(Boolean).join(' - ') }]));
    };
    // 1) Equivalencias (modelo de Compras). Si aún no existe en este despliegue, se omite sin fallar.
    if (thirdPartyId) {
      try {
        // Modelo de Compras: { thirdPartyId, code, kind: SUPPLIER_CODE | BARCODE, variantId }.
        const delegate = (this.prisma.db as unknown as Record<string, { findMany(a: unknown): Promise<Array<{ code: string; kind: string; variantId: string }>> } | undefined>).supplierProductCode;
        if (delegate) {
          const rows = await delegate.findMany({
            where: { thirdPartyId, OR: [...(codes.length ? [{ kind: 'SUPPLIER_CODE', code: { in: codes } }] : []), ...(barcodes.length ? [{ kind: 'BARCODE', code: { in: barcodes } }] : [])] },
            select: { code: true, kind: true, variantId: true },
          });
          const info = await variantInfo([...new Set(rows.map((r) => r.variantId))]);
          for (const l of lines) {
            const hit = rows.find((r) => (l.supplierCode && r.kind === 'SUPPLIER_CODE' && r.code === l.supplierCode) || (l.barcode && r.kind === 'BARCODE' && r.code === l.barcode));
            const v = hit ? info.get(hit.variantId) : undefined;
            if (hit && v) out.set(l.lineNumber, { variantId: hit.variantId, matchedBy: 'EQUIVALENCE', ...v });
          }
        }
      } catch (e) {
        this.logger.debug(`Equivalencias de proveedor no disponibles: ${(e as Error).message}`);
      }
    }
    const pending = lines.filter((l) => !out.has(l.lineNumber));
    const pb = [...new Set(pending.map((l) => l.barcode).filter((x): x is string => !!x))];
    const pc = [...new Set(pending.map((l) => l.supplierCode).filter((x): x is string => !!x))];
    if (!pb.length && !pc.length) return out;
    const vs = await this.prisma.db.variant.findMany({
      where: { deletedAt: null, OR: [...(pb.length ? [{ barcode: { in: pb } }] : []), ...(pc.length ? [{ sku: { in: pc } }] : [])] },
      select: { id: true, sku: true, barcode: true, title: true, product: { select: { name: true } } },
      take: 2000,
    });
    for (const l of pending) {
      const byBarcode = l.barcode ? vs.filter((v) => v.barcode === l.barcode) : [];
      const bySku = l.supplierCode ? vs.filter((v) => v.sku === l.supplierCode) : [];
      // Solo se sugiere si la coincidencia es única (evita elegir mal entre variantes con el mismo código).
      const [v, by] = byBarcode.length === 1 ? [byBarcode[0]!, 'BARCODE' as const] : bySku.length === 1 ? [bySku[0]!, 'SKU' as const] : [null, null];
      if (v && by) out.set(l.lineNumber, { variantId: v.id, matchedBy: by, sku: v.sku, name: [v.product.name, v.title !== 'Única' ? v.title : null].filter(Boolean).join(' - ') });
    }
    return out;
  }

  // ───────────── Vistas ─────────────

  private decision(events: ReceivedDocumentEvent[]) {
    const goods = events.find((e) => e.code === '032');
    if (!goods) return null;
    const day = new Date(goods.issuedAt.getTime() - 5 * 3600_000).toISOString().slice(0, 10);
    return addBusinessDays(day, RADIAN_DECISION_BUSINESS_DAYS);
  }

  private eventView(e: ReceivedDocumentEvent) {
    const meta = RADIAN_EVENTS[e.code as RadianEventCode];
    return {
      id: e.id,
      code: e.code,
      name: meta?.name ?? e.code,
      short: meta?.short ?? e.code,
      explanation: meta?.explanation ?? '',
      reasonCode: e.reasonCode,
      reason: e.reasonCode ? (RADIAN_CLAIM_REASONS[e.reasonCode as RadianClaimReason] ?? null) : null,
      note: e.note,
      fullNumber: e.fullNumber,
      cude: e.cude,
      status: e.status,
      environment: e.environment,
      providerName: e.providerName,
      dianResponse: e.dianResponse,
      issuedAt: e.issuedAt,
      createdAt: e.createdAt,
    };
  }

  private listItem(d: ReceivedDocument) {
    const kind = (d.kind ?? 'INVOICE') as ReceivedKind;
    return {
      id: d.id,
      kind,
      kindLabel: RECEIVED_KIND_LABELS[kind] ?? kind,
      /** CUFE en facturas, CUDE en notas (el valor va en `cufe`). */
      keyName: kind === 'INVOICE' ? 'CUFE' : 'CUDE',
      cufe: d.cufe,
      number: d.number,
      prefix: d.prefix,
      issueDate: dateOnly(d.issueDate),
      dueDate: dateOnly(d.dueDate),
      currency: d.currency,
      supplier: { docType: d.supplierDocType, docNumber: d.supplierDocNumber, dv: d.supplierDv, name: d.supplierName },
      totals: { subtotal: pesos(n(d.lineExtension)), iva: pesos(n(d.ivaTotal)), inc: pesos(n(d.incTotal)), total: pesos(n(d.payable)), subtotalCents: n(d.lineExtension), ivaCents: n(d.ivaTotal), incCents: n(d.incTotal), totalCents: n(d.payable) },
      status: d.status as ReceivedStatus,
      // Las notas no tienen eventos RADIAN: solo "Recibida".
      statusLabel: kind !== 'INVOICE' ? 'Recibida' : (RECEIVED_STATUS_LABELS[d.status as ReceivedStatus] ?? d.status),
      purchaseInvoiceId: d.purchaseInvoiceId,
      purchaseCreditNoteId: d.purchaseCreditNoteId,
      /** Registrada en Compras: factura o nota débito → compra; nota crédito → nota crédito de la compra. */
      linked: !!(d.purchaseInvoiceId || d.purchaseCreditNoteId),
      referencedNumber: d.referencedNumber,
      referencedDocumentId: d.referencedDocumentId,
      sourceFormat: d.sourceFormat,
      createdAt: d.createdAt,
    };
  }

  /** Factura que corrige la nota y, si ya se registró, su compra. null en facturas. */
  private async reference(d: ReceivedDocument) {
    if (d.kind === 'INVOICE') return null;
    const refs = (d.billingReferences ?? []) as unknown as ParsedBillingReference[];
    let refId = d.referencedDocumentId;
    if (!refId) {
      // Por si la factura llegó por otro camino (carrera entre cargas): se intenta de nuevo y se guarda.
      const found = await this.findReferenced(d.supplierDocNumber, refs);
      if (found) {
        refId = found.id;
        await this.prisma.db.receivedDocument.updateMany({ where: { id: d.id, referencedDocumentId: null }, data: { referencedDocumentId: found.id } });
      }
    }
    const inv = refId ? await this.prisma.db.receivedDocument.findFirst({ where: { id: refId }, select: { id: true, number: true, cufe: true, issueDate: true, payable: true, purchaseInvoiceId: true, status: true } }) : null;
    return {
      number: inv?.number ?? d.referencedNumber ?? refs[0]?.number ?? null,
      cufe: inv?.cufe ?? d.referencedCufe ?? null,
      issueDate: inv ? dateOnly(inv.issueDate) : (refs[0]?.issueDate ?? null),
      found: !!inv,
      receivedDocumentId: inv?.id ?? null,
      purchaseInvoiceId: inv?.purchaseInvoiceId ?? null,
      total: inv ? pesos(n(inv.payable)) : null,
      status: inv?.status ?? null,
      others: refs.slice(1),
    };
  }

  private async purchaseLite(id: string | null): Promise<PurchaseLite | null> {
    if (!id) return null;
    try {
      const p = await this.prisma.db.purchaseInvoice.findFirst({ where: { id }, include: { lines: { orderBy: { lineNo: 'asc' } } } });
      if (!p) return null;
      return {
        id: p.id,
        status: p.status,
        supplierInvoiceNumber: p.supplierInvoiceNumber,
        // Compras guarda unidades de inventario; la nota crédito se pide en la unidad de compra de la línea.
        lines: p.lines.map((l) => {
          const factor = Math.max(1, l.unitFactor ?? 1);
          const toUnit = (n: number) => Math.round((n / factor) * 1000) / 1000;
          return {
            id: l.id,
            lineNo: l.lineNo,
            variantId: l.variantId,
            description: l.description,
            quantity: l.unitQuantity != null ? Number(l.unitQuantity) : toUnit(l.quantity),
            base: l.base,
            returnedQty: toUnit(l.returnedQty),
            unitFactor: factor,
            creditedBase: l.creditedBase,
            supplierCode: l.supplierCode,
            barcode: l.barcode,
          };
        }),
      };
    } catch (e) {
      this.logger.debug(`Compra ${id} no disponible para el borrador de la nota: ${(e as Error).message}`);
      return null;
    }
  }

  private async find(id: string) {
    const d = await this.prisma.db.receivedDocument.findFirst({ where: { id } });
    if (!d) throw new NotFoundException({ message: 'Factura recibida no encontrada', code: 'NOT_FOUND' });
    return d;
  }

  async detail(id: string, parsed?: ParsedInvoice) {
    await this.assertAccess();
    let d = await this.find(id);
    if (d.kind === 'CREDIT_NOTE' && !d.purchaseCreditNoteId) {
      await this.syncCreditNoteLinks([d.id]);
      d = await this.find(id);
    }
    const isNote = d.kind !== 'INVOICE';
    const reference = await this.reference(d);
    const events = await this.prisma.db.receivedDocumentEvent.findMany({ where: { receivedDocumentId: id }, orderBy: { createdAt: 'asc' } });
    const lines = d.lines as unknown as StoredLine[];
    // El tercero puede haberse creado después de la carga (al registrar la primera compra): se busca de nuevo.
    const thirdPartyId =
      d.thirdPartyId ?? (await this.prisma.db.accountingThirdParty.findFirst({ where: { docNumber: d.supplierDocNumber, ...(d.supplierDocType === 'NIT' ? { docType: 'NIT' } : {}) }, select: { id: true } }))?.id ?? null;
    const suggestions = await this.suggest(lines, thirdPartyId);
    const supplier = d.supplier as unknown as ParsedInvoice['supplier'];
    const done = events.map((e) => e.code);
    const deadline = this.decision(events);
    // Los eventos RADIAN aplican a facturas (título valor), no a notas crédito ni débito.
    const allowed = isNote ? [] : allowedRadianEvents(done).filter((c) => !(c === '031' && deadline && bogotaToday() > deadline));
    const discrepancy = (d.discrepancy ?? null) as ParsedDiscrepancy | null;
    const issueDay = dateOnly(d.issueDate)!;
    const creditNoteDraft =
      d.kind === 'CREDIT_NOTE'
        ? buildCreditNoteDraft({
            number: d.number,
            issueDate: issueDay,
            cude: d.cufe,
            discrepancy,
            lines,
            referenceNumber: reference?.number ?? null,
            referenceFound: !!reference?.found,
            purchase: await this.purchaseLite(reference?.purchaseInvoiceId ?? null),
            alreadyRegistered: !!d.purchaseCreditNoteId,
          })
        : null;
    const debitNoteDraft =
      d.kind === 'DEBIT_NOTE'
        ? buildDebitNoteDraft({
            id: d.id,
            number: d.number,
            issueDate: issueDay,
            cude: d.cufe,
            discrepancy,
            referenceNumber: reference?.number ?? null,
            referenceCufe: reference?.cufe ?? null,
            originalPurchaseInvoiceId: reference?.purchaseInvoiceId ?? null,
            alreadyRegistered: !!d.purchaseInvoiceId,
          })
        : null;
    return {
      ...this.listItem(d),
      invoiceTypeCode: d.invoiceTypeCode,
      environment: d.environment,
      issueTime: d.issueTime,
      supplier: {
        docType: d.supplierDocType,
        docNumber: d.supplierDocNumber,
        dv: d.supplierDv,
        name: d.supplierName,
        tradeName: supplier.tradeName,
        personType: supplier.personType,
        regime: supplier.regime,
        responsibilities: supplier.responsibilities,
        email: supplier.email,
        phone: supplier.phone,
        address: supplier.address,
        cityCode: supplier.cityCode,
        thirdPartyId,
      },
      lines: lines.map((l) => {
        const s = suggestions.get(l.lineNumber);
        return {
          lineNumber: l.lineNumber,
          description: l.description,
          quantity: l.quantity,
          unitCode: l.unitCode,
          /** Precio unitario sin impuestos, en pesos (y exacto en centavos). */
          unitPrice: pesos(l.unitPrice),
          unitPriceCents: l.unitPrice,
          discount: pesos(l.discount),
          discountCents: l.discount,
          subtotal: pesos(l.base),
          subtotalCents: l.base,
          taxCode: l.taxCode,
          ivaRate: l.ivaRate,
          incRate: l.incRate,
          iva: pesos(l.ivaAmount),
          inc: pesos(l.incAmount),
          supplierCode: l.supplierCode,
          barcode: l.barcode,
          variantId: s?.variantId ?? null,
          matchedBy: s?.matchedBy ?? null,
          variant: s ? { id: s.variantId, sku: s.sku, name: s.name } : null,
        };
      }),
      totals: {
        subtotal: pesos(n(d.lineExtension)),
        iva: pesos(n(d.ivaTotal)),
        inc: pesos(n(d.incTotal)),
        otherTaxes: pesos(n(d.taxTotal) - n(d.ivaTotal) - n(d.incTotal)),
        discounts: pesos(n(d.allowanceTotal)),
        charges: pesos(n(d.chargeTotal)),
        total: pesos(n(d.payable)),
        withholdings: pesos(n(d.withholdingTotal)),
        subtotalCents: n(d.lineExtension),
        ivaCents: n(d.ivaTotal),
        incCents: n(d.incTotal),
        totalCents: n(d.payable),
        withholdingsCents: n(d.withholdingTotal),
      },
      taxSubtotals: (d.taxSubtotals as unknown as Array<{ schemeCode: string; scheme: string; rate: number | null; base: number; tax: number }>).map((t) => ({ ...t, base: pesos(t.base), tax: pesos(t.tax), baseCents: t.base, taxCents: t.tax })),
      withholdings: (d.withholdings as unknown as Array<{ scheme: string; schemeCode: string; base: number; rate: number | null; amount: number }>).map((w) => ({ ...w, base: pesos(w.base), amount: pesos(w.amount), baseCents: w.base, amountCents: w.amount })),
      events: events.map((e) => this.eventView(e)),
      /** false en notas: los eventos RADIAN (acuse, recibo, aceptación, reclamo) son solo para facturas. */
      radianApplies: !isNote,
      allowedEvents: allowed.map((c) => ({ code: c, name: RADIAN_EVENTS[c].name, short: RADIAN_EVENTS[c].short, explanation: RADIAN_EVENTS[c].explanation })),
      decisionDeadline: isNote ? null : deadline,
      /** Notas: factura que corrigen (y su compra, si ya se registró). null en facturas. */
      reference,
      /** Notas: concepto de la corrección (código DIAN, nombre y descripción del proveedor). */
      discrepancy,
      billingReferences: d.billingReferences,
      creditNoteDraft,
      debitNoteDraft,
      linkedAt: d.linkedAt,
      file: { name: d.fileName, size: d.fileSize, format: d.sourceFormat, sha256: d.fileSha256 },
      dianValidated: parsed?.dianValidated ?? null,
      warnings: parsed?.warnings ?? [],
    };
  }

  async list(query: unknown) {
    await this.assertAccess();
    const q = receivedListQuerySchema.parse(query ?? {});
    await this.syncCreditNoteLinks();
    const where: Prisma.ReceivedDocumentWhereInput = {
      ...(q.status ? { status: q.status } : {}),
      ...(q.kind ? { kind: q.kind } : {}),
      ...(q.linked === 'true' ? { AND: [{ OR: [{ purchaseInvoiceId: { not: null } }, { purchaseCreditNoteId: { not: null } }] }] } : {}),
      ...(q.linked === 'false' ? { purchaseInvoiceId: null, purchaseCreditNoteId: null } : {}),
      ...(q.from || q.to ? { issueDate: { ...(q.from ? { gte: new Date(`${q.from}T00:00:00Z`) } : {}), ...(q.to ? { lte: new Date(`${q.to}T00:00:00Z`) } : {}) } } : {}),
      ...(q.supplier ? { OR: [{ supplierDocNumber: { contains: q.supplier.replace(/\D/g, '') || q.supplier } }, { supplierName: { contains: q.supplier, mode: 'insensitive' } }] } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.db.receivedDocument.findMany({ where, orderBy: [{ issueDate: 'desc' }, { createdAt: 'desc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      this.prisma.db.receivedDocument.count({ where }),
    ]);
    return { items: rows.map((d) => this.listItem(d)), total, page: q.page, pageSize: q.pageSize, pages: Math.max(1, Math.ceil(total / q.pageSize)) };
  }

  async originalUrl(id: string) {
    await this.assertAccess();
    const d = await this.find(id);
    return { url: await this.storage.signedUrl(d.fileKey, 'private'), expiresIn: 300, fileName: d.fileName, format: d.sourceFormat };
  }

  // ───────────── Eventos RADIAN ─────────────

  private orderError(code: RadianEventCode, done: string[]): never {
    const has = (c: string) => done.includes(c);
    if (has(code)) {
      throw new ConflictException({ message: `Ya enviaste el evento "${RADIAN_EVENTS[code].short}" para esta factura. Cada evento se envía una sola vez.`, code: 'RADIAN_DUPLICATE' });
    }
    if ((code === '031' || code === '033') && (has('031') || has('033'))) {
      throw new ConflictException({
        message: has('033') ? 'La factura ya fue aceptada: ya no se puede reclamar ni volver a aceptar.' : 'La factura tiene un reclamo: ya no se puede aceptar. Espera la nota del proveedor.',
        code: 'RADIAN_FINAL_STATE',
      });
    }
    if (code === '032') throw new ConflictException({ message: 'Primero envía el acuse de recibo de la factura (evento 030).', code: 'RADIAN_ORDER' });
    throw new ConflictException({ message: 'Primero confirma que recibiste la mercancía o el servicio (evento 032).', code: 'RADIAN_ORDER' });
  }

  async sendEvent(id: string, body: unknown) {
    await this.settings.assertPlan();
    const dto = radianEventSchema.parse(body ?? {});
    if (dto.code === '031' && !dto.reason) throw new BadRequestException({ message: 'Indica el motivo del reclamo (01 a 04).', code: 'RADIAN_REASON_REQUIRED' });
    if (dto.code !== '031' && dto.reason) throw new BadRequestException({ message: 'El motivo solo aplica al reclamo (evento 031).', code: 'RADIAN_REASON_NOT_ALLOWED' });
    const profile = await this.settings.profile();
    const me = this.settings.sellerParty(profile);
    if (!me) throw new ConflictException({ message: 'Completa los datos fiscales de tu negocio en Facturación electrónica.', code: 'FISCAL_PROFILE_REQUIRED' });
    const provider = this.settings.providers.for(profile);
    const merchantId = requireMerchantId();
    let before: string | null = null;
    try {
      const event = await this.prisma.tx(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM "ReceivedDocument" WHERE id = ${id}::uuid FOR UPDATE`;
          const d = await tx.receivedDocument.findFirst({ where: { id } });
          if (!d) throw new NotFoundException({ message: 'Factura recibida no encontrada', code: 'NOT_FOUND' });
          if (d.kind !== 'INVOICE') {
            throw new ConflictException({ message: 'Los eventos RADIAN (acuse, recibo de mercancía, aceptación o reclamo) son solo para facturas. Esta es una nota del proveedor: regístrala en Compras.', code: 'RADIAN_NOT_FOR_NOTES' });
          }
          before = d.status;
          const events = await tx.receivedDocumentEvent.findMany({ where: { receivedDocumentId: id }, orderBy: { createdAt: 'asc' } });
          const done = events.map((e) => e.code);
          if (!allowedRadianEvents(done).includes(dto.code)) this.orderError(dto.code, done);
          const deadline = this.decision(events);
          if (dto.code === '031' && deadline && bogotaToday() > deadline) {
            throw new ConflictException({
              message: `Pasaron más de ${RADIAN_DECISION_BUSINESS_DAYS} días hábiles desde que recibiste la mercancía (plazo hasta ${deadline}): la factura quedó aceptada tácitamente y ya no se puede reclamar.`,
              code: 'RADIAN_DEADLINE_PASSED',
            });
          }
          // Consecutivo de eventos del comercio (bloqueo consultivo: sin números repetidos ni huecos).
          await tx.$queryRaw`SELECT 1 AS ok FROM (SELECT pg_advisory_xact_lock(hashtext(${`radian:${merchantId}`}))) AS l`;
          const last = await tx.receivedDocumentEvent.aggregate({ _max: { number: true } });
          const number = (last._max.number ?? 0) + 1;
          const issueDate = new Date();
          const environment = (profile?.environment ?? 'HABILITACION') as Environment;
          const supplier = d.supplier as unknown as ParsedInvoice['supplier'];
          const ev: RadianEventDocument = {
            id: randomUUID(),
            code: dto.code,
            reasonCode: dto.reason ?? null,
            note: dto.note ?? null,
            number,
            fullNumber: `RAD${number}`,
            issueDate,
            environment,
            sender: { idType: me.idType, idNumber: me.idNumber, dv: me.dv, name: me.name },
            receiver: { idType: (supplier.docType in { NIT: 1, CC: 1, CE: 1 } ? supplier.docType : 'NIT') as never, idNumber: d.supplierDocNumber, dv: d.supplierDv ?? undefined, name: d.supplierName },
            invoice: { number: d.number, cufe: d.cufe, issueDate: dateOnly(d.issueDate)!, typeCode: d.invoiceTypeCode ?? '01' },
            receivedBy: dto.code === '032' ? (dto.receivedBy ?? { idType: me.idType, idNumber: me.idNumber, name: me.name }) : null,
          };
          const r = await provider.sendReceptionEvent(ev, this.settings.providerContext(profile, null));
          if (r.status !== 'ACCEPTED') {
            const msg = r.errors.map((x) => `${x.code}: ${x.message}`).join(' · ') || 'La DIAN rechazó el evento sin detalle.';
            throw new UnprocessableEntityException({ message: `La DIAN no registró el evento: ${msg}`, code: 'RADIAN_REJECTED', errors: r.errors });
          }
          const xmlKey = `m/${merchantId}/einvoices/received/events/${ev.id}-${dto.code}.xml`;
          await this.storage.put(xmlKey, Buffer.from(r.xml, 'utf8'), 'application/xml');
          const created = await tx.receivedDocumentEvent.create({
            data: {
              id: ev.id,
              receivedDocumentId: id,
              code: dto.code,
              reasonCode: dto.reason ?? null,
              note: dto.note ?? null,
              number,
              fullNumber: ev.fullNumber,
              cude: r.cude,
              status: 'ACCEPTED',
              environment,
              providerName: provider.name,
              providerTrackingId: r.trackingId,
              dianResponse: r.dianResponse as never,
              xmlKey,
              userId: ctx().userId ?? null,
              issuedAt: issueDate,
            } as never,
          });
          await tx.receivedDocument.update({ where: { id }, data: { status: RADIAN_EVENT_STATUS[dto.code], ...(dto.code === '032' ? { goodsReceivedAt: issueDate } : {}) } });
          await this.audit.log('einvoicing.radian.event', 'ReceivedDocument', id, { status: d.status }, { code: dto.code, reason: dto.reason ?? null, fullNumber: ev.fullNumber, cude: r.cude, status: RADIAN_EVENT_STATUS[dto.code] }, tx);
          return created;
        },
        { timeout: 30_000, maxWait: 20_000 },
      );
      void event;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new ConflictException({ message: `Ya enviaste el evento "${RADIAN_EVENTS[dto.code].short}" para esta factura.`, code: 'RADIAN_DUPLICATE' });
      }
      if (e instanceof ProviderConfigError) throw new ConflictException({ message: e.message, code: 'PROVIDER_NOT_CONFIGURED' });
      if (e instanceof ProviderUnavailableError) throw new ServiceUnavailableException({ message: 'El proveedor tecnológico no responde. Intenta de nuevo en unos minutos.', code: 'PROVIDER_UNAVAILABLE' });
      if (e instanceof UnprocessableEntityException) {
        await this.audit.log('einvoicing.radian.rejected', 'ReceivedDocument', id, { status: before }, { code: dto.code, response: e.getResponse() });
      }
      throw e;
    }
    return this.detail(id);
  }
}
