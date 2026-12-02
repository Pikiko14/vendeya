import { ForbiddenException, Injectable } from '@nestjs/common';
import {
  EXPENSE_CATEGORIES,
  formatCOP,
  PURCHASE_MESSAGES,
  pettyCashCountSchema,
  pettyCashExpenseSchema,
  pettyCashFundSchema,
  pettyCashFundUpdateSchema,
  pettyCashReimburseSchema,
  type ExpenseCategory,
  type SourceKind,
} from '@vendeya/shared';
import { AccountingPostingService } from '../accounting/accounting-posting.service';
import { PurchasePostingPlans } from '../accounting/accounting-purchases.plans';
import { AccountingPendingError, bogotaDay, dayStart } from '../accounting/accounting.util';
import { AuditService } from '../audit/audit.service';
import { ctx, requireMerchantId } from '../common/context';
import { assertLocationAccess } from '../common/location-scope';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { PurchasesService } from './purchases.service';
import { badRequest, conflict, notFound, signAttachments, storeAttachment, WRITE_ROLES, type Attachment } from './purchases.util';

const MOVEMENT_LABELS: Record<string, string> = { OPENING: 'Constitución del fondo', EXPENSE: 'Gasto', REIMBURSEMENT: 'Reembolso', COUNT: 'Arqueo' };

/**
 * Caja menor por sede con responsable: constitución (auxiliar 110510xx por fondo), gastos con soporte,
 * reembolso (legaliza los gastos en sus cuentas y repone el fondo desde el banco o la caja general) y
 * arqueo con manejo de diferencias. Todo auditado y contabilizado solo.
 */
@Injectable()
export class PettyCashService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly purchases: PurchasesService,
    private readonly plans: PurchasePostingPlans,
    private readonly posting: AccountingPostingService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
  ) {}

  private isWriter() {
    return WRITE_ROLES.includes(ctx().role as never);
  }

  private canRead() {
    return this.isWriter() || ctx().role === 'READONLY';
  }

  private async loadFund(id: string, opts: { custodianOk?: boolean } = {}) {
    const f = await this.prisma.db.pettyCashFund.findFirst({ where: { id } });
    if (!f) notFound('Caja menor no encontrada', 'FUND_NOT_FOUND');
    const mine = f!.custodianUserId === ctx().userId;
    if (!this.canRead() && !(opts.custodianOk && mine) && !mine) throw new ForbiddenException({ message: PURCHASE_MESSAGES.CUSTODIAN_ONLY, code: 'CUSTODIAN_ONLY' });
    return f!;
  }

  private assertWriterOrCustodian(fund: { custodianUserId: string }) {
    if (!this.isWriter() && fund.custodianUserId !== ctx().userId) throw new ForbiddenException({ message: PURCHASE_MESSAGES.CUSTODIAN_ONLY, code: 'CUSTODIAN_ONLY' });
  }

  private assertWriter() {
    if (!this.isWriter()) throw new ForbiddenException({ message: 'Solo el dueño, un administrador o el contador pueden hacer esto.', code: 'FORBIDDEN' });
  }

  private enqueue(id: string, kinds: SourceKind[]) {
    return this.posting.enqueue(requireMerchantId(), 'PETTY_CASH', id, kinds).catch(() => 0);
  }

  /** Miembros activos del comercio (RLS): id, nombre y rol. Nunca correos ni teléfonos. */
  async team() {
    const rows = await this.prisma.db.membership.findMany({ where: { merchantId: requireMerchantId(), active: true }, select: { userId: true, role: true }, orderBy: { createdAt: 'asc' } });
    const names = await this.userNames(rows.map((r) => r.userId));
    return rows.map((m) => ({ id: m.userId, name: names.get(m.userId) ?? 'Persona del equipo', role: m.role }));
  }

  private async userNames(ids: string[]) {
    const users = await this.prisma.system.user.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, name: true } });
    return new Map(users.map((u) => [u.id, u.name]));
  }

  private async pendingExpenses(fundId: string) {
    const rows = await this.prisma.db.pettyCashMovement.findMany({ where: { fundId, type: 'EXPENSE', reimbursementId: null }, select: { amount: true } });
    return { count: rows.length, total: rows.reduce((s, r) => s + r.amount, 0) };
  }

  async funds() {
    const where = this.canRead() ? {} : { custodianUserId: ctx().userId ?? '' };
    const rows = await this.prisma.db.pettyCashFund.findMany({ where, orderBy: { createdAt: 'asc' } });
    const names = await this.userNames(rows.map((r) => r.custodianUserId));
    return Promise.all(rows.map(async (f) => ({ ...f, custodianName: names.get(f.custodianUserId) ?? null, pendingExpenses: await this.pendingExpenses(f.id) })));
  }

  async fund(id: string) {
    const f = await this.loadFund(id, { custodianOk: true });
    const movements = await this.prisma.db.pettyCashMovement.findMany({ where: { fundId: id }, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }], take: 200 });
    const names = await this.userNames([f.custodianUserId]);
    return {
      ...f,
      custodianName: names.get(f.custodianUserId) ?? null,
      pendingExpenses: await this.pendingExpenses(id),
      movements: await Promise.all(
        movements.map(async (m) => ({
          ...m,
          date: bogotaDay(m.date),
          typeLabel: MOVEMENT_LABELS[m.type] ?? m.type,
          categoryLabel: m.category ? (EXPENSE_CATEGORIES[m.category as ExpenseCategory]?.label ?? null) : null,
          reimbursed: m.type === 'EXPENSE' ? !!m.reimbursementId : null,
          attachments: await signAttachments(this.storage, m.attachments),
        })),
      ),
    };
  }

  /** Crea el fondo y su constitución (sale del banco o de la caja general hacia la caja menor). */
  async createFund(body: unknown) {
    this.assertWriter();
    const dto = pettyCashFundSchema.parse(body);
    assertLocationAccess(dto.locationId);
    if (!(await this.prisma.db.location.findFirst({ where: { id: dto.locationId, deletedAt: null }, select: { id: true } }))) badRequest('Sede no encontrada', 'LOCATION_NOT_FOUND');
    if (!(await this.prisma.db.membership.findFirst({ where: { userId: dto.custodianUserId, active: true }, select: { id: true } }))) badRequest('La persona responsable no pertenece a tu equipo', 'CUSTODIAN_NOT_FOUND');
    if (dto.fromAccountId) await this.purchases.assertMoneyAccount(null, dto.fromAccountId);
    const { fund, opening } = await this.prisma.tx(async (tx) => {
      const fund = await tx.pettyCashFund.create({ data: { locationId: dto.locationId, name: dto.name, custodianUserId: dto.custodianUserId, amount: dto.amount, balance: dto.amount } as never });
      const opening = await tx.pettyCashMovement.create({
        data: { fundId: fund.id, type: 'OPENING', date: dayStart(dto.date ?? bogotaDay(new Date())), amount: dto.amount, description: 'Constitución del fondo', fromAccountId: dto.fromAccountId ?? null, method: dto.fromAccountId ? null : (dto.method ?? null), userId: ctx().userId ?? null } as never,
      });
      await this.reserveAccount(tx, fund);
      return { fund, opening };
    });
    await this.audit.log('purchases.petty_cash.create', 'PettyCashFund', fund.id, null, { name: dto.name, amount: dto.amount, custodianUserId: dto.custodianUserId, locationId: dto.locationId });
    await this.enqueue(opening.id, ['OPEN']);
    return this.fund(fund.id);
  }

  /** Asigna la auxiliar 110510xx si la contabilidad ya está configurada (si no, se asigna al contabilizar). */
  private async reserveAccount(tx: Tx, fund: { id: string; name: string; accountCode: string | null }) {
    if (!(await tx.accountingAccount.findFirst({ where: { code: '110510' }, select: { id: true } }))) return;
    try {
      await this.plans.fundAccount(tx, fund);
    } catch (e) {
      if (!(e instanceof AccountingPendingError)) throw e;
    }
  }

  async updateFund(id: string, body: unknown) {
    this.assertWriter();
    const dto = pettyCashFundUpdateSchema.parse(body);
    const f = await this.loadFund(id);
    if (dto.custodianUserId && !(await this.prisma.db.membership.findFirst({ where: { userId: dto.custodianUserId, active: true }, select: { id: true } }))) badRequest('La persona responsable no pertenece a tu equipo', 'CUSTODIAN_NOT_FOUND');
    const updated = await this.prisma.db.pettyCashFund.update({ where: { id }, data: dto });
    await this.audit.log('purchases.petty_cash.update', 'PettyCashFund', id, { name: f.name, custodianUserId: f.custodianUserId, active: f.active }, dto);
    return updated;
  }

  /** Gasto pagado con la caja menor (el responsable o un administrador). Se contabiliza al reembolsar. */
  async addExpense(fundId: string, body: unknown) {
    const dto = pettyCashExpenseSchema.parse(body);
    const f = await this.loadFund(fundId, { custodianOk: true });
    this.assertWriterOrCustodian(f);
    if (!f.active) conflict('Esta caja menor está inactiva.', 'FUND_INACTIVE');
    if (dto.thirdPartyId && !(await this.prisma.db.accountingThirdParty.findFirst({ where: { id: dto.thirdPartyId }, select: { id: true } }))) notFound('Proveedor no encontrado', 'SUPPLIER_NOT_FOUND');
    const m = await this.prisma.tx(async (tx) => {
      const ok = await tx.pettyCashFund.updateMany({ where: { id: fundId, balance: { gte: dto.amount } }, data: { balance: { decrement: dto.amount } } });
      if (ok.count !== 1) conflict(`No hay suficiente dinero en la caja menor (quedan ${formatCOP(f.balance)}). Pide el reembolso.`, 'FUND_INSUFFICIENT');
      return tx.pettyCashMovement.create({
        data: { fundId, type: 'EXPENSE', date: dayStart(dto.date), amount: dto.amount, iva: dto.iva ?? 0, category: dto.category, description: dto.description, thirdPartyId: dto.thirdPartyId ?? null, userId: ctx().userId ?? null } as never,
      });
    });
    await this.audit.log('purchases.petty_cash.expense', 'PettyCashMovement', m.id, null, { fundId, amount: dto.amount, category: dto.category });
    return { ...m, date: bogotaDay(m.date) };
  }

  async attach(movementId: string, file: Express.Multer.File | undefined) {
    const m = await this.prisma.db.pettyCashMovement.findFirst({ where: { id: movementId } });
    if (!m) notFound('Movimiento no encontrado', 'MOVEMENT_NOT_FOUND');
    const f = await this.loadFund(m!.fundId, { custodianOk: true });
    this.assertWriterOrCustodian(f);
    const list = (m!.attachments ?? []) as Attachment[];
    if (list.length >= 5) conflict('Máximo 5 soportes por gasto', 'ATTACHMENT_LIMIT');
    const att = await storeAttachment(this.storage, requireMerchantId(), 'petty-cash', file, false);
    await this.prisma.db.pettyCashMovement.update({ where: { id: movementId }, data: { attachments: [...list, att] as never } });
    await this.audit.log('purchases.petty_cash.attach', 'PettyCashMovement', movementId, null, { name: att.name });
    return { attachments: await signAttachments(this.storage, [...list, att]) };
  }

  /** Reembolso: legaliza los gastos pendientes (asiento a sus cuentas) y repone el fondo (asiento de egreso). */
  async reimburse(fundId: string, body: unknown) {
    this.assertWriter();
    const dto = pettyCashReimburseSchema.parse(body);
    await this.loadFund(fundId);
    if (dto.fromAccountId) await this.purchases.assertMoneyAccount(null, dto.fromAccountId);
    const merchantId = requireMerchantId();
    const r = await this.prisma.tx(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "PettyCashFund" WHERE id = ${fundId}::uuid AND "merchantId" = ${merchantId}::uuid FOR UPDATE`;
      const pending = await tx.pettyCashMovement.findMany({ where: { fundId, type: 'EXPENSE', reimbursementId: null }, select: { id: true, amount: true } });
      if (!pending.length) conflict('No hay gastos por reembolsar en esta caja menor.', 'NOTHING_TO_REIMBURSE');
      const total = pending.reduce((s, p) => s + p.amount, 0);
      const mv = await tx.pettyCashMovement.create({
        data: { fundId, type: 'REIMBURSEMENT', date: dayStart(dto.date ?? bogotaDay(new Date())), amount: total, description: `Reembolso de ${pending.length} gasto(s)`, fromAccountId: dto.fromAccountId ?? null, method: dto.fromAccountId ? null : (dto.method ?? null), userId: ctx().userId ?? null } as never,
      });
      await tx.pettyCashMovement.updateMany({ where: { id: { in: pending.map((p) => p.id) } }, data: { reimbursementId: mv.id } });
      await tx.pettyCashFund.update({ where: { id: fundId }, data: { balance: { increment: total } } });
      return { mv, total, count: pending.length };
    });
    await this.audit.log('purchases.petty_cash.reimburse', 'PettyCashMovement', r.mv.id, null, { fundId, total: r.total, expenses: r.count });
    await this.enqueue(r.mv.id, ['LEGALIZE', 'REPLENISH']);
    return { reimbursementId: r.mv.id, total: r.total, expenses: r.count, fund: await this.fund(fundId) };
  }

  /** Arqueo: compara el efectivo contado con lo esperado; la diferencia es faltante (gasto) o sobrante (ingreso). */
  async count(fundId: string, body: unknown) {
    const dto = pettyCashCountSchema.parse(body);
    const f = await this.loadFund(fundId, { custodianOk: true });
    this.assertWriterOrCustodian(f);
    const merchantId = requireMerchantId();
    const r = await this.prisma.tx(async (tx) => {
      const [row] = await tx.$queryRaw<Array<{ balance: number }>>`SELECT balance FROM "PettyCashFund" WHERE id = ${fundId}::uuid AND "merchantId" = ${merchantId}::uuid FOR UPDATE`;
      const expected = Number(row!.balance);
      const diff = dto.counted - expected;
      const mv = await tx.pettyCashMovement.create({
        data: { fundId, type: 'COUNT', date: dayStart(dto.date ?? bogotaDay(new Date())), amount: Math.abs(diff), counted: dto.counted, expected, description: dto.notes ?? 'Arqueo de caja menor', userId: ctx().userId ?? null } as never,
      });
      await tx.pettyCashFund.update({ where: { id: fundId }, data: { balance: dto.counted } });
      return { mv, expected, diff };
    });
    await this.audit.log('purchases.petty_cash.count', 'PettyCashMovement', r.mv.id, { balance: r.expected }, { counted: dto.counted, difference: r.diff });
    if (r.diff !== 0) await this.enqueue(r.mv.id, ['COUNT']);
    return {
      countId: r.mv.id,
      expected: r.expected,
      counted: dto.counted,
      difference: r.diff,
      message: r.diff === 0 ? 'El arqueo cuadró.' : r.diff < 0 ? `Faltan ${formatCOP(-r.diff)} en la caja menor.` : `Sobran ${formatCOP(r.diff)} en la caja menor.`,
    };
  }
}
