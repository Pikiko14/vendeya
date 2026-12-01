import { BadRequestException, Injectable } from '@nestjs/common';
import { POS_PAYMENT_KEYS, POS_PAYMENT_METHODS, type PosPaymentMethod } from '@vendeya/shared';
import ExcelJS from 'exceljs';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { bogota, bogotaDay, bogotaHour, dayStart, reportQuerySchema } from './pos.schemas';
import { PosService } from './pos.service';

type ByMethod = Record<PosPaymentMethod, number>;
const zero = (): ByMethod => Object.fromEntries(POS_PAYMENT_KEYS.map((k) => [k, 0])) as ByMethod;

/** Reportes del POS: por caja, cajero, medio de pago, hora y turnos (con diferencias de arqueo). */
@Injectable()
export class PosReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pos: PosService,
    private readonly audit: AuditService,
  ) {}

  private range(q: { from?: string; to?: string }) {
    const today = bogotaDay(new Date());
    const from = q.from ?? today;
    const to = q.to ?? from;
    if (to < from) throw new BadRequestException('La fecha final debe ser posterior a la inicial');
    if ((dayStart(to).getTime() - dayStart(from).getTime()) / 86_400_000 > 366) throw new BadRequestException('El rango máximo es de un año');
    return { from, to, gte: dayStart(from), lt: new Date(dayStart(to).getTime() + 86_400_000) };
  }

  async summary(query: unknown) {
    const q = reportQuerySchema.parse(query ?? {});
    const r = this.range(q);
    const filter = { ...(q.registerId ? { registerId: q.registerId } : {}), ...(q.cashierId ? { userId: q.cashierId } : {}) };
    const [sales, sessions, registers] = await Promise.all([
      this.prisma.db.posSale.findMany({ where: { clientCreatedAt: { gte: r.gte, lt: r.lt }, ...filter }, orderBy: { clientCreatedAt: 'asc' } }),
      this.prisma.db.cashSession.findMany({ where: { openedAt: { gte: r.gte, lt: r.lt }, ...filter }, orderBy: { openedAt: 'asc' } }),
      this.prisma.db.cashRegister.findMany({ select: { id: true, name: true, locationId: true } }),
    ]);
    const names = await this.pos.userNames([...sales.map((s) => s.userId), ...sessions.map((s) => s.userId)]);
    const regName = new Map(registers.map((x) => [x.id, x.name]));
    const completed = sales.filter((s) => s.status === 'COMPLETED');
    const voided = sales.filter((s) => s.status === 'VOIDED');

    const group = <K extends string>(key: (s: (typeof sales)[number]) => K) => {
      const m = new Map<K, { salesCount: number; total: number; voidedCount: number; voidedTotal: number }>();
      for (const s of sales) {
        const k = key(s);
        const g = m.get(k) ?? { salesCount: 0, total: 0, voidedCount: 0, voidedTotal: 0 };
        if (s.status === 'COMPLETED') {
          g.salesCount++;
          g.total += s.total;
        } else {
          g.voidedCount++;
          g.voidedTotal += s.total;
        }
        m.set(k, g);
      }
      return m;
    };
    const byRegister = [...group((s) => s.registerId).entries()].map(([registerId, g]) => ({ registerId, name: regName.get(registerId) ?? '', ...g }));
    const byCashier = [...group((s) => s.userId).entries()].map(([userId, g]) => ({ userId, name: names.get(userId) ?? '', ...g }));
    const byMethod = zero();
    for (const s of completed) for (const k of POS_PAYMENT_KEYS) byMethod[k] += Number((s.byMethod as ByMethod)[k] ?? 0);
    const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, salesCount: 0, total: 0 }));
    for (const s of completed) {
      const h = hours[bogotaHour(s.clientCreatedAt)]!;
      h.salesCount++;
      h.total += s.total;
    }
    const gross = completed.reduce((a, s) => a + s.total, 0);
    return {
      from: r.from,
      to: r.to,
      byRegister,
      byCashier,
      byMethod,
      byHour: hours.filter((h) => h.salesCount > 0),
      sessions: sessions.map((s) => ({
        id: s.id,
        clientId: s.clientId,
        registerId: s.registerId,
        registerName: regName.get(s.registerId) ?? '',
        cashierId: s.userId,
        cashierName: names.get(s.userId) ?? '',
        status: s.status,
        openedAt: s.openedAt,
        closedAt: s.closedAt,
        openingFloat: s.openingFloat,
        cashExpected: s.cashExpected,
        cashCounted: s.cashCounted,
        cashDifference: s.cashDifference,
        expectedByMethod: s.expectedByMethod,
        countedByMethod: s.countedByMethod,
        differenceByMethod: s.differenceByMethod,
        closedWithPending: s.closedWithPending,
      })),
      totals: {
        salesCount: completed.length,
        total: gross,
        discounts: completed.reduce((a, s) => a + s.lineDiscounts + s.globalDiscount, 0),
        taxes: completed.reduce((a, s) => a + s.taxTotal, 0),
        averageTicket: completed.length ? Math.round(gross / completed.length) : 0,
        voidedCount: voided.length,
        voidedTotal: voided.reduce((a, s) => a + s.total, 0),
        offlineCount: sales.filter((s) => s.offline).length,
        shortageCount: sales.filter((s) => s.shortage).length,
        cashDifference: sessions.reduce((a, s) => a + (s.cashDifference ?? 0), 0),
      },
      sales: sales.map((s) => ({ id: s.id, provisionalNumber: s.provisionalNumber, createdAt: s.clientCreatedAt, registerId: s.registerId, userId: s.userId, total: s.total, status: s.status, documentType: s.documentType, offline: s.offline, shortage: s.shortage, byMethod: s.byMethod as ByMethod })),
    };
  }

  async exportExcel(query: unknown) {
    const s = await this.summary(query);
    const wb = new ExcelJS.Workbook();
    wb.creator = 'VendeYa';
    const sum = wb.addWorksheet('Resumen');
    sum.addRows([
      ['Punto de venta', `${s.from} a ${s.to}`],
      ['Ventas', s.totals.salesCount],
      ['Total vendido', s.totals.total],
      ['Descuentos', s.totals.discounts],
      ['Impuestos incluidos', s.totals.taxes],
      ['Ticket promedio', s.totals.averageTicket],
      ['Anuladas', s.totals.voidedCount],
      ['Valor anulado', s.totals.voidedTotal],
      ['Ventas sin conexión', s.totals.offlineCount],
      ['Ventas con faltante', s.totals.shortageCount],
      ['Diferencia de arqueo (efectivo)', s.totals.cashDifference],
      [],
      ['Medio de pago', 'Total'],
      ...POS_PAYMENT_KEYS.map((k) => [POS_PAYMENT_METHODS[k], s.byMethod[k]]),
    ]);
    const regs = wb.addWorksheet('Por caja');
    regs.addRow(['Caja', 'Ventas', 'Total', 'Anuladas', 'Valor anulado']);
    for (const r of s.byRegister) regs.addRow([r.name, r.salesCount, r.total, r.voidedCount, r.voidedTotal]);
    const cash = wb.addWorksheet('Por cajero');
    cash.addRow(['Cajero', 'Ventas', 'Total', 'Anuladas', 'Valor anulado']);
    for (const r of s.byCashier) cash.addRow([r.name, r.salesCount, r.total, r.voidedCount, r.voidedTotal]);
    const hours = wb.addWorksheet('Por hora');
    hours.addRow(['Hora', 'Ventas', 'Total']);
    for (const h of s.byHour) hours.addRow([`${String(h.hour).padStart(2, '0')}:00`, h.salesCount, h.total]);
    const ses = wb.addWorksheet('Turnos');
    ses.addRow(['Caja', 'Cajero', 'Estado', 'Apertura', 'Cierre', 'Base', 'Efectivo esperado', 'Efectivo contado', 'Diferencia', 'Cerrado con pendientes']);
    for (const x of s.sessions) ses.addRow([x.registerName, x.cashierName, x.status, bogota(x.openedAt), bogota(x.closedAt), x.openingFloat, x.cashExpected, x.cashCounted, x.cashDifference, x.closedWithPending ? 'Sí' : 'No']);
    const sales = wb.addWorksheet('Ventas');
    sales.addRow(['Número provisional', 'Fecha', 'Total', 'Estado', 'Documento', 'Sin conexión', 'Faltante', ...POS_PAYMENT_KEYS.map((k) => POS_PAYMENT_METHODS[k])]);
    for (const x of s.sales) sales.addRow([x.provisionalNumber, bogota(x.createdAt), x.total, x.status, x.documentType, x.offline ? 'Sí' : 'No', x.shortage ? 'Sí' : 'No', ...POS_PAYMENT_KEYS.map((k) => x.byMethod[k] ?? 0)]);
    await this.audit.log('pos.report.export', 'PosSale', null, null, { from: s.from, to: s.to });
    return { buffer: Buffer.from(await wb.xlsx.writeBuffer()), from: s.from, to: s.to };
  }
}
