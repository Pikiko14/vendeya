import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { parseTaxPeriod, TAX_MESSAGES, type TaxPeriod } from '@vendeya/shared';
import { dayStart } from '../accounting/accounting.util';

export { READ_ROLES, WRITE_ROLES } from '../accounting/accounting.util';

export function taxBad(message: string, code: string, details?: Record<string, unknown>): never {
  throw new BadRequestException({ message, code, ...(details ? { details } : {}) });
}
export function taxConflict(message: string, code: string, details?: Record<string, unknown>): never {
  throw new ConflictException({ message, code, ...(details ? { details } : {}) });
}
export function taxNotFound(message: string, code: string): never {
  throw new NotFoundException({ message, code });
}

/** Periodo válido (400 INVALID_PERIOD si no). */
export function periodOrFail(key: string | undefined, kinds?: Array<TaxPeriod['kind']>): TaxPeriod {
  const p = parseTaxPeriod(String(key ?? ''));
  if (!p || (kinds && !kinds.includes(p.kind))) taxBad(TAX_MESSAGES.INVALID_PERIOD, 'INVALID_PERIOD');
  return p;
}

/** Rango [gte, lt) en UTC (inicio del día en Colombia) de un periodo. */
export const periodDates = (p: { from: string; toExclusive: string }) => ({ gte: dayStart(p.from), lt: dayStart(p.toExclusive) });

/** Fechas @db.Date (medianoche UTC) → AAAA-MM-DD. */
export const dbDay = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
/** AAAA-MM-DD → valor para una columna @db.Date. */
export const toDbDate = (day: string) => new Date(`${day}T00:00:00.000Z`);

/** Rutas del panel (las usa el panel para los enlaces de detalle). */
export function sourceLink(sourceType: string | null, sourceId: string | null): string | null {
  if (!sourceType || !sourceId) return null;
  switch (sourceType) {
    case 'ORDER':
      return `/pedidos/${sourceId}`;
    case 'EDOC':
      return `/facturacion/facturas/${sourceId}`;
    case 'PURCHASE_INVOICE':
      return `/compras/facturas/${sourceId}`;
    case 'PURCHASE_CREDIT_NOTE':
      return `/compras/notas-credito/${sourceId}`;
    case 'PETTY_CASH':
      return `/compras/caja-menor`;
    default:
      return null;
  }
}
export const voucherLink = (id: string) => `/contabilidad/movimientos/${id}`;
