import { BadRequestException, Injectable } from '@nestjs/common';
import { DOCUMENT_TYPES, EDOC_STATUS_LABELS, SUPPORT_DOCUMENT_TYPES, type EDocStatus, type EDocumentType, type TaxSubtotal } from '@vendeya/shared';
import ExcelJS from 'exceljs';
import { PrismaService } from '../prisma/prisma.service';
import { bogotaToday } from './einvoicing-settings.service';
import type { PartySnapshot } from './ubl';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** Documentos que cuentan como emitidos (vigentes ante la DIAN o en trámite). Los rechazados se reportan aparte. */
const COUNTED = ['QUEUED', 'SENT', 'ACCEPTED', 'VOIDED'];

/** Neutraliza fórmulas en celdas (CSV/Excel injection), igual que las demás exportaciones. */
function safeCell(v: unknown) {
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(v)) return `'${v}`;
  return v;
}

const bogotaDay = (d: Date) => new Date(d.getTime() - 5 * 3600_000).toISOString().slice(0, 10);

/** Reportes para el contador: facturado por periodo, IVA e INC generados, notas y rechazos. */
@Injectable()
export class EInvoicingReportsService {
  constructor(private readonly prisma: PrismaService) {}

  range(from?: string, to?: string) {
    const t = to && DATE.test(to) ? to : bogotaToday();
    const f = from && DATE.test(from) ? from : `${t.slice(0, 7)}-01`;
    if (f > t) throw new BadRequestException('Rango de fechas inválido');
    if (new Date(t).getTime() - new Date(f).getTime() > 400 * 86_400_000) throw new BadRequestException('Máximo 400 días');
    return { f, t };
  }

  private async docs(f: string, t: string) {
    return this.prisma.db.electronicDocument.findMany({
      // El documento soporte es una COMPRA: no suma en los reportes de facturación (ventas).
      where: { issueDate: { gte: new Date(`${f}T00:00:00-05:00`), lte: new Date(`${t}T23:59:59.999-05:00`) }, status: { not: 'DRAFT' }, type: { notIn: [...SUPPORT_DOCUMENT_TYPES] } },
      orderBy: { issueDate: 'asc' },
      take: 50_000,
    });
  }

  async summary(from?: string, to?: string) {
    const { f, t } = this.range(from, to);
    const docs = await this.docs(f, t);
    const sign = (type: string) => (type === 'CREDIT_NOTE' ? -1 : 1);
    const counted = docs.filter((d) => COUNTED.includes(d.status));
    const invoices = counted.filter((d) => d.type === 'INVOICE' || d.type === 'POS');
    const credit = counted.filter((d) => d.type === 'CREDIT_NOTE');
    const debit = counted.filter((d) => d.type === 'DEBIT_NOTE');
    const sum = (list: typeof docs, k: 'payable' | 'ivaTotal' | 'incTotal' | 'lineExtension') => list.reduce((s, d) => s + Number(d[k]) * sign(d.type), 0);
    const byDayMap = new Map<string, { date: string; documents: number; invoiced: number; creditNotes: number; debitNotes: number; iva: number; inc: number; net: number }>();
    const byTaxMap = new Map<string, { scheme: string; rate: number; base: number; tax: number }>();
    for (const d of counted) {
      const day = bogotaDay(d.issueDate ?? d.createdAt);
      const row = byDayMap.get(day) ?? { date: day, documents: 0, invoiced: 0, creditNotes: 0, debitNotes: 0, iva: 0, inc: 0, net: 0 };
      row.documents += 1;
      const p = Number(d.payable);
      if (d.type === 'CREDIT_NOTE') row.creditNotes += p;
      else if (d.type === 'DEBIT_NOTE') row.debitNotes += p;
      else row.invoiced += p;
      row.iva += Number(d.ivaTotal) * sign(d.type);
      row.inc += Number(d.incTotal) * sign(d.type);
      row.net += p * sign(d.type);
      byDayMap.set(day, row);
      for (const ts of d.taxSubtotals as unknown as TaxSubtotal[]) {
        const key = `${ts.scheme}:${ts.rate}`;
        const tr = byTaxMap.get(key) ?? { scheme: ts.scheme, rate: ts.rate, base: 0, tax: 0 };
        tr.base += ts.base * sign(d.type);
        tr.tax += ts.tax * sign(d.type);
        byTaxMap.set(key, tr);
      }
    }
    return {
      from: f,
      to: t,
      invoicedTotal: invoices.reduce((s, d) => s + Number(d.payable), 0),
      netTotal: sum(counted, 'payable'),
      baseTotal: sum(counted, 'lineExtension'),
      documents: counted.length,
      invoices: invoices.length,
      ivaTotal: sum(counted, 'ivaTotal'),
      incTotal: sum(counted, 'incTotal'),
      creditNotesTotal: credit.reduce((s, d) => s + Number(d.payable), 0),
      creditNotes: credit.length,
      debitNotesTotal: debit.reduce((s, d) => s + Number(d.payable), 0),
      debitNotes: debit.length,
      rejected: docs.filter((d) => d.status === 'REJECTED').length,
      pending: docs.filter((d) => d.status === 'QUEUED' || d.status === 'SENT').length,
      byDay: [...byDayMap.values()],
      byTax: [...byTaxMap.values()].sort((a, b) => a.scheme.localeCompare(b.scheme) || b.rate - a.rate),
    };
  }

  async exportExcel(from?: string, to?: string) {
    const { f, t } = this.range(from, to);
    const [summary, docs] = await Promise.all([this.summary(f, t), this.docs(f, t)]);
    const wb = new ExcelJS.Workbook();
    wb.creator = 'VendeYa';
    const pesos = (c: number | bigint) => Number(c) / 100;
    const res = wb.addWorksheet('Resumen');
    res.addRows([
      ['Periodo', `${f} a ${t}`],
      ['Facturado (facturas)', pesos(summary.invoicedTotal)],
      ['Notas crédito', pesos(summary.creditNotesTotal)],
      ['Notas débito', pesos(summary.debitNotesTotal)],
      ['Neto', pesos(summary.netTotal)],
      ['Base gravable neta', pesos(summary.baseTotal)],
      ['IVA generado (neto)', pesos(summary.ivaTotal)],
      ['INC generado (neto)', pesos(summary.incTotal)],
      ['Documentos', summary.documents],
      ['Rechazados', summary.rejected],
      ['Valores en pesos colombianos. Documentos rechazados no suman.', ''],
    ]);
    res.getColumn(1).width = 34;
    res.getColumn(2).width = 22;
    const ws = wb.addWorksheet('Documentos');
    ws.addRow(['Tipo', 'Número', 'Estado', 'Fecha', 'Adquiriente', 'Tipo doc.', 'Documento', 'Base', 'IVA', 'INC', 'Total', 'Retenciones (inf.)', 'CUFE/CUDE', 'Referencia', 'Concepto', 'Error']).font = { bold: true };
    const byId = new Map(docs.map((d) => [d.id, d]));
    for (const d of docs) {
      const c = d.customer as unknown as PartySnapshot;
      const s = d.type === 'CREDIT_NOTE' ? -1 : 1;
      ws.addRow(
        [
          DOCUMENT_TYPES[d.type as EDocumentType]?.label ?? d.type,
          d.fullNumber,
          EDOC_STATUS_LABELS[d.status as EDocStatus] ?? d.status,
          d.issueDate ? bogotaDay(d.issueDate) : '',
          c.name,
          c.idType,
          c.idNumber,
          (pesos(d.lineExtension) * s),
          pesos(d.ivaTotal) * s,
          pesos(d.incTotal) * s,
          pesos(d.payable) * s,
          pesos(d.withholdingTotal),
          d.cufe ?? '',
          d.relatedDocumentId ? (byId.get(d.relatedDocumentId)?.fullNumber ?? d.relatedDocumentId) : '',
          d.reasonDescription ?? '',
          d.lastErrorMessage ?? '',
        ].map(safeCell),
      );
    }
    ws.columns.forEach((col) => (col.width = 16));
    const tx = wb.addWorksheet('Impuestos');
    tx.addRow(['Tributo', 'Tarifa %', 'Base', 'Impuesto']).font = { bold: true };
    for (const r of summary.byTax) tx.addRow([r.scheme, r.rate, pesos(r.base), pesos(r.tax)]);
    const day = wb.addWorksheet('Por día');
    day.addRow(['Fecha', 'Documentos', 'Facturado', 'Notas crédito', 'Notas débito', 'IVA', 'INC', 'Neto']).font = { bold: true };
    for (const r of summary.byDay) day.addRow([r.date, r.documents, pesos(r.invoiced), pesos(r.creditNotes), pesos(r.debitNotes), pesos(r.iva), pesos(r.inc), pesos(r.net)]);
    return { buffer: Buffer.from(await wb.xlsx.writeBuffer()), f, t };
  }
}
