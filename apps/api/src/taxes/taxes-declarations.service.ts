import { BadRequestException, Injectable } from '@nestjs/common';
import type { TaxDeclaration } from '@prisma/client';
import { DECLARATION_STATUSES, fileDeclarationSchema, IVA_PERIODICITIES, parseTaxPeriod, payDeclarationSchema, TAX_B_MESSAGES, TAX_MESSAGES, TAX_OBLIGATION_KEYS, TAX_OBLIGATIONS, type TaxObligation, type TaxPeriod } from '@vendeya/shared';
import { randomUUID } from 'node:crypto';
import { AccountingPostingService } from '../accounting/accounting-posting.service';
import type { RetentionPaymentData } from '../accounting/accounting-taxes.plans';
import { voucherDisplayNumber, type VoucherType } from '@vendeya/shared';
import { AuditService } from '../audit/audit.service';
import { ctx, requireMerchantId } from '../common/context';
import { FiscalProfileService } from '../fiscal/fiscal-profile.service';
import { PrismaService } from '../prisma/prisma.service';
import { detectType, processImage } from '../storage/images';
import { StorageService } from '../storage/storage.service';
import { TaxIncService } from './taxes-inc.service';
import { TaxIvaService } from './taxes-iva.service';
import { TaxLocalService } from './taxes-local.service';
import { obligationLink } from './taxes-obligations-b.service';
import { TaxParamsService } from './taxes-params.service';
import { TaxProfileService } from './taxes-profile.service';
import { TaxSimpleService } from './taxes-simple.service';
import { TaxWithholdingService } from './taxes-withholding.service';
import { dbDay, periodOrFail, taxBad, taxConflict, taxNotFound, toDbDate } from './taxes.util';

type Attachment = { id: string; key: string; name: string; kind: 'FORM' | 'RECEIPT' | 'OTHER'; contentType: string; uploadedAt: string };
type Casilla = { number: number; label: string; section: string; value: number; verified?: boolean; note?: string; overridden?: boolean };

/** Obligaciones con asiento al presentar (cierre): IVA, ICA y SIMPLE anual. Las demás solo generan el egreso al pagar. */
const SETTLES = new Set<TaxObligation>(['IVA', 'ICA', 'SIMPLE_ANUAL']);
const MUNICIPAL = new Set<TaxObligation>(['ICA', 'RETEICA']);

/**
 * Registro de declaraciones por obligación, periodo y municipio (ICA/ReteICA): PENDING → FILED (número de formulario
 * y fecha; IVA, ICA y SIMPLE anual: asiento automático) → PAID (fecha, valor y cuenta; comprobante de egreso
 * automático). Idempotente con AccountingSourceLog (`TAX_DECLARATION` · SETTLEMENT / TAX_PAYMENT).
 */
@Injectable()
export class TaxDeclarationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly iva: TaxIvaService,
    private readonly withholding: TaxWithholdingService,
    private readonly local: TaxLocalService,
    private readonly inc: TaxIncService,
    private readonly simple: TaxSimpleService,
    private readonly profile: TaxProfileService,
    private readonly params: TaxParamsService,
    private readonly posting: AccountingPostingService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    private readonly fiscal: FiscalProfileService,
  ) {}

  private obligationOf(o: string): TaxObligation {
    const k = String(o ?? '').toUpperCase() as TaxObligation;
    if (!TAX_OBLIGATION_KEYS.includes(k)) taxBad(`Obligación inválida (${TAX_OBLIGATION_KEYS.join(', ')})`, 'INVALID_OBLIGATION');
    return k;
  }

  private periodFor(obligation: TaxObligation, period: string): TaxPeriod {
    const kinds: Record<TaxObligation, Array<TaxPeriod['kind']>> = {
      IVA: ['BIMESTER', 'QUADRIMESTER', 'YEAR'],
      RETENCION: ['MONTH'],
      ICA: ['BIMESTER', 'YEAR'],
      RETEICA: ['BIMESTER', 'MONTH'],
      INC: ['BIMESTER'],
      SIMPLE_ANTICIPO: ['BIMESTER'],
      SIMPLE_ANUAL: ['YEAR'],
    };
    return periodOrFail(period, kinds[obligation]);
  }

  /** Municipio de la declaración: obligatorio (5 dígitos) en ICA y ReteICA; '' en las nacionales. */
  private jurisdictionFor(obligation: TaxObligation, j: string | undefined | null): string {
    if (!MUNICIPAL.has(obligation)) return '';
    const v = String(j ?? '').trim();
    if (!/^\d{5}$/.test(v)) taxBad(TAX_B_MESSAGES.JURISDICTION_REQUIRED, 'JURISDICTION_REQUIRED');
    return v;
  }

  async view(d: TaxDeclaration) {
    const vouchers = await this.prisma.db.accountingVoucher.findMany({ where: { id: { in: [d.settlementVoucherId, d.paymentVoucherId].filter((x): x is string => !!x) } }, select: { id: true, type: true, number: true, totalDebit: true } });
    const v = (id: string | null) => {
      const x = vouchers.find((y) => y.id === id);
      return x ? { id: x.id, number: voucherDisplayNumber(x.type as VoucherType, x.number), total: x.totalDebit, link: `/contabilidad/movimientos/${x.id}` } : null;
    };
    const p = parseTaxPeriod(d.period);
    const values = (d.values ?? {}) as { casillas?: unknown; reteIvaApplied?: Record<string, number>; formVersion?: string };
    return {
      id: d.id,
      obligation: d.obligation,
      obligationLabel: TAX_OBLIGATIONS[d.obligation as TaxObligation]?.label ?? d.obligation,
      period: d.period,
      periodLabel: p?.label ?? d.period,
      jurisdiction: d.jurisdiction || null,
      jurisdictionName: d.jurisdiction ? await this.params.cityName(d.jurisdiction) : null,
      status: d.status,
      statusLabel: DECLARATION_STATUSES[d.status as keyof typeof DECLARATION_STATUSES]?.label ?? d.status,
      dueDate: dbDay(d.dueDate),
      formVersion: d.formVersion,
      formNumber: d.formNumber,
      filedAt: dbDay(d.filedAt),
      amountDue: d.amountDue,
      saldoAFavor: d.saldoAFavor,
      paidAt: dbDay(d.paidAt),
      paidAmount: d.paidAmount,
      interest: d.interest,
      paidFromAccountId: d.paidFromAccountId,
      paidMethod: d.paidMethod,
      paymentReference: d.paymentReference,
      casillas: values.casillas ?? [],
      reteIvaApplied: values.reteIvaApplied ?? null,
      settlementVoucher: v(d.settlementVoucherId),
      paymentVoucher: v(d.paymentVoucherId),
      attachments: ((d.attachments ?? []) as Attachment[]).map(({ key: _k, ...a }) => a),
      notes: d.notes,
      link: obligationLink(d.obligation as TaxObligation, d.period, d.jurisdiction),
      updatedAt: d.updatedAt,
    };
  }

  async list(q: { obligation?: string; year?: string; status?: string; jurisdiction?: string }) {
    const where: Record<string, unknown> = {};
    if (q.obligation) where.obligation = this.obligationOf(q.obligation);
    if (q.year && /^\d{4}$/.test(q.year)) where.OR = [{ period: { startsWith: `${q.year}-` } }, { period: q.year }];
    if (q.status && q.status in DECLARATION_STATUSES) where.status = q.status;
    if (q.jurisdiction && /^\d{5}$/.test(q.jurisdiction)) where.jurisdiction = q.jurisdiction;
    const rows = await this.prisma.db.taxDeclaration.findMany({ where, orderBy: [{ period: 'desc' }, { obligation: 'asc' }], take: 200 });
    return Promise.all(rows.map((r) => this.view(r)));
  }

  private async dueFor(obligation: TaxObligation, p: TaxPeriod, jurisdiction: string): Promise<string | null> {
    if (obligation === 'ICA') return (await this.local.icaLiquidation(jurisdiction, p.key)).dueDate;
    if (obligation === 'RETEICA') return (await this.local.reteIcaLiquidation(jurisdiction, p.key)).dueDate;
    const profile = await this.profile.resolved();
    return (await this.params.dueDate(obligation, p.key, profile))?.dueDate ?? null;
  }

  async get(obligationIn: string, period: string, jurisdictionIn?: string) {
    const obligation = this.obligationOf(obligationIn);
    const p = this.periodFor(obligation, period);
    const jurisdiction = this.jurisdictionFor(obligation, jurisdictionIn);
    const d = await this.prisma.db.taxDeclaration.findFirst({ where: { obligation, period: p.key, jurisdiction } });
    if (d) return this.view(d);
    const dueDate = await this.dueFor(obligation, p, jurisdiction).catch(() => null);
    return { id: null, obligation, obligationLabel: TAX_OBLIGATIONS[obligation].label, period: p.key, periodLabel: p.label, jurisdiction: jurisdiction || null, jurisdictionName: jurisdiction ? await this.params.cityName(jurisdiction) : null, status: 'PENDING', statusLabel: DECLARATION_STATUSES.PENDING.label, dueDate, attachments: [], casillas: [], link: obligationLink(obligation, p.key, jurisdiction) };
  }

  private async posted(id: string, kind: 'SETTLEMENT' | 'TAX_PAYMENT') {
    return this.posting.processSource({ sourceType: 'TAX_DECLARATION', sourceId: id, kind });
  }

  private overridden(casillas: Casilla[], overrides: Record<number, number>) {
    return casillas.map((c) => (c.number in overrides ? { ...c, value: overrides[c.number]!, overridden: true } : c));
  }

  /** Registra la presentación: guarda una copia del borrador (casillas) y, en IVA, ICA y SIMPLE anual, el asiento. */
  async file(obligationIn: string, period: string, body: unknown, jurisdictionIn?: string) {
    const obligation = this.obligationOf(obligationIn);
    const p = this.periodFor(obligation, period);
    const jurisdiction = this.jurisdictionFor(obligation, jurisdictionIn);
    const dto = fileDeclarationSchema.parse(body);
    const profile = await this.profile.resolved();
    if (!profile.nit) taxBad(TAX_MESSAGES.PROFILE_REQUIRED, 'TAX_PROFILE_REQUIRED');
    const existing = await this.prisma.db.taxDeclaration.findFirst({ where: { obligation, period: p.key, jurisdiction } });
    if (existing && existing.status !== 'PENDING') taxConflict(TAX_MESSAGES.ALREADY_FILED, 'ALREADY_FILED');
    if (dto.filedAt < p.toExclusive) taxBad('La fecha de presentación debe ser posterior al fin del periodo', 'FILED_BEFORE_PERIOD_END');
    if (obligation === 'IVA') {
      const isSimple = (await this.fiscal.business()).taxRegime === 'SIMPLE';
      if (p.kind === 'YEAR' ? !isSimple : profile.periodicityConfirmed && profile.periodicity && IVA_PERIODICITIES[profile.periodicity].prefix !== p.code[0]) taxBad(TAX_MESSAGES.PERIOD_MISMATCH, 'PERIOD_MISMATCH');
    }
    const overrides = Object.fromEntries(Object.entries(dto.casillas ?? {}).map(([k, v]) => [Number(k), v]));
    let values: Record<string, unknown>;
    let amountDue: number;
    let saldoAFavor = 0;
    let formVersion: string;
    const c = (list: Casilla[], n: number) => list.find((x) => x.number === n)?.value ?? 0;
    switch (obligation) {
      case 'IVA': {
        const l = await this.iva.liquidation(p.key, { reteIvaPeriods: dto.reteIvaPeriods });
        const casillas = this.overridden(l.form.casillas, overrides);
        amountDue = dto.amountDue ?? c(casillas, 88);
        saldoAFavor = dto.saldoAFavor ?? (c(casillas, 93) || c(casillas, 89));
        formVersion = l.form.version;
        values = { casillas, values: l.values, totals: l.totals, reteIvaApplied: l.reteIvaApplied, previousBalance: l.previousBalance, settlement: l.settlement, reconciliation: { balanced: l.reconciliation.balanced, complete: l.reconciliation.complete, messages: l.reconciliation.messages } };
        break;
      }
      case 'RETENCION': {
        const l = await this.withholding.liquidation(p.key);
        const casillas = this.overridden(l.form.casillas, overrides);
        amountDue = dto.amountDue ?? c(casillas, 87);
        formVersion = l.form.version;
        const payment: RetentionPaymentData = { lines: l.liabilities.map((x) => ({ accountId: x.accountId, thirdPartyId: x.thirdPartyId, amount: x.amount })) };
        values = { casillas, values: l.values, totals: l.totals, payment, reconciliation: { balanced: l.reconciliation.balanced, complete: l.reconciliation.complete, messages: l.reconciliation.messages } };
        break;
      }
      case 'ICA': {
        const l = await this.local.icaLiquidation(jurisdiction, p.key);
        if (!l.form) taxBad(TAX_B_MESSAGES.CITY_NOT_LOADED, 'CITY_NOT_LOADED');
        const casillas = this.overridden(l.form.casillas, overrides);
        amountDue = dto.amountDue ?? c(casillas, 40);
        saldoAFavor = dto.saldoAFavor ?? c(casillas, 41);
        formVersion = `${jurisdiction}-${p.year}`;
        values = { casillas, values: l.values, totals: l.totals, settlement: l.settlement, establishments: l.establishments, periodicity: l.periodicity, messages: l.messages };
        break;
      }
      case 'RETEICA': {
        const l = await this.local.reteIcaLiquidation(jurisdiction, p.key);
        const casillas = this.overridden(l.form?.casillas ?? [], overrides);
        amountDue = dto.amountDue ?? (l.form ? c(casillas, 21) : l.result.toPay);
        formVersion = `${jurisdiction}-${p.year}`;
        values = { casillas, values: l.values, totals: l.totals, payment: { lines: l.liabilities }, reconciliation: l.reconciliation, messages: l.messages };
        break;
      }
      case 'INC': {
        const l = await this.inc.liquidation(p.key);
        const casillas = this.overridden(l.form.casillas, overrides);
        amountDue = dto.amountDue ?? c(casillas, 52);
        formVersion = l.form.version;
        values = { casillas, values: l.values, totals: l.totals, payment: l.payment, messages: l.messages };
        break;
      }
      case 'SIMPLE_ANTICIPO': {
        const l = await this.simple.anticipo(p.key);
        const casillas = this.overridden(l.form.casillas, overrides);
        amountDue = dto.amountDue ?? c(casillas, 30);
        formVersion = l.form.version;
        values = { casillas, values: l.values, totals: l.totals, ica: l.ica, payment: { lines: amountDue ? [{ role: 'simpleAdvance', thirdPartyId: null, amount: amountDue }] : [] }, messages: l.messages };
        break;
      }
      case 'SIMPLE_ANUAL': {
        const l = await this.simple.annual(p.key);
        const casillas = this.overridden(l.form.casillas, overrides);
        amountDue = dto.amountDue ?? c(casillas, 40);
        saldoAFavor = dto.saldoAFavor ?? c(casillas, 41);
        formVersion = l.form.version;
        values = { casillas, values: l.values, totals: l.totals, settlement: l.settlement, anticipos: l.anticipos, messages: l.messages };
        break;
      }
    }
    const dueDate = await this.dueFor(obligation, p, jurisdiction).catch(() => null);
    const data = {
      status: 'FILED',
      formNumber: dto.formNumber,
      filedAt: toDbDate(dto.filedAt),
      filedById: ctx().userId ?? null,
      formVersion,
      values: values as never,
      amountDue,
      saldoAFavor,
      dueDate: dueDate ? toDbDate(dueDate) : null,
      notes: dto.notes ?? null,
    };
    // Reclamo atómico: si dos personas registran a la vez, solo una pasa de PENDING a FILED.
    let d: TaxDeclaration;
    if (existing) {
      const n = await this.prisma.db.taxDeclaration.updateMany({ where: { id: existing.id, status: 'PENDING' }, data });
      if (!n.count) taxConflict(TAX_MESSAGES.ALREADY_FILED, 'ALREADY_FILED');
      d = (await this.prisma.db.taxDeclaration.findFirst({ where: { id: existing.id } }))!;
    } else {
      try {
        d = await this.prisma.db.taxDeclaration.create({ data: { obligation, period: p.key, jurisdiction, ...data } as never });
      } catch {
        taxConflict(TAX_MESSAGES.ALREADY_FILED, 'ALREADY_FILED');
      }
    }
    await this.audit.log('taxes.declaration.file', 'TaxDeclaration', d.id, existing, { obligation, period: p.key, jurisdiction: jurisdiction || null, formNumber: dto.formNumber, filedAt: dto.filedAt, amountDue, saldoAFavor, overrides: dto.casillas ?? null });
    let posting: unknown = null;
    if (SETTLES.has(obligation)) {
      const r = await this.posted(d.id, 'SETTLEMENT');
      posting = r;
      if (r.voucherId) d = await this.prisma.db.taxDeclaration.update({ where: { id: d.id }, data: { settlementVoucherId: r.voucherId } });
    }
    return { ...(await this.view(d)), posting };
  }

  /** Registra el pago: valor = valor a pagar + intereses; genera el comprobante de egreso (idempotente). */
  async pay(obligationIn: string, period: string, body: unknown, jurisdictionIn?: string) {
    const obligation = this.obligationOf(obligationIn);
    const p = this.periodFor(obligation, period);
    const jurisdiction = this.jurisdictionFor(obligation, jurisdictionIn);
    const dto = payDeclarationSchema.parse(body);
    const d0 = await this.prisma.db.taxDeclaration.findFirst({ where: { obligation, period: p.key, jurisdiction } });
    if (!d0 || d0.status === 'PENDING') taxConflict(TAX_MESSAGES.NOT_FILED, 'NOT_FILED');
    if (d0.status === 'PAID') taxConflict(TAX_MESSAGES.ALREADY_PAID, 'ALREADY_PAID');
    if (d0.amountDue <= 0) taxConflict(TAX_MESSAGES.NOTHING_TO_PAY, 'NOTHING_TO_PAY');
    const interest = dto.interest ?? 0;
    if (dto.amount !== d0.amountDue + interest) taxBad(TAX_MESSAGES.AMOUNT_MISMATCH, 'AMOUNT_MISMATCH', { amountDue: d0.amountDue, interest, expected: d0.amountDue + interest });
    if (d0.filedAt && dto.paidAt < dbDay(d0.filedAt)!) taxBad('La fecha de pago no puede ser anterior a la presentación', 'PAID_BEFORE_FILED');
    if (dto.fromAccountId) {
      const a = await this.prisma.db.accountingAccount.findFirst({ where: { id: dto.fromAccountId } });
      if (!a || !a.postable || !/^11/.test(a.code)) taxBad('Elige una cuenta de caja, banco o billetera (auxiliar 11…)', 'INVALID_ACCOUNT');
    }
    const n = await this.prisma.db.taxDeclaration.updateMany({
      where: { id: d0.id, status: 'FILED' },
      data: { status: 'PAID', paidAt: toDbDate(dto.paidAt), paidAmount: dto.amount, interest, paidFromAccountId: dto.fromAccountId ?? null, paidMethod: dto.method ?? (dto.fromAccountId ? null : 'TRANSFER'), paymentReference: dto.reference ?? null, paidById: ctx().userId ?? null },
    });
    if (!n.count) taxConflict(TAX_MESSAGES.ALREADY_PAID, 'ALREADY_PAID');
    await this.audit.log('taxes.declaration.pay', 'TaxDeclaration', d0.id, { status: d0.status }, { paidAt: dto.paidAt, amount: dto.amount, interest, fromAccountId: dto.fromAccountId ?? null, method: dto.method ?? null });
    const r = await this.posted(d0.id, 'TAX_PAYMENT');
    let d = (await this.prisma.db.taxDeclaration.findFirst({ where: { id: d0.id } }))!;
    if (r.voucherId) d = await this.prisma.db.taxDeclaration.update({ where: { id: d.id }, data: { paymentVoucherId: r.voucherId } });
    return { ...(await this.view(d)), posting: r };
  }

  /** Reintenta los asientos (si quedaron pendientes por un mes cerrado o una cuenta inactiva). Idempotente. */
  async repost(obligationIn: string, period: string, jurisdictionIn?: string) {
    const obligation = this.obligationOf(obligationIn);
    const p = this.periodFor(obligation, period);
    const jurisdiction = this.jurisdictionFor(obligation, jurisdictionIn);
    const d = await this.prisma.db.taxDeclaration.findFirst({ where: { obligation, period: p.key, jurisdiction } });
    if (!d || d.status === 'PENDING') taxConflict(TAX_MESSAGES.NOT_FILED, 'NOT_FILED');
    const out: Record<string, unknown> = {};
    const data: Record<string, string> = {};
    if (SETTLES.has(obligation)) {
      const s = await this.posted(d.id, 'SETTLEMENT');
      out.settlement = s;
      if (s.voucherId) data.settlementVoucherId = s.voucherId;
    }
    if (d.status === 'PAID') {
      const s = await this.posted(d.id, 'TAX_PAYMENT');
      out.payment = s;
      if (s.voucherId) data.paymentVoucherId = s.voucherId;
    }
    const updated = Object.keys(data).length ? await this.prisma.db.taxDeclaration.update({ where: { id: d.id }, data }) : d;
    return { ...(await this.view(updated)), posting: out };
  }

  // ───── Adjuntos (formulario presentado, recibo de pago) ─────

  async attach(obligationIn: string, period: string, kindIn: string | undefined, file: Express.Multer.File | undefined, jurisdictionIn?: string) {
    const obligation = this.obligationOf(obligationIn);
    const p = this.periodFor(obligation, period);
    const jurisdiction = this.jurisdictionFor(obligation, jurisdictionIn);
    const kind = (['FORM', 'RECEIPT', 'OTHER'] as const).find((k) => k === String(kindIn ?? 'OTHER').toUpperCase()) ?? 'OTHER';
    if (!file?.buffer?.length) throw new BadRequestException({ message: 'Adjunta el PDF del formulario o del recibo (o una foto JPG, PNG o WebP)', code: 'FILE_REQUIRED' });
    const type = detectType(file.buffer);
    if (type !== 'pdf' && type !== 'jpeg' && type !== 'png' && type !== 'webp') throw new BadRequestException({ message: 'Solo PDF o imágenes JPG, PNG o WebP', code: 'FILE_TYPE' });
    let d = await this.prisma.db.taxDeclaration.findFirst({ where: { obligation, period: p.key, jurisdiction } });
    if (!d) d = await this.prisma.db.taxDeclaration.create({ data: { obligation, period: p.key, jurisdiction } as never });
    const list = (d.attachments ?? []) as Attachment[];
    if (list.length >= 10) taxConflict('Máximo 10 adjuntos por declaración', 'ATTACHMENT_LIMIT');
    const merchantId = requireMerchantId();
    const name = String(file.originalname ?? 'soporte').replace(/[^\w .()-]/g, '').slice(0, 80) || 'soporte';
    let att: Attachment;
    const id = randomUUID();
    if (type === 'pdf') {
      if (file.buffer.length > 5 * 1024 * 1024) throw new BadRequestException({ message: 'El archivo supera 5 MB', code: 'FILE_TOO_LARGE' });
      const key = `m/${merchantId}/taxes/${id}.pdf`;
      await this.storage.put(key, file.buffer, 'application/pdf');
      att = { id, key, name, kind, contentType: 'application/pdf', uploadedAt: new Date().toISOString() };
    } else {
      const img = await processImage(file.buffer, 1600);
      const key = `m/${merchantId}/taxes/${id}.webp`;
      await this.storage.put(key, img.main, 'image/webp');
      att = { id, key, name, kind, contentType: 'image/webp', uploadedAt: new Date().toISOString() };
    }
    const updated = await this.prisma.db.taxDeclaration.update({ where: { id: d.id }, data: { attachments: [...list, att] as never } });
    await this.audit.log('taxes.declaration.attach', 'TaxDeclaration', d.id, null, { key: att.key, kind, contentType: att.contentType });
    return this.view(updated);
  }

  /** URL firmada de corta vigencia (5 minutos) del adjunto. */
  async attachmentUrl(obligationIn: string, period: string, attachmentId: string, jurisdictionIn?: string) {
    const obligation = this.obligationOf(obligationIn);
    const p = this.periodFor(obligation, period);
    const jurisdiction = this.jurisdictionFor(obligation, jurisdictionIn);
    const d = await this.prisma.db.taxDeclaration.findFirst({ where: { obligation, period: p.key, jurisdiction } });
    const att = ((d?.attachments ?? []) as Attachment[]).find((a) => a.id === attachmentId);
    if (!att) taxNotFound('No encontramos ese adjunto', 'ATTACHMENT_NOT_FOUND');
    return { url: await this.storage.signedUrl(att.key, 'private'), name: att.name, contentType: att.contentType };
  }
}
