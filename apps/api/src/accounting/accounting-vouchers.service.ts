import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { AccountingEntry, AccountingVoucher } from '@prisma/client';
import {
  ACCOUNTING_MESSAGES,
  PERIOD_STATUSES,
  reasonSchema,
  SOURCE_KINDS,
  SOURCE_TYPES,
  VOUCHER_STATUSES,
  VOUCHER_TYPE_KEYS,
  VOUCHER_TYPES,
  voucherDisplayNumber,
  voucherSchema,
  voucherUpdateSchema,
  type PeriodStatus,
  type SourceKind,
  type SourceType,
  type VoucherStatus,
  type VoucherType,
} from '@vendeya/shared';
import { randomUUID } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import { ctx, requireMerchantId } from '../common/context';
import { pageArgs, paged } from '../common/pagination';
import { PrismaService } from '../prisma/prisma.service';
import { detectType, processImage } from '../storage/images';
import { StorageService } from '../storage/storage.service';
import { AccountingCoreService, type LineSpec } from './accounting-core.service';
import { AccountingSetupService } from './accounting-setup.service';
import { accountingConflict, bogotaDay, dayRange, dayStart, monthName, normalizePeriod, periodOf } from './accounting.util';

type Attachment = { key: string; name: string; contentType: string; uploadedAt: string };
type VoucherWithEntries = AccountingVoucher & { entries: AccountingEntry[] };

/** Comprobantes (manuales y automáticos), reversos, adjuntos y periodos mensuales. */
@Injectable()
export class AccountingVouchersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly core: AccountingCoreService,
    private readonly setup: AccountingSetupService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
  ) {}

  // ───────────── Vistas ─────────────

  summaryView(v: AccountingVoucher) {
    const type = v.type as VoucherType;
    return {
      id: v.id,
      type,
      typeLabel: VOUCHER_TYPES[type]?.label ?? type,
      typeFriendly: VOUCHER_TYPES[type]?.friendly ?? type,
      number: v.number,
      displayNumber: voucherDisplayNumber(type, v.number),
      status: v.status,
      statusLabel: VOUCHER_STATUSES[v.status as VoucherStatus] ?? v.status,
      date: bogotaDay(v.date),
      period: v.period,
      description: v.description,
      totalDebit: v.totalDebit,
      totalCredit: v.totalCredit,
      automatic: !!v.sourceType,
      source: v.sourceType
        ? { type: v.sourceType, id: v.sourceId, kind: v.sourceKind, label: `${SOURCE_KINDS[v.sourceKind as SourceKind] ?? v.sourceKind} · ${SOURCE_TYPES[v.sourceType as SourceType] ?? v.sourceType}` }
        : null,
      reversalOfId: v.reversalOfId,
      reversedById: v.reversedById,
      reverseReason: v.reverseReason,
      createdAt: v.createdAt,
      postedAt: v.postedAt,
    };
  }

  async detailView(v: VoucherWithEntries) {
    const accIds = [...new Set(v.entries.map((e) => e.accountId))];
    const tpIds = [...new Set(v.entries.map((e) => e.thirdPartyId).filter((x): x is string => !!x))];
    const ccIds = [...new Set(v.entries.map((e) => e.costCenterId).filter((x): x is string => !!x))];
    const [accounts, tps, ccs, linked] = await Promise.all([
      this.prisma.db.accountingAccount.findMany({ where: { id: { in: accIds } }, select: { id: true, code: true, name: true, friendlyName: true } }),
      tpIds.length ? this.prisma.db.accountingThirdParty.findMany({ where: { id: { in: tpIds } }, select: { id: true, name: true, docNumber: true, docType: true } }) : [],
      ccIds.length ? this.prisma.db.accountingCostCenter.findMany({ where: { id: { in: ccIds } }, select: { id: true, code: true, name: true } }) : [],
      this.prisma.db.accountingVoucher.findMany({ where: { id: { in: [v.reversalOfId, v.reversedById].filter((x): x is string => !!x) } }, select: { id: true, type: true, number: true } }),
    ]);
    const am = new Map(accounts.map((a) => [a.id, a]));
    const tm = new Map(tps.map((t) => [t.id, t]));
    const cm = new Map(ccs.map((c) => [c.id, c]));
    const lm = new Map(linked.map((l) => [l.id, voucherDisplayNumber(l.type as VoucherType, l.number)]));
    const attachments = await Promise.all(
      ((v.attachments ?? []) as Attachment[]).map(async (a) => ({ ...a, url: await this.storage.signedUrl(a.key, 'private').catch(() => null) })),
    );
    return {
      ...this.summaryView(v),
      reversalOfNumber: v.reversalOfId ? (lm.get(v.reversalOfId) ?? null) : null,
      reversedByNumber: v.reversedById ? (lm.get(v.reversedById) ?? null) : null,
      attachments,
      lines: v.entries
        .sort((a, b) => a.lineNo - b.lineNo)
        .map((e) => {
          const a = am.get(e.accountId);
          const t = e.thirdPartyId ? tm.get(e.thirdPartyId) : undefined;
          const c = e.costCenterId ? cm.get(e.costCenterId) : undefined;
          return {
            id: e.id,
            lineNo: e.lineNo,
            accountId: e.accountId,
            accountCode: a?.code ?? '',
            accountName: a?.name ?? '',
            friendlyName: a?.friendlyName ?? a?.name ?? '',
            thirdPartyId: e.thirdPartyId,
            thirdPartyName: t?.name ?? null,
            thirdPartyDocument: t?.docNumber ?? null,
            costCenterId: e.costCenterId,
            costCenterName: c ? `${c.code} · ${c.name}` : null,
            debit: e.debit,
            credit: e.credit,
            description: e.description,
          };
        }),
    };
  }

  private async load(id: string): Promise<VoucherWithEntries> {
    const v = await this.prisma.db.accountingVoucher.findFirst({ where: { id }, include: { entries: true } });
    if (!v) throw new NotFoundException({ message: 'No encontramos ese movimiento contable', code: 'VOUCHER_NOT_FOUND' });
    return v;
  }

  // ───────────── Consultas ─────────────

  async list(q: Record<string, string | undefined>) {
    const { skip, take, page, pageSize } = pageArgs({ page: Number(q.page) || 1, pageSize: Number(q.pageSize) || 20 });
    const term = (q.q ?? '').trim().slice(0, 80);
    const numberMatch = /^(?:[A-Z]{1,2}-)?0*(\d{1,9})$/i.exec(term);
    const range = q.from || q.to ? dayRange(q.from, q.to) : null;
    const where = {
      ...(q.type && (VOUCHER_TYPE_KEYS as readonly string[]).includes(q.type) ? { type: q.type } : {}),
      ...(q.status === 'DRAFT' || q.status === 'POSTED' ? { status: q.status } : {}),
      ...(q.source === 'auto' ? { sourceType: { not: null } } : q.source === 'manual' ? { sourceType: null } : {}),
      ...(range ? { date: { gte: range.gte, lt: range.lt } } : {}),
      ...(term ? { OR: [{ description: { contains: term, mode: 'insensitive' as const } }, ...(numberMatch ? [{ number: Number(numberMatch[1]) }] : [])] } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.db.accountingVoucher.findMany({ where, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }], skip, take }),
      this.prisma.db.accountingVoucher.count({ where }),
    ]);
    return paged(items.map((v) => this.summaryView(v)), total, page, pageSize);
  }

  async get(id: string) {
    return this.detailView(await this.load(id));
  }

  // ───────────── Manuales: borrador → contabilizado ─────────────

  async create(body: unknown) {
    await this.setup.assertConfigured();
    const dto = voucherSchema.parse(body);
    const totals = this.core.assertBalanced(dto.lines as LineSpec[], 'manual');
    const date = dayStart(dto.date);
    const v = await this.prisma.tx(async (tx) => {
      await this.core.validateLines(tx, dto.lines as LineSpec[], 'manual');
      const created = await tx.accountingVoucher.create({
        data: { type: dto.type, status: 'DRAFT', date, period: periodOf(date), description: dto.description, totalDebit: totals.totalDebit, totalCredit: totals.totalCredit, createdById: ctx().userId ?? null } as never,
      });
      await this.core.insertLines(tx, created.id, date, dto.lines as LineSpec[]);
      return created;
    });
    await this.audit.log('accounting.voucher.create', 'AccountingVoucher', v.id, null, { type: dto.type, date: dto.date, total: totals.totalDebit, lines: dto.lines.length });
    return this.get(v.id);
  }

  async update(id: string, body: unknown) {
    const dto = voucherUpdateSchema.parse(body);
    const v = await this.load(id);
    if (v.status !== 'DRAFT') accountingConflict(ACCOUNTING_MESSAGES.POSTED_IMMUTABLE, 'VOUCHER_POSTED');
    const date = dto.date ? dayStart(dto.date) : v.date;
    const lines: LineSpec[] = dto.lines ?? v.entries.sort((a, b) => a.lineNo - b.lineNo).map((e) => ({ accountId: e.accountId, debit: e.debit, credit: e.credit, thirdPartyId: e.thirdPartyId, costCenterId: e.costCenterId, description: e.description }));
    const totals = this.core.assertBalanced(lines, 'manual');
    await this.prisma.tx(async (tx) => {
      await this.core.validateLines(tx, lines, 'manual');
      const c = await tx.accountingVoucher.updateMany({
        where: { id, status: 'DRAFT' },
        data: { type: dto.type ?? v.type, date, period: periodOf(date), description: dto.description ?? v.description, totalDebit: totals.totalDebit, totalCredit: totals.totalCredit },
      });
      if (c.count !== 1) accountingConflict(ACCOUNTING_MESSAGES.POSTED_IMMUTABLE, 'VOUCHER_POSTED');
      await tx.accountingEntry.deleteMany({ where: { voucherId: id } });
      await this.core.insertLines(tx, id, date, lines);
    });
    await this.audit.log('accounting.voucher.update', 'AccountingVoucher', id, { date: bogotaDay(v.date), total: v.totalDebit }, { ...dto, lines: lines.length });
    return this.get(id);
  }

  async post(id: string) {
    const v = await this.prisma.tx((tx) => this.core.postDraft(tx, id), { timeout: 30_000, maxWait: 20_000 });
    await this.audit.log('accounting.voucher.post', 'AccountingVoucher', id, { status: 'DRAFT' }, { status: 'POSTED', number: v.number, type: v.type, total: v.totalDebit });
    return this.get(id);
  }

  async reverse(id: string, body: unknown) {
    const { reason } = reasonSchema.parse(body);
    const r = await this.prisma.tx((tx) => this.core.reverse(tx, id, reason), { timeout: 30_000, maxWait: 20_000 });
    await this.audit.log('accounting.voucher.reverse', 'AccountingVoucher', id, { number: r.original.number, type: r.original.type }, { reversalId: r.reversal.id, reversalNumber: r.reversal.number, reason });
    return this.get(r.reversal.id);
  }

  async remove(id: string) {
    const v = await this.load(id);
    if (v.status !== 'DRAFT') accountingConflict('Un movimiento contabilizado no se elimina: revérsalo.', 'VOUCHER_POSTED');
    const c = await this.prisma.db.accountingVoucher.deleteMany({ where: { id, status: 'DRAFT' } });
    if (c.count !== 1) accountingConflict('Un movimiento contabilizado no se elimina: revérsalo.', 'VOUCHER_POSTED');
    await this.audit.log('accounting.voucher.delete', 'AccountingVoucher', id, { description: v.description, total: v.totalDebit }, null);
    return { ok: true };
  }

  /** Soporte del comprobante (foto re-procesada sin metadatos o PDF validado por firma). */
  async attach(id: string, file: Express.Multer.File | undefined) {
    const v = await this.load(id);
    if (!file?.buffer?.length) throw new BadRequestException({ message: 'Adjunta una imagen (JPG, PNG, WebP) o un PDF', code: 'FILE_REQUIRED' });
    const list = (v.attachments ?? []) as Attachment[];
    if (list.length >= 10) accountingConflict('Máximo 10 adjuntos por movimiento', 'ATTACHMENT_LIMIT');
    const merchantId = requireMerchantId();
    const type = detectType(file.buffer);
    let att: Attachment;
    const name = String(file.originalname ?? 'soporte').replace(/[^\w .()-]/g, '').slice(0, 80) || 'soporte';
    if (type === 'pdf') {
      if (file.buffer.length > 5 * 1024 * 1024) throw new BadRequestException({ message: 'El archivo supera 5 MB', code: 'FILE_TOO_LARGE' });
      const key = `m/${merchantId}/accounting/${randomUUID()}.pdf`;
      await this.storage.put(key, file.buffer, 'application/pdf');
      att = { key, name, contentType: 'application/pdf', uploadedAt: new Date().toISOString() };
    } else {
      const img = await processImage(file.buffer, 1600);
      const key = `m/${merchantId}/accounting/${randomUUID()}.webp`;
      await this.storage.put(key, img.main, 'image/webp');
      att = { key, name, contentType: 'image/webp', uploadedAt: new Date().toISOString() };
    }
    await this.prisma.db.accountingVoucher.update({ where: { id }, data: { attachments: [...list, att] as never } });
    await this.audit.log('accounting.voucher.attach', 'AccountingVoucher', id, null, { key: att.key, contentType: att.contentType });
    return this.get(id);
  }

  // ───────────── Periodos ─────────────

  async periods(yearParam?: string) {
    const year = /^\d{4}$/.test(yearParam ?? '') ? Number(yearParam) : Number(bogotaDay(new Date()).slice(0, 4));
    const prefix = `${year}-`;
    const [rows, counts] = await Promise.all([
      this.prisma.db.accountingPeriod.findMany({ where: { period: { startsWith: prefix } } }),
      this.prisma.db.accountingVoucher.groupBy({ by: ['period', 'status'], where: { period: { startsWith: prefix } }, _count: { _all: true } }),
    ]);
    const names = await this.userNames(rows.flatMap((r) => [r.closedById, r.reopenedById]));
    return Array.from({ length: 12 }, (_, i) => {
      const period = `${year}-${String(i + 1).padStart(2, '0')}`;
      const r = rows.find((x) => x.period === period);
      const status = (r?.status ?? 'OPEN') as PeriodStatus;
      return {
        period,
        label: monthName(period),
        status,
        statusLabel: PERIOD_STATUSES[status],
        closedAt: r?.closedAt ?? null,
        closedBy: r?.closedById ? (names.get(r.closedById) ?? null) : null,
        reopenedAt: r?.reopenedAt ?? null,
        reopenedBy: r?.reopenedById ? (names.get(r.reopenedById) ?? null) : null,
        reopenReason: r?.reopenReason ?? null,
        vouchers: counts.filter((c) => c.period === period && c.status === 'POSTED').reduce((s, c) => s + c._count._all, 0),
        drafts: counts.filter((c) => c.period === period && c.status === 'DRAFT').reduce((s, c) => s + c._count._all, 0),
      };
    });
  }

  private async userNames(ids: Array<string | null>) {
    const list = [...new Set(ids.filter((x): x is string => !!x))];
    if (!list.length) return new Map<string, string>();
    const users = await this.prisma.db.user.findMany({ where: { id: { in: list } }, select: { id: true, name: true } });
    return new Map(users.map((u) => [u.id, u.name]));
  }

  /** Bloquea la fila del periodo (las contabilizaciones en curso de ese mes terminan antes). */
  private async lockPeriod(tx: Parameters<Parameters<PrismaService['tx']>[0]>[0], period: string) {
    const merchantId = requireMerchantId();
    await tx.$executeRaw`
      INSERT INTO "AccountingPeriod" (id, "merchantId", period, status, "updatedAt")
      VALUES (gen_random_uuid(), ${merchantId}::uuid, ${period}, 'OPEN', now())
      ON CONFLICT ("merchantId", period) DO NOTHING`;
    const rows = await tx.$queryRaw<Array<{ id: string; status: string }>>`
      SELECT id, status FROM "AccountingPeriod" WHERE "merchantId" = ${merchantId}::uuid AND period = ${period} FOR UPDATE`;
    return rows[0]!;
  }

  async close(periodParam: string) {
    await this.setup.assertConfigured();
    const period = normalizePeriod(periodParam);
    if (period > bogotaDay(new Date()).slice(0, 7)) accountingConflict('No puedes cerrar un mes que aún no empieza.', 'PERIOD_FUTURE');
    await this.prisma.tx(async (tx) => {
      const row = await this.lockPeriod(tx, period);
      if (row.status === 'CLOSED') accountingConflict(`El mes de ${monthName(period)} ya está cerrado.`, 'PERIOD_ALREADY_CLOSED');
      const drafts = await tx.accountingVoucher.count({ where: { period, status: 'DRAFT' } });
      if (drafts) accountingConflict(`Hay ${drafts} movimiento(s) en borrador en ${monthName(period)}: contabilízalos o elimínalos antes de cerrar.`, 'PERIOD_HAS_DRAFTS');
      await tx.accountingPeriod.update({ where: { id: row.id }, data: { status: 'CLOSED', closedAt: new Date(), closedById: ctx().userId ?? null } });
    });
    await this.audit.log('accounting.period.close', 'AccountingPeriod', period, { status: 'OPEN' }, { status: 'CLOSED' });
    return (await this.periods(period.slice(0, 4))).find((p) => p.period === period);
  }

  async reopen(periodParam: string, body: unknown) {
    const period = normalizePeriod(periodParam);
    const { reason } = reasonSchema.parse(body);
    await this.prisma.tx(async (tx) => {
      const row = await this.lockPeriod(tx, period);
      if (row.status !== 'CLOSED') accountingConflict(`El mes de ${monthName(period)} ya está abierto.`, 'PERIOD_ALREADY_OPEN');
      await tx.accountingPeriod.update({ where: { id: row.id }, data: { status: 'OPEN', reopenedAt: new Date(), reopenedById: ctx().userId ?? null, reopenReason: reason } });
    });
    await this.audit.log('accounting.period.reopen', 'AccountingPeriod', period, { status: 'CLOSED' }, { status: 'OPEN', reason });
    return (await this.periods(period.slice(0, 4))).find((p) => p.period === period);
  }
}
