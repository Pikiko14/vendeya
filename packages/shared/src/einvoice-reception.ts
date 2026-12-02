/**
 * Recepción de facturas electrónicas de proveedores, eventos RADIAN y documento soporte.
 *
 * Referencia normativa (validar con el proveedor tecnológico y el contador antes de producción):
 *  - Resolución DIAN 000165 de 2023 (eventos de la factura electrónica como título valor, RADIAN) y su
 *    anexo técnico de eventos (ApplicationResponse, UBL 2.1, CUDE SHA-384).
 *  - Código de Comercio art. 773 y 774 (aceptación de la factura) y Decreto 1074 de 2015 (Título valor).
 *  - Resolución DIAN 000167 de 2021 y su anexo técnico (documento soporte en adquisiciones efectuadas
 *    a sujetos no obligados a expedir factura, y su nota de ajuste; CUDS SHA-384).
 * Todo es informativo para el usuario: los textos explican en palabras sencillas y con el término técnico.
 */

// ───────────────────────── Eventos RADIAN ─────────────────────────

export const RADIAN_EVENT_CODES = ['030', '032', '033', '031'] as const;
export type RadianEventCode = (typeof RADIAN_EVENT_CODES)[number];

export const RADIAN_EVENTS: Record<RadianEventCode, { name: string; short: string; explanation: string; requires: RadianEventCode[] }> = {
  '030': {
    name: 'Acuse de recibo de la factura electrónica',
    short: 'Acuse de recibo',
    explanation: 'Confirma que recibiste la factura. No significa que la aceptes: solo que te llegó.',
    requires: [],
  },
  '032': {
    name: 'Recibo del bien y/o prestación del servicio',
    short: 'Recibí la mercancía',
    explanation: 'Confirma que recibiste la mercancía o el servicio. Desde este momento tienes 3 días hábiles para aceptar o reclamar.',
    requires: ['030'],
  },
  '033': {
    name: 'Aceptación expresa',
    short: 'Aceptar factura',
    explanation: 'Aceptas la factura: queda lista para cobro o para negociarse (título valor). Después ya no puedes reclamar.',
    requires: ['032'],
  },
  '031': {
    name: 'Reclamo de la factura electrónica',
    short: 'Reclamar',
    explanation: 'Reclamas porque algo no está bien (inconsistencias, mercancía incompleta o servicio no prestado). El proveedor debe corregir con una nota.',
    requires: ['032'],
  },
};

/** Conceptos de reclamo (evento 031), según la lista del anexo de eventos. */
export const RADIAN_CLAIM_REASONS = {
  '01': 'Documento con inconsistencias',
  '02': 'Mercancía no entregada totalmente',
  '03': 'Mercancía no entregada parcialmente',
  '04': 'Servicio no prestado',
} as const;
export type RadianClaimReason = keyof typeof RADIAN_CLAIM_REASONS;
export const RADIAN_CLAIM_REASON_KEYS = Object.keys(RADIAN_CLAIM_REASONS) as [RadianClaimReason, ...RadianClaimReason[]];

/** Días hábiles para aceptar o reclamar después del recibo del bien (032). Pasado el plazo opera la aceptación tácita. */
export const RADIAN_DECISION_BUSINESS_DAYS = 3;

/** Estado visible de una factura recibida (lo da el último evento RADIAN). */
export const RECEIVED_STATUSES = ['RECEIVED', 'ACKNOWLEDGED', 'GOODS_RECEIVED', 'ACCEPTED', 'CLAIMED'] as const;
export type ReceivedStatus = (typeof RECEIVED_STATUSES)[number];
export const RECEIVED_STATUS_LABELS: Record<ReceivedStatus, string> = {
  RECEIVED: 'Recibida (sin acuse)',
  ACKNOWLEDGED: 'Acuse de recibo enviado',
  GOODS_RECEIVED: 'Mercancía o servicio recibido',
  ACCEPTED: 'Aceptada (título valor)',
  CLAIMED: 'Reclamada',
};
/** Estado al que lleva cada evento. */
export const RADIAN_EVENT_STATUS: Record<RadianEventCode, ReceivedStatus> = { '030': 'ACKNOWLEDGED', '032': 'GOODS_RECEIVED', '033': 'ACCEPTED', '031': 'CLAIMED' };

/** Eventos que se pueden enviar dados los ya registrados (orden legal: 030 → 032 → 033 ó 031). */
export function allowedRadianEvents(done: readonly string[]): RadianEventCode[] {
  const has = (c: string) => done.includes(c);
  if (has('033') || has('031')) return [];
  if (has('032')) return ['033', '031'];
  if (has('030')) return ['032'];
  return ['030'];
}

// ───────────────────────── Documento soporte ─────────────────────────

/** Conceptos de la nota de ajuste al documento soporte (anexo técnico del documento soporte). */
export const SUPPORT_ADJUSTMENT_REASONS = {
  '1': 'Devolución parcial de los bienes y/o no aceptación parcial del servicio',
  '2': 'Anulación del documento soporte',
  '3': 'Rebaja o descuento parcial o total',
  '4': 'Ajuste de precio',
  '5': 'Otros',
} as const;
export type SupportAdjustmentReason = keyof typeof SUPPORT_ADJUSTMENT_REASONS;

export const SUPPORT_DOCUMENT_INFO = {
  title: 'Documento soporte',
  explanation:
    'Cuando le compras a alguien que no está obligado a facturar (por ejemplo, una persona natural no responsable de IVA), tú generas el documento soporte para poder llevar la compra como costo o gasto y descontar el IVA si aplica.',
  adjustmentExplanation: 'La nota de ajuste corrige un documento soporte ya aceptado (devoluciones, descuentos, ajuste de precio o anulación).',
} as const;

/** Residencia del vendedor no obligado (CustomizationID 10 residente / 11 no residente). */
export const SUPPORT_SUPPLIER_RESIDENCY = { RESIDENT: 'Residente en Colombia', NON_RESIDENT: 'No residente (del exterior)' } as const;
