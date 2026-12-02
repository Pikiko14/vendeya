import { BadRequestException, Injectable } from '@nestjs/common';
import type { TaxDeclaration } from '@prisma/client';
import { DECLARATION_STATUSES, fileDeclarationSchema, IVA_PERIODICITIES, parseTaxPeriod, payDeclarationSchema, TAX_MESSAGES, TAX_OBLIGATIONS, type TaxObligation } from '@vendeya/shared';
import { randomUUID } from 'node:crypto';
import { AccountingPostingService } from '../accounting/accounting-posting.service';
import type { RetentionPaymentData } from '../accounting/accounting-taxes.plans';
import { voucherDisplayNumber, type VoucherType } from '@vendeya/shared';
import { AuditService } from '../audit/audit.service';
import { ctx, requireMerchantId } from '../common/context';
import { PrismaService } from '../prisma/prisma.service';
import { detectType, processImage } from '../storage/images';
import { StorageService } from '../storage/storage.service';
import { TaxIvaService } from './taxes-iva.service';
import { TaxParamsService } from './taxes-params.service';
import { TaxProfileService } from './taxes-profile.service';
import { TaxWithholdingService } from './taxes-withholding.service';
import { dbDay, periodOrFail, taxBad, taxConflict, taxNotFound, toDbDate } from './taxes.util';

type Attachment = { id: string; key: string; name: string; kind: 'FORM' | 'RECEIPT' | 'OTHER'; contentType: string; uploadedAt: string };

/**
 * Registro de declaraciones por obligación y periodo: PENDING → FILED (número de formulario y fecha; IVA: cierre
 * contable automático) → PAID (fecha, valor y cuenta; comprobante de egreso automático). Idempotente con
 * AccountingSourceLog (`TAX_DECLARATION` · SETTLEMENT / TAX_PAYMENT). Adjuntos por el pipeline seguro de subidas.
 */
@Injectable()
export class TaxDeclarationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly iva: TaxIvaService,
    private readonly withholding: TaxWithholdingService,
    private readonly profile: TaxProfileService,
    private readonly params: TaxParamsService,
    private readonly posting: AccountingPostingService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
  ) {}

  private obligationOf(o: string): TaxObligation {
    const k = String(o ?? '').toUpperCase();
    if (k !== 'IVA' && k !== 'RETENCION') taxBad('Obligación inválida (IVA o RETENCION)', 'INVALID_OBLIGATION');
    return k;
  }

  private periodFor(obligation: TaxObligation, period: string) {
    return periodOrFail(period, obligation === 'RETENCION' ? ['MONTH'] : ['BIMESTER', 'QUADRIMESTER']);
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
      updatedAt: d.updatedAt,
    };
  }

  async list(q: { obligation?: string; year?: string; status?: string }) {
    const where: Record<string, unknown> = {};
    if (q.obligation) where.obligation = this.obligationOf(q.obligation);
    if (q.year && /^\d{4}$/.test(q.year)) where.period = { startsWith: `${q.year}-` };
    if (q.status && q.status in DECLARATION_STATUSES) where.status = q.status;
    const rows = await this.prisma.db.taxDeclaration.findMany({ where, orderBy: [{ period: 'desc' }, { obligation: 'asc' }], take: 200 });
    return Promise.all(rows.map((r) => this.view(r)));
  }

  async get(obligationIn: string, period: string) {
    const obligation = this.obligationOf(obligationIn);
    const p = this.periodFor(obligation, period);
    const d = await this.prisma.db.taxDeclaration.findFirst({ where: { obligation, period: p.key } });
    if (d) return this.view(d);
    const profile = await this.profile.resolved();
    const due = await this.params.dueDate(obligation, p.key, profile);
    return { id: null, obligation, obligationLabel: TAX_OBLIGATIONS[obligation].label, period: p.key, periodLabel: p.label, status: 'PENDING', statusLabel: DECLARATION_STATUSES.PENDING.label, dueDate: due?.dueDate ?? null, attachments: [], casillas: [] };
  }

  private async posted(id: string, kind: 'SETTLEMENT' | 'TAX_PAYMENT') {
    const r = await this.posting.processSource({ sourceType: 'TAX_DECLARATION', sourceId: id, kind });
    return r;
  }

  /** Registra la presentación: guarda una copia del borrador (casillas) y, en IVA, hace el cierre contable. */
  async file(obligationIn: string, period: string, body: unknown) {
    const obligation = this.obligationOf(obligationIn);
    const p = this.periodFor(obligation, period);
    const dto = fileDeclarationSchema.parse(body);
    const profile = await this.profile.resolved();
    if (!profile.nit) taxBad(TAX_MESSAGES.PROFILE_REQUIRED, 'TAX_PROFILE_REQUIRED');
    const existing = await this.prisma.db.taxDeclaration.findFirst({ where: { obligation, period: p.key } });
    if (existing && existing.status !== 'PENDING') taxConflict(TAX_MESSAGES.ALREADY_FILED, 'ALREADY_FILED');
    if (dto.filedAt < p.toExclusive) taxBad('La fecha de presentación debe ser posterior al fin del periodo', 'FILED_BEFORE_PERIOD_END');
    if (obligation === 'IVA' && profile.periodicityConfirmed && profile.periodicity && IVA_PERIODICITIES[profile.periodicity].prefix !== p.code[0]) taxBad(TAX_MESSAGES.PERIOD_MISMATCH, 'PERIOD_MISMATCH');
    const overrides = Object.fromEntries(Object.entries(dto.casillas ?? {}).map(([k, v]) => [Number(k), v]));
    let values: Record<string, unknown>;
    let amountDue: number;
    let saldoAFavor = 0;
    let formVersion: string;
    if (obligation === 'IVA') {
      const l = await this.iva.liquidation(p.key, { reteIvaPeriods: dto.reteIvaPeriods });
      const casillas = l.form.casillas.map((c) => (c.number in overrides ? { ...c, value: overrides[c.number]!, overridden: true } : c));
      const c = (n: number) => casillas.find((x) => x.number === n)?.value ?? 0;
      amountDue = dto.amountDue ?? c(88);
      saldoAFavor = dto.saldoAFavor ?? (c(93) || c(89));
      formVersion = l.form.version;
      values = { casillas, values: l.values, totals: l.totals, reteIvaApplied: l.reteIvaApplied, previousBalance: l.previousBalance, settlement: l.settlement, reconciliation: { balanced: l.reconciliation.balanced, complete: l.reconciliation.complete, messages: l.reconciliation.messages } };
    } else {
      const l = await this.withholding.liquidation(p.key);
      const casillas = l.form.casillas.map((c) => (c.number in overrides ? { ...c, value: overrides[c.number]!, overridden: true } : c));
      amountDue = dto.amountDue ?? casillas.find((x) => x.number === 87)?.value ?? 0;
      formVersion = l.form.version;
      const payment: RetentionPaymentData = { lines: l.liabilities.map((x) => ({ accountId: x.accountId, thirdPartyId: x.thirdPartyId, amount: x.amount })) };
      values = { casillas, values: l.values, totals: l.totals, payment, reconciliation: { balanced: l.reconciliation.balanced, complete: l.reconciliation.complete, messages: l.reconciliation.messages } };
    }
    const due = await this.params.dueDate(obligation, p.key, profile);
    const data = {
      status: 'FILED',
      formNumber: dto.formNumber,
      filedAt: toDbDate(dto.filedAt),
      filedById: ctx().userId ?? null,
      formVersion,
      values: values as never,
      amountDue,
      saldoAFavor,
      dueDate: due ? toDbDate(due.dueDate) : null,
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
        d = await this.prisma.db.taxDeclaration.create({ data: { obligation, period: p.key, ...data } as never });
      } catch {
        taxConflict(TAX_MESSAGES.ALREADY_FILED, 'ALREADY_FILED');
      }
    }
    await this.audit.log('taxes.declaration.file', 'TaxDeclaration', d.id, existing, { obligation, period: p.key, formNumber: dto.formNumber, filedAt: dto.filedAt, amountDue, saldoAFavor, overrides: dto.casillas ?? null });
    let posting: unknown = null;
    if (obligation === 'IVA') {
      const r = await this.posted(d.id, 'SETTLEMENT');
      posting = r;
      if (r.voucherId) d = await this.prisma.db.taxDeclaration.update({ where: { id: d.id }, data: { settlementVoucherId: r.voucherId } });
    }
    return { ...(await this.view(d)), posting };
  }

  /** Registra el pago: valor = valor a pagar + intereses; genera el comprobante de egreso (idempotente). */
  async pay(obligationIn: string, period: string, body: unknown) {
    const obligation = this.obligationOf(obligationIn);
    const p = this.periodFor(obligation, period);
    const dto = payDeclarationSchema.parse(body);
    const d0 = await this.prisma.db.taxDeclaration.findFirst({ where: { obligation, period: p.key } });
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
  async repost(obligationIn: string, period: string) {
    const obligation = this.obligationOf(obligationIn);
    const p = this.periodFor(obligation, period);
    const d = await this.prisma.db.taxDeclaration.findFirst({ where: { obligation, period: p.key } });
    if (!d || d.status === 'PENDING') taxConflict(TAX_MESSAGES.NOT_FILED, 'NOT_FILED');
    const out: Record<string, unknown> = {};
    const data: Record<string, string> = {};
    if (obligation === 'IVA') {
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

  async attach(obligationIn: string, period: string, kindIn: string | undefined, file: Express.Multer.File | undefined) {
    const obligation = this.obligationOf(obligationIn);
    const p = this.periodFor(obligation, period);
    const kind = (['FORM', 'RECEIPT', 'OTHER'] as const).find((k) => k === String(kindIn ?? 'OTHER').toUpperCase()) ?? 'OTHER';
    if (!file?.buffer?.length) throw new BadRequestException({ message: 'Adjunta el PDF del formulario o del recibo (o una foto JPG, PNG o WebP)', code: 'FILE_REQUIRED' });
    const type = detectType(file.buffer);
    if (type !== 'pdf' && type !== 'jpeg' && type !== 'png' && type !== 'webp') throw new BadRequestException({ message: 'Solo PDF o imágenes JPG, PNG o WebP', code: 'FILE_TYPE' });
    let d = await this.prisma.db.taxDeclaration.findFirst({ where: { obligation, period: p.key } });
    if (!d) d = await this.prisma.db.taxDeclaration.create({ data: { obligation, period: p.key } as never });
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
  async attachmentUrl(obligationIn: string, period: string, attachmentId: string) {
    const obligation = this.obligationOf(obligationIn);
    const p = this.periodFor(obligation, period);
    const d = await this.prisma.db.taxDeclaration.findFirst({ where: { obligation, period: p.key } });
    const att = ((d?.attachments ?? []) as Attachment[]).find((a) => a.id === attachmentId);
    if (!att) taxNotFound('No encontramos ese adjunto', 'ATTACHMENT_NOT_FOUND');
    return { url: await this.storage.signedUrl(att.key, 'private'), name: att.name, contentType: att.contentType };
  }
}
