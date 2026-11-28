import { formatCOP, formatDate, formatDateTime } from '@vendeya/shared';

/** $1.234.567 */
export const money = (v: number | string | null | undefined) => formatCOP(v);
/** DD/MM/AAAA (America/Bogota) */
export const dateCO = (v: Date | string | number | null | undefined) => formatDate(v);
/** DD/MM/AAAA HH:mm (America/Bogota) */
export const dateTimeCO = (v: Date | string | number | null | undefined) => formatDateTime(v);
/** HH:mm en Bogotá */
export const timeCO = (v: Date | string | number | null | undefined) => formatDateTime(v).slice(11);
