import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma, type CashSession } from '@prisma/client';
import {
  CASH_MOVEMENT_TYPES,
  cashMovementSchema,
  cashSessionCloseSchema,
  cashSessionOpenSchema,
  COP_BILLS,
  COP_COINS,
  countCash,
  expectedCash,
  formatCOP,
  POS_CLOSE_REASON_MIN,
  POS_PAYMENT_KEYS,
  POS_PAYMENT_METHODS,
  type DenominationCount,
  type PosPaymentMethod,
} from '@vendeya/shared';
import { AlertService, AuditService } from '../audit/audit.service';
import { ctx, requireMerchantId } from '../common/context';
import { EventBus } from '../common/events';
import { assertLocationAccess, locationFilter } from '../common/location-scope';
import { PdfService } from '../orders/pdf.service';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { z } from 'zod';
import { PosSupervisorService, type VerifiedApproval } from './pos-supervisor.service';
import { bogota, dayStart, isSupervisorRole, posConflict, reportQuerySchema } from './pos.schemas';
import { PosService } from './pos.service';

type ByMethod = Record<PosPaymentMethod, number>;
const zero = (): ByMethod => Object.fromEntries(POS_PAYMENT_KEYS.map((k) => [k, 0])) as ByMethod;
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
/** Diferencia de arqueo (en pesos) desde la cual se genera una alerta. */
const CASH_DIFF_ALERT = 50_000;

const isUnique = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

/** Turnos de caja: apertura, movimientos, totales en curso, cierre con arqueo e informe Z. */
@Injectable()
export class PosSessionsService {
  private readonly logger = new Logger('PosSessions');

  constructor(
    private readonly prisma: PrismaService,
    private readonly pos: PosService,
    private readonly audit: AuditService,
    private readonly alerts: AlertService,
    private readonly pdf: PdfService,
    private readonly storage: StorageService,
    private readonly events: EventBus,
    private readonly supervisor: PosSupervisorService,
  ) {}

  async view(s: CashSession) {
    const [names, register] = await Promise.all([this.pos.userNames([s.userId]), this.prisma.db.cashRegister.findFirst({ where: { id: s.registerId }, select: { name: true } })]);
    return {
      id: s.id,
      clientId: s.clientId,
      registerId: s.registerId,
      registerName: register?.name ?? '',
      locationId: s.locationId,
      status: s.status as 'OPEN' | 'CLOSED',
      openingFloat: s.openingFloat,
      openedAt: s.openedAt,
      closedAt: s.closedAt,
      deviceId: s.deviceId,
      cashierName: names.get(s.userId) ?? '',
    };
  }

  /** Sesión por clientId con control de acceso (dueño del turno o supervisor). */
  async byClientId(clientId: string, opts: { forWrite?: boolean } = {}) {
    const s = await this.prisma.db.cashSession.findFirst({ where: { clientId } });
    if (!s) throw new NotFoundException({ message: 'Turno de caja no encontrado', code: 'SESSION_NOT_FOUND' });
    this.assertAccess(s, opts.forWrite);
    return s;
  }

  assertAccess(s: CashSession, forWrite = false) {
    assertLocationAccess(s.locationId);
    const c = ctx();
    if (s.userId === c.userId) return;
    // Supervisores ven todos los turnos; para escribir (cerrar) solo dueño o administrador.
    if (forWrite ? c.role === 'OWNER' || c.role === 'ADMIN' : isSupervisorRole(c.role)) return;
    throw new ForbiddenException({ message: 'Este turno de caja es de otro usuario', code: 'SESSION_NOT_YOURS' });
  }

  // ───────────── Apertura ─────────────

  async open(body: unknown) {
    await this.pos.assertPlan();
    const dto = cashSessionOpenSchema.parse(body);
    const me = ctx().userId!;
    const prev = await this.prisma.db.cashSession.findFirst({ where: { clientId: dto.clientId } });
    if (prev) {
      if (prev.userId !== me || prev.registerId !== dto.registerId) posConflict('Ese identificador de turno ya se usó en otra apertura', 'SESSION_CLIENT_ID_CONFLICT');
      return { ...(await this.view(prev)), replayed: true };
    }
    const register = await this.prisma.db.cashRegister.findFirst({ where: { id: dto.registerId } });
    if (!register) throw new NotFoundException({ message: 'Caja no encontrada', code: 'REGISTER_NOT_FOUND' });
    assertLocationAccess(register.locationId);
    if (!register.active) posConflict(`La caja ${register.name} está desactivada`, 'REGISTER_INACTIVE');
    await this.assertCanOpen(register, me, dto.deviceId);
    try {
      const s = await this.prisma.db.cashSession.create({
        data: { clientId: dto.clientId, registerId: register.id, locationId: register.locationId, userId: me, deviceId: dto.deviceId, openingFloat: dto.openingFloat, openedAt: new Date(dto.openedAt) } as never,
      });
      await this.audit.log('pos.session.open', 'CashSession', s.id, null, { register: register.name, openingFloat: dto.openingFloat, deviceId: dto.deviceId });
      this.events.emit('accounting.source', { merchantId: requireMerchantId(), sourceType: 'CASH_SESSION', sourceId: s.id });
      return { ...(await this.view(s)), replayed: false };
    } catch (e) {
      if (!isUnique(e)) throw e;
      const again = await this.prisma.db.cashSession.findFirst({ where: { clientId: dto.clientId } });
      if (again && again.userId === me) return { ...(await this.view(again)), replayed: true };
      await this.assertCanOpen(register, me, dto.deviceId);
      throw e;
    }
  }

  private async assertCanOpen(register: { id: string; name: string }, userId: string, deviceId: string) {
    const busy = await this.prisma.db.cashSession.findFirst({ where: { registerId: register.id, status: 'OPEN' } });
    if (busy) {
      const who = busy.userId === userId ? 'ti' : ((await this.pos.userNames([busy.userId])).get(busy.userId) ?? 'otro usuario');
      posConflict(`La caja ${register.name} ya tiene un turno abierto por ${who} desde ${bogota(busy.openedAt)}. Ciérralo antes de abrir otro.`, 'REGISTER_BUSY');
    }
    const mine = await this.prisma.db.cashSession.findFirst({ where: { userId, deviceId, status: 'OPEN' } });
    if (mine) {
      const r = await this.prisma.db.cashRegister.findFirst({ where: { id: mine.registerId }, select: { name: true } });
      posConflict(`Ya tienes un turno abierto en la caja ${r?.name ?? ''} desde este dispositivo. Ciérralo antes de abrir otro.`, 'DEVICE_SESSION_OPEN');
    }
  }

  // ───────────── Totales ─────────────

  /** Ventas, devoluciones y movimientos del turno → esperado por medio de pago. */
  async totals(s: Pick<CashSession, 'id' | 'openingFloat'>) {
    const [sales, movements] = await Promise.all([
      this.prisma.db.posSale.findMany({ where: { sessionId: s.id }, select: { id: true, status: true, total: true, byMethod: true, clientCreatedAt: true, provisionalNumber: true, documentId: true } }),
      this.prisma.db.cashMovement.findMany({ where: { sessionId: s.id }, orderBy: { createdAt: 'asc' } }),
    ]);
    const salesByMethod = zero();
    for (const x of sales) for (const k of POS_PAYMENT_KEYS) salesByMethod[k] += Number((x.byMethod as ByMethod)[k] ?? 0);
    const refundsByMethod = zero();
    let ins = 0;
    let outs = 0;
    let withdrawals = 0;
    for (const m of movements) {
      if (m.type === 'REFUND') refundsByMethod[m.method as PosPaymentMethod] = (refundsByMethod[m.method as PosPaymentMethod] ?? 0) + m.amount;
      else if (m.type === 'IN') ins += m.amount;
      else if (m.type === 'OUT') outs += m.amount;
      else if (m.type === 'WITHDRAWAL') withdrawals += m.amount;
    }
    const expectedByMethod = zero();
    const totalsByMethod = zero();
    for (const k of POS_PAYMENT_KEYS) {
      totalsByMethod[k] = salesByMethod[k] - refundsByMethod[k];
      expectedByMethod[k] = totalsByMethod[k];
    }
    expectedByMethod.CASH = expectedCash({ openingFloat: s.openingFloat, cashSales: salesByMethod.CASH, cashRefunds: refundsByMethod.CASH, ins, outs, withdrawals });
    const completed = sales.filter((x) => x.status === 'COMPLETED');
    return {
      sales,
      movements,
      salesCount: completed.length,
      voidedCount: sales.length - completed.length,
      salesTotal: sales.reduce((a, x) => a + x.total, 0),
      salesByMethod,
      refundsByMethod,
      totalsByMethod,
      expectedByMethod,
      cashExpected: expectedByMethod.CASH,
      ins,
      outs,
      withdrawals,
    };
  }

  async current(deviceId?: string) {
    const me = ctx().userId!;
    const s = await this.prisma.db.cashSession.findFirst({ where: { userId: me, status: 'OPEN', ...(deviceId ? { deviceId } : {}) }, orderBy: { serverOpenedAt: 'desc' } });
    if (!s) throw new NotFoundException({ message: 'No tienes un turno de caja abierto', code: 'NO_OPEN_SESSION' });
    assertLocationAccess(s.locationId);
    const t = await this.totals(s);
    return { ...(await this.view(s)), salesCount: t.salesCount, totalsByMethod: t.totalsByMethod, cashExpected: t.cashExpected };
  }

  // ───────────── Movimientos ─────────────

  async movement(sessionClientId: string, body: unknown) {
    await this.pos.assertPlan();
    const dto = cashMovementSchema.parse(body);
    if (dto.sessionClientId !== sessionClientId) throw new BadRequestException('El turno del movimiento no coincide');
    const prev = await this.prisma.db.cashMovement.findFirst({ where: { clientId: dto.clientId } });
    const s = await this.byClientId(sessionClientId);
    if (s.userId !== ctx().userId) throw new ForbiddenException({ message: 'Solo quien abrió el turno registra sus movimientos', code: 'SESSION_NOT_YOURS' });
    if (prev) {
      if (prev.sessionId !== s.id) posConflict('Ese identificador de movimiento ya se usó', 'MOVEMENT_CLIENT_ID_CONFLICT');
      return { ...this.movementView(prev), replayed: true };
    }
    if (s.status !== 'OPEN') posConflict('El turno de caja ya está cerrado', 'SESSION_CLOSED');
    const merchantId = requireMerchantId();
    if (dto.receiptMediaKey && !dto.receiptMediaKey.startsWith(`m/${merchantId}/`)) throw new BadRequestException('Comprobante inválido');
    try {
      const m = await this.prisma.db.cashMovement.create({
        data: { clientId: dto.clientId, sessionId: s.id, type: dto.type, method: 'CASH', amount: dto.amount, reason: dto.reason, receiptKey: dto.receiptMediaKey ?? null, userId: ctx().userId ?? null, createdAt: new Date(dto.createdAt) } as never,
      });
      await this.clearPending(s.id, dto.clientId);
      await this.audit.log('pos.cash_movement', 'CashMovement', m.id, null, { session: s.id, type: dto.type, amount: dto.amount, reason: dto.reason });
      this.events.emit('accounting.source', { merchantId: requireMerchantId(), sourceType: 'CASH_MOVEMENT', sourceId: m.id });
      return { ...this.movementView(m), replayed: false };
    } catch (e) {
      if (!isUnique(e)) throw e;
      const again = await this.prisma.db.cashMovement.findFirst({ where: { clientId: dto.clientId } });
      if (again) return { ...this.movementView(again), replayed: true };
      throw e;
    }
  }

  movementView(m: { id: string; clientId: string; type: string; method: string; amount: number; reason: string; createdAt: Date }) {
    return { id: m.id, clientId: m.clientId, type: m.type, method: m.method, amount: m.amount, reason: m.reason, createdAt: m.createdAt };
  }

  // ───────────── Pendientes de sincronización ─────────────

  async markPending(sessionClientId: string, opClientId: string) {
    const s = await this.prisma.db.cashSession.findFirst({ where: { clientId: sessionClientId }, select: { id: true, syncPending: true } });
    if (!s || s.syncPending.includes(opClientId)) return;
    await this.prisma.db.cashSession.update({ where: { id: s.id }, data: { syncPending: { push: opClientId } } }).catch(() => undefined);
  }

  async clearPending(sessionId: string, opClientId: string) {
    const s = await this.prisma.db.cashSession.findFirst({ where: { id: sessionId }, select: { syncPending: true } });
    if (!s?.syncPending.includes(opClientId)) return;
    await this.prisma.db.cashSession.update({ where: { id: sessionId }, data: { syncPending: s.syncPending.filter((x) => x !== opClientId) } }).catch(() => undefined);
  }

  /** Huecos en los números provisionales del turno = ventas del dispositivo que el servidor no ha recibido. */
  private provisionalGaps(numbers: string[]) {
    const seqs = numbers.map((n) => Number(/(\d+)$/.exec(n)?.[1] ?? NaN)).filter((n) => Number.isFinite(n));
    if (seqs.length < 2) return 0;
    const set = new Set(seqs);
    const min = Math.min(...seqs);
    const max = Math.max(...seqs);
    return max - min + 1 - set.size;
  }

  // ───────────── Cierre con arqueo ─────────────

  closeView(s: CashSession, zReportUrl: string | null) {
    return {
      sessionId: s.id,
      status: s.status,
      expectedByMethod: s.expectedByMethod as ByMethod,
      countedByMethod: s.countedByMethod as ByMethod,
      differenceByMethod: s.differenceByMethod as ByMethod,
      cashExpected: s.cashExpected!,
      cashCounted: s.cashCounted!,
      cashDifference: s.cashDifference!,
      closedAt: s.closedAt,
      closedWithPending: s.closedWithPending,
      closeReason: s.closeReason,
      closeApprovedById: s.closeApprovedById,
      closeUnapproved: s.closeUnapproved,
      zReportUrl,
    };
  }

  async close(sessionClientId: string, body: unknown) {
    await this.pos.assertPlan();
    const dto = cashSessionCloseSchema.parse(body);
    if (dto.sessionClientId !== sessionClientId) throw new BadRequestException('El turno del cierre no coincide');
    const s = await this.byClientId(sessionClientId, { forWrite: true });
    if (s.status === 'CLOSED') return { ...this.closeView(s, await this.zReportUrl(s)), replayed: true };
    const t = await this.totals(s);
    const gaps = this.provisionalGaps(t.sales.map((x) => x.provisionalNumber));
    const pending = s.syncPending.length + gaps;
    if (pending > 0 && !dto.forceWithPending) {
      posConflict(
        `El dispositivo tiene ${pending} operación(es) sin sincronizar en este turno. Sincroniza antes de cerrar o confirma el cierre con pendientes.`,
        'PENDING_OPS',
        { pending, syncPending: s.syncPending.length, provisionalGaps: gaps },
      );
    }
    const counted = dto.counted as DenominationCount;
    const countedByMethod = zero();
    const uncountedMethods: PosPaymentMethod[] = [];
    countedByMethod.CASH = countCash(counted);
    for (const k of POS_PAYMENT_KEYS) {
      if (k === 'CASH') continue;
      const v = (dto.countedOther as Partial<ByMethod>)[k];
      if (v === undefined) {
        // Sin conteo del medio (p. ej. Nequi sin extracto): se toma lo esperado y se informa.
        countedByMethod[k] = t.expectedByMethod[k];
        if (t.expectedByMethod[k]) uncountedMethods.push(k);
      } else countedByMethod[k] = v;
    }
    const differenceByMethod = zero();
    for (const k of POS_PAYMENT_KEYS) differenceByMethod[k] = countedByMethod[k] - t.expectedByMethod[k];
    const closedAt = new Date(dto.closedAt);
    const reason = dto.reason?.trim() || null;

    // ── Diferencia de efectivo sobre el umbral: PIN de supervisor + motivo ──
    const settings = await this.pos.settings();
    const threshold = settings.cashDiffSupervisorThreshold;
    const cashDiff = differenceByMethod.CASH;
    const absDiff = Math.abs(cashDiff);
    const needsApproval = absDiff > 0 && absDiff > threshold;
    let approval: VerifiedApproval | null = null;
    let unapprovedReason: string | null = null;
    if (needsApproval) {
      const need = { action: 'cash_close_diff' as const, amount: absDiff, saleClientId: s.clientId };
      let v = this.supervisor.verify(dto.supervisorApproval, need);
      // Reintentos de la cola: el token debía estar vigente a la hora del cierre en el dispositivo.
      if (!v.ok && dto.supervisorApproval) {
        const at = new Date(Math.min(closedAt.getTime(), Date.now()));
        const late = this.supervisor.verify(dto.supervisorApproval, { ...need, offlineAt: at });
        if (late.ok) v = late;
      }
      const reasonOk = (reason?.length ?? 0) >= POS_CLOSE_REASON_MIN;
      const kind = cashDiff < 0 ? 'faltante' : 'sobrante';
      if (!dto.offline && !v.ok) {
        throw new ForbiddenException({
          message: `El ${kind} de ${formatCOP(absDiff)} supera el límite de ${formatCOP(threshold)}: para cerrar la caja se necesita la aprobación de un supervisor (PIN) y el motivo. ${v.reason}.`,
          code: 'CLOSE_APPROVAL_REQUIRED',
          details: { cashExpected: t.cashExpected, cashCounted: countedByMethod.CASH, cashDifference: cashDiff, threshold },
        });
      }
      if (!dto.offline && !reasonOk) {
        throw new BadRequestException({ message: `Escribe el motivo del ${kind} (mínimo ${POS_CLOSE_REASON_MIN} caracteres).`, code: 'CLOSE_REASON_REQUIRED', details: { cashDifference: cashDiff, threshold } });
      }
      // Sin conexión no se pudo pedir el PIN: el cierre nunca se pierde, pero queda marcado y alertado.
      if (v.ok) approval = v;
      if (!v.ok) unapprovedReason = v.reason;
      else if (!reasonOk) unapprovedReason = 'Sin motivo';
    }

    const closedNow = await this.prisma.tx(async (tx) => {
      const r = await tx.cashSession.updateMany({
        where: { id: s.id, status: 'OPEN' },
        data: {
          status: 'CLOSED',
          closedAt,
          serverClosedAt: new Date(),
          closedById: ctx().userId ?? null,
          countedDenominations: counted as never,
          countedOther: dto.countedOther as never,
          expectedByMethod: t.expectedByMethod as never,
          countedByMethod: countedByMethod as never,
          differenceByMethod: differenceByMethod as never,
          cashExpected: t.cashExpected,
          cashCounted: countedByMethod.CASH,
          cashDifference: differenceByMethod.CASH,
          closedWithPending: pending > 0,
          notes: dto.notes ?? null,
          closeReason: reason,
          closeApprovedById: approval?.supervisorId ?? null,
          closeApprovalId: approval?.approvalId ?? null,
          closeUnapproved: !!unapprovedReason,
        },
      });
      if (r.count !== 1 || !approval) return r.count === 1;
      // La aprobación es de un solo uso.
      if (!(await this.supervisor.consume(tx, approval.approvalId, s.id))) {
        if (!dto.offline) throw new ForbiddenException({ message: 'La aprobación del supervisor ya se usó. Pide una nueva.', code: 'APPROVAL_USED' });
        unapprovedReason = 'La aprobación del supervisor ya se había usado';
        await tx.cashSession.update({ where: { id: s.id }, data: { closeApprovedById: null, closeApprovalId: null, closeUnapproved: true } });
        approval = null;
      }
      return true;
    });
    const closed = (await this.prisma.db.cashSession.findFirst({ where: { id: s.id } }))!;
    if (!closedNow) return { ...this.closeView(closed, await this.zReportUrl(closed)), replayed: true };
    await this.audit.log('pos.session.close', 'CashSession', s.id, null, {
      cashExpected: t.cashExpected,
      cashCounted: countedByMethod.CASH,
      cashDifference: differenceByMethod.CASH,
      differenceByMethod,
      pending,
      forced: pending > 0,
      threshold,
      approvalRequired: needsApproval,
      closeReason: reason,
      closeApprovedById: approval?.supervisorId ?? null,
      offline: dto.offline,
      unapproved: unapprovedReason,
    });
    if (unapprovedReason) {
      await this.alerts.raise('pos.close_diff_unapproved', 'HIGH', { sessionId: s.id, cashDifference: cashDiff, threshold, reason: unapprovedReason, offline: dto.offline }, requireMerchantId());
    }
    this.events.emit('accounting.source', { merchantId: requireMerchantId(), sourceType: 'CASH_SESSION', sourceId: s.id });
    if (Math.abs(differenceByMethod.CASH) >= CASH_DIFF_ALERT) {
      await this.alerts.raise('pos.cash_difference', 'MEDIUM', { sessionId: s.id, cashDifference: differenceByMethod.CASH }, requireMerchantId());
    }
    if (pending > 0) await this.alerts.raise('pos.closed_with_pending', 'MEDIUM', { sessionId: s.id, pending }, requireMerchantId());
    const url = await this.zReportUrl(closed);
    return { ...this.closeView(closed, url), uncountedMethods, replayed: false };
  }

  // ───────────── Consulta ─────────────

  /** Lista de turnos (filtros: from/to YYYY-MM-DD, registerId, cashierId, status). */
  async list(query: Record<string, string>) {
    const q = reportQuerySchema.extend({ status: z.enum(['OPEN', 'CLOSED']).optional() }).parse(query ?? {});
    const c = ctx();
    const where: Prisma.CashSessionWhereInput = {
      ...locationFilter(),
      ...(isSupervisorRole(c.role) ? {} : { userId: c.userId }),
      ...(q.registerId ? { registerId: q.registerId } : {}),
      ...(q.cashierId ? { userId: q.cashierId } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.from || q.to ? { openedAt: { ...(q.from ? { gte: dayStart(q.from) } : {}), ...(q.to ? { lt: new Date(dayStart(q.to).getTime() + 86_400_000) } : {}) } } : {}),
    };
    if (!isSupervisorRole(c.role) && q.cashierId && q.cashierId !== c.userId) return [];
    const rows = await this.prisma.db.cashSession.findMany({ where, orderBy: { openedAt: 'desc' }, take: 200 });
    const [names, regs] = await Promise.all([
      this.pos.userNames(rows.map((r) => r.userId)),
      this.prisma.db.cashRegister.findMany({ where: { id: { in: rows.map((r) => r.registerId) } }, select: { id: true, name: true } }),
    ]);
    const regName = new Map(regs.map((r) => [r.id, r.name]));
    return rows.map((s) => ({
      id: s.id,
      clientId: s.clientId,
      registerId: s.registerId,
      registerName: regName.get(s.registerId) ?? '',
      locationId: s.locationId,
      cashierId: s.userId,
      cashierName: names.get(s.userId) ?? '',
      status: s.status,
      openingFloat: s.openingFloat,
      openedAt: s.openedAt,
      closedAt: s.closedAt,
      cashExpected: s.cashExpected,
      cashCounted: s.cashCounted,
      cashDifference: s.cashDifference,
      differenceByMethod: s.differenceByMethod,
      closedWithPending: s.closedWithPending,
      closeReason: s.closeReason,
      closeApprovedById: s.closeApprovedById,
      closeUnapproved: s.closeUnapproved,
    }));
  }

  /** Detalle del turno: datos del informe Z (en curso o cerrado). */
  async detail(id: string) {
    const s = await this.prisma.db.cashSession.findFirst({ where: { id } });
    if (!s) throw new NotFoundException('Turno de caja no encontrado');
    this.assertAccess(s);
    const z = await this.zData(s);
    return { ...(await this.view(s)), ...z, zReportAvailable: s.status === 'CLOSED' };
  }

  // ───────────── Informe Z ─────────────

  async zReport(id: string) {
    const s = await this.prisma.db.cashSession.findFirst({ where: { id } });
    if (!s) throw new NotFoundException('Turno de caja no encontrado');
    this.assertAccess(s);
    if (s.status !== 'CLOSED') posConflict('El informe Z se genera al cerrar el turno', 'SESSION_OPEN');
    return { url: await this.zReportUrl(s) };
  }

  private async zReportUrl(s: CashSession) {
    if (s.status !== 'CLOSED') return null;
    try {
      const key = s.zReportKey ?? (await this.renderZReport(s));
      return this.storage.signedUrl(key, 'private');
    } catch (e) {
      this.logger.warn(`Informe Z de ${s.id} no disponible: ${(e as Error).message}`);
      return null;
    }
  }

  /** Datos del informe Z (también usados por los reportes y las pruebas). */
  async zData(s: CashSession) {
    const t = await this.totals(s);
    const [register, location, names, docs] = await Promise.all([
      this.prisma.db.cashRegister.findFirst({ where: { id: s.registerId }, select: { name: true } }),
      this.prisma.db.location.findFirst({ where: { id: s.locationId }, select: { name: true } }),
      this.pos.userNames([s.userId, s.closedById ?? '', s.closeApprovedById ?? '']),
      this.prisma.db.electronicDocument.findMany({ where: { id: { in: t.sales.map((x) => x.documentId).filter((x): x is string => !!x) } }, select: { type: true, number: true, fullNumber: true } }),
    ]);
    const range = (type: string) => {
      const list = docs.filter((d) => d.type === type && d.number !== null).sort((a, b) => a.number! - b.number!);
      return list.length ? { from: list[0]!.fullNumber, to: list[list.length - 1]!.fullNumber, count: list.length } : null;
    };
    const provisional = t.sales.map((x) => x.provisionalNumber).sort();
    return {
      register: register?.name ?? '',
      location: location?.name ?? '',
      cashier: names.get(s.userId) ?? '',
      closedBy: s.closedById ? (names.get(s.closedById) ?? '') : '',
      openedAt: s.openedAt,
      closedAt: s.closedAt,
      openingFloat: s.openingFloat,
      salesCount: t.salesCount,
      voidedCount: t.voidedCount,
      salesByMethod: t.salesByMethod,
      refundsByMethod: t.refundsByMethod,
      movements: t.movements.map((m) => this.movementView(m)),
      ins: t.ins,
      outs: t.outs,
      withdrawals: t.withdrawals,
      expectedByMethod: (s.expectedByMethod as ByMethod | null) ?? t.expectedByMethod,
      countedByMethod: (s.countedByMethod as ByMethod | null) ?? null,
      differenceByMethod: (s.differenceByMethod as ByMethod | null) ?? null,
      counted: (s.countedDenominations as DenominationCount | null) ?? { bills: {}, coins: {} },
      cashExpected: s.cashExpected ?? t.cashExpected,
      cashCounted: s.cashCounted,
      cashDifference: s.cashDifference,
      documents: { pos: range('POS'), invoices: range('INVOICE') },
      provisional: provisional.length ? { from: provisional[0], to: provisional[provisional.length - 1] } : null,
      closedWithPending: s.closedWithPending,
      closeReason: s.closeReason,
      closeApprovedBy: s.closeApprovedById ? (names.get(s.closeApprovedById) ?? '') : '',
      closeUnapproved: s.closeUnapproved,
    };
  }

  private async renderZReport(s: CashSession) {
    const z = await this.zData(s);
    const merchant = await this.prisma.db.merchant.findFirstOrThrow({ select: { name: true, legalId: true } });
    const rowsMethod = POS_PAYMENT_KEYS.map(
      (k) =>
        `<tr><td>${esc(POS_PAYMENT_METHODS[k])}</td><td class="r">${formatCOP(z.salesByMethod[k])}</td><td class="r">${formatCOP(z.refundsByMethod[k])}</td><td class="r">${formatCOP(z.expectedByMethod[k])}</td><td class="r">${z.countedByMethod ? formatCOP(z.countedByMethod[k]) : ''}</td><td class="r ${z.differenceByMethod && z.differenceByMethod[k] ? 'bad' : ''}">${z.differenceByMethod ? formatCOP(z.differenceByMethod[k]) : ''}</td></tr>`,
    ).join('');
    const denom = [
      ...COP_BILLS.map((d) => ['Billete', d, z.counted.bills?.[String(d) as keyof typeof z.counted.bills] ?? 0] as const),
      ...COP_COINS.map((d) => ['Moneda', d, z.counted.coins?.[String(d) as keyof typeof z.counted.coins] ?? 0] as const),
    ]
      .filter(([, , n]) => n)
      .map(([kind, d, n]) => `<tr><td>${kind} ${formatCOP(d)}</td><td class="r">${n}</td><td class="r">${formatCOP(d * n)}</td></tr>`)
      .join('');
    const movs = z.movements
      .map((m) => `<tr><td>${esc(bogota(m.createdAt))}</td><td>${esc(m.type === 'REFUND' ? 'Devolución' : (CASH_MOVEMENT_TYPES[m.type as keyof typeof CASH_MOVEMENT_TYPES] ?? m.type))}</td><td>${esc(POS_PAYMENT_METHODS[m.method as PosPaymentMethod] ?? m.method)}</td><td>${esc(m.reason)}</td><td class="r">${formatCOP(m.amount)}</td></tr>`)
      .join('');
    const docRange = (r: { from: string | null; to: string | null; count: number } | null, label: string) => (r ? `<div>${label}: ${esc(r.from)} a ${esc(r.to)} (${r.count})</div>` : '');
    const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Informe Z</title>
<style>@page{size:letter;margin:14mm}body{font-family:Helvetica,Arial,sans-serif;font-size:11px;color:#111}h1{font-size:18px;margin:0}h2{font-size:13px;margin:14px 0 4px}table{width:100%;border-collapse:collapse}td,th{padding:4px;border-bottom:1px solid #e5e7eb;text-align:left}th{background:#f3f4f6;font-size:10px}.r{text-align:right}.bad{color:#b91c1c;font-weight:bold}.muted{color:#555}.warn{background:#fef3c7;border:1px solid #f59e0b;padding:4px 8px;margin:8px 0}</style></head><body>
<h1>Informe Z — cierre de caja</h1>
<div class="muted">${esc(merchant.name)}${merchant.legalId ? ` · NIT ${esc(merchant.legalId)}` : ''}</div>
<p><b>Caja:</b> ${esc(z.register)} · <b>Sede:</b> ${esc(z.location)}<br><b>Cajero:</b> ${esc(z.cashier)}${z.closedBy && z.closedBy !== z.cashier ? ` · <b>Cerrado por:</b> ${esc(z.closedBy)}` : ''}<br>
<b>Apertura:</b> ${esc(bogota(z.openedAt))} · <b>Cierre:</b> ${esc(bogota(z.closedAt))}<br><b>Base inicial:</b> ${formatCOP(z.openingFloat)} · <b>Ventas:</b> ${z.salesCount} · <b>Anuladas:</b> ${z.voidedCount}</p>
${z.closedWithPending ? '<div class="warn">Cerrado con operaciones pendientes de sincronizar: el arqueo puede cambiar cuando lleguen.</div>' : ''}
<h2>Medios de pago</h2><table><thead><tr><th>Medio</th><th class="r">Ventas</th><th class="r">Devoluciones</th><th class="r">Esperado</th><th class="r">Contado</th><th class="r">Diferencia</th></tr></thead><tbody>${rowsMethod}</tbody></table>
<p><b>Efectivo esperado:</b> ${formatCOP(z.cashExpected)} = base ${formatCOP(z.openingFloat)} + ventas ${formatCOP(z.salesByMethod.CASH)} − devoluciones ${formatCOP(z.refundsByMethod.CASH)} + ingresos ${formatCOP(z.ins)} − egresos ${formatCOP(z.outs)} − retiros ${formatCOP(z.withdrawals)}<br>
<b>Efectivo contado:</b> ${formatCOP(z.cashCounted ?? 0)} · <b>Diferencia:</b> <span class="${z.cashDifference ? 'bad' : ''}">${formatCOP(z.cashDifference ?? 0)}</span>${z.closeReason ? `<br><b>Motivo de la diferencia:</b> ${esc(z.closeReason)}` : ''}${z.closeApprovedBy ? `<br><b>Aprobó (supervisor):</b> ${esc(z.closeApprovedBy)}` : ''}</p>
${z.closeUnapproved ? '<div class="warn">La diferencia superó el límite y se cerró sin aprobación de supervisor (cierre sin conexión).</div>' : ''}
<h2>Conteo por denominación</h2><table><thead><tr><th>Denominación</th><th class="r">Cantidad</th><th class="r">Valor</th></tr></thead><tbody>${denom || '<tr><td colspan="3">Sin efectivo contado</td></tr>'}</tbody></table>
<h2>Movimientos de caja</h2><table><thead><tr><th>Hora</th><th>Tipo</th><th>Medio</th><th>Motivo</th><th class="r">Valor</th></tr></thead><tbody>${movs || '<tr><td colspan="5">Sin movimientos</td></tr>'}</tbody></table>
<h2>Documentos</h2>${docRange(z.documents.pos, 'Documentos equivalentes POS')}${docRange(z.documents.invoices, 'Facturas electrónicas')}${z.provisional ? `<div>Tirillas provisionales: ${esc(z.provisional.from)} a ${esc(z.provisional.to)}</div>` : ''}
<p class="muted">Generado por VendeYa el ${esc(bogota(new Date()))}.</p></body></html>`;
    const fallback = [
      `INFORME Z - ${merchant.name}`,
      `Caja: ${z.register} - Sede: ${z.location}`,
      `Cajero: ${z.cashier}`,
      `Apertura: ${bogota(z.openedAt)}  Cierre: ${bogota(z.closedAt)}`,
      `Base inicial: ${formatCOP(z.openingFloat)}  Ventas: ${z.salesCount}  Anuladas: ${z.voidedCount}`,
      '',
      ...POS_PAYMENT_KEYS.map((k) => `${POS_PAYMENT_METHODS[k]}: ventas ${formatCOP(z.salesByMethod[k])} esperado ${formatCOP(z.expectedByMethod[k])} contado ${z.countedByMethod ? formatCOP(z.countedByMethod[k]) : '-'} dif ${z.differenceByMethod ? formatCOP(z.differenceByMethod[k]) : '-'}`),
      '',
      `Efectivo esperado: ${formatCOP(z.cashExpected)}  contado: ${formatCOP(z.cashCounted ?? 0)}  diferencia: ${formatCOP(z.cashDifference ?? 0)}`,
      `Ingresos ${formatCOP(z.ins)}  Egresos ${formatCOP(z.outs)}  Retiros ${formatCOP(z.withdrawals)}`,
      z.documents.pos ? `Documentos POS: ${z.documents.pos.from} a ${z.documents.pos.to}` : 'Documentos POS: ninguno',
      z.closeReason ? `Motivo de la diferencia: ${z.closeReason}` : '',
      z.closeApprovedBy ? `Aprobo (supervisor): ${z.closeApprovedBy}` : '',
      z.closeUnapproved ? 'DIFERENCIA SOBRE EL LIMITE SIN APROBACION DE SUPERVISOR' : '',
      z.closedWithPending ? 'CERRADO CON OPERACIONES PENDIENTES' : '',
    ];
    const { pdf } = await this.pdf.renderHtml(html, fallback);
    const key = `m/${requireMerchantId()}/pos/z-reports/${s.id}.pdf`;
    await this.storage.put(key, pdf, 'application/pdf');
    await this.prisma.db.cashSession.update({ where: { id: s.id }, data: { zReportKey: key } });
    return key;
  }
}
