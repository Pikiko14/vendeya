import { z } from 'zod';
import { TAX_CODE_KEYS } from './einvoice';

/**
 * Punto de venta (POS) — núcleo determinístico compartido por el API, el panel y la app POS offline.
 * Dinero en PESOS enteros (igual que los pedidos); la facturación electrónica convierte a centavos.
 */

// ───────────────────────── Denominaciones (arqueo) ─────────────────────────

/** Billetes y monedas en circulación en Colombia (Banco de la República). */
export const COP_BILLS = [100_000, 50_000, 20_000, 10_000, 5_000, 2_000, 1_000] as const;
export const COP_COINS = [1_000, 500, 200, 100, 50] as const;

export const denominationCountSchema = z
  .object({
    bills: z.record(z.enum(COP_BILLS.map(String) as [string, ...string[]]), z.number().int().min(0).max(100_000)).default({}),
    coins: z.record(z.enum(COP_COINS.map(String) as [string, ...string[]]), z.number().int().min(0).max(1_000_000)).default({}),
  })
  .strict();
export type DenominationCount = z.infer<typeof denominationCountSchema>;

/** Total contado en efectivo a partir de las denominaciones. */
export function countCash(c: Partial<DenominationCount>): number {
  let total = 0;
  for (const [d, n] of Object.entries(c.bills ?? {})) total += Number(d) * (n ?? 0);
  for (const [d, n] of Object.entries(c.coins ?? {})) total += Number(d) * (n ?? 0);
  return total;
}

// ───────────────────────── Medios de pago ─────────────────────────

export const POS_PAYMENT_METHODS = {
  CASH: 'Efectivo',
  CARD: 'Datáfono (tarjeta)',
  NEQUI: 'Nequi',
  BREB: 'Bre-B',
  TRANSFER: 'Transferencia',
} as const;
export type PosPaymentMethod = keyof typeof POS_PAYMENT_METHODS;
export const POS_PAYMENT_KEYS = Object.keys(POS_PAYMENT_METHODS) as [PosPaymentMethod, ...PosPaymentMethod[]];

export const CASH_MOVEMENT_TYPES = { IN: 'Ingreso', OUT: 'Egreso', WITHDRAWAL: 'Retiro a caja fuerte' } as const;
export type CashMovementType = keyof typeof CASH_MOVEMENT_TYPES;

// ───────────────────────── Venta ─────────────────────────

export interface PosLineInput {
  /** Precio unitario CON impuesto en pesos. */
  unitPrice: number;
  quantity: number;
  /** Descuento de la línea en pesos (≥ 0). */
  discount?: number;
}

export interface PosTotals {
  /** Bruto de cada línea antes del descuento global. */
  lineGross: number[];
  /** Descuento global repartido por línea (proporcional, determinístico, suma exacta). */
  globalDiscountByLine: number[];
  /** Total final de cada línea (con impuesto). */
  lineTotals: number[];
  subtotal: number;
  lineDiscounts: number;
  globalDiscount: number;
  total: number;
}

/**
 * Totales de una venta POS. El descuento global se reparte entre las líneas en proporción a su
 * valor (método del mayor residuo) para que cada línea lleve su parte y el impuesto se calcule bien.
 */
export function computePosTotals(lines: PosLineInput[], globalDiscount = 0): PosTotals {
  if (!Number.isInteger(globalDiscount) || globalDiscount < 0) throw new Error('Descuento global inválido');
  const lineGross = lines.map((l, i) => {
    if (!Number.isInteger(l.quantity) || l.quantity <= 0) throw new Error(`Línea ${i + 1}: cantidad inválida`);
    if (!Number.isInteger(l.unitPrice) || l.unitPrice < 0) throw new Error(`Línea ${i + 1}: precio inválido`);
    const d = l.discount ?? 0;
    if (!Number.isInteger(d) || d < 0) throw new Error(`Línea ${i + 1}: descuento inválido`);
    const g = l.unitPrice * l.quantity - d;
    if (g < 0) throw new Error(`Línea ${i + 1}: el descuento supera el valor`);
    return g;
  });
  const subtotalAfterLines = lineGross.reduce((s, g) => s + g, 0);
  if (globalDiscount > subtotalAfterLines) throw new Error('El descuento supera el total');
  const share = lineGross.map((g) => (subtotalAfterLines ? Math.floor((globalDiscount * g) / subtotalAfterLines) : 0));
  let rest = globalDiscount - share.reduce((s, x) => s + x, 0);
  // Mayor residuo: el sobrante va a las líneas con mayor fracción (desempate por índice).
  const order = lineGross
    .map((g, i) => ({ i, frac: subtotalAfterLines ? (globalDiscount * g) % subtotalAfterLines : 0 }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const o of order) {
    if (rest <= 0) break;
    if (share[o.i]! < lineGross[o.i]!) {
      share[o.i]!++;
      rest--;
    }
  }
  const lineTotals = lineGross.map((g, i) => g - share[i]!);
  return {
    lineGross,
    globalDiscountByLine: share,
    lineTotals,
    subtotal: lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0),
    lineDiscounts: lines.reduce((s, l) => s + (l.discount ?? 0), 0),
    globalDiscount,
    total: lineTotals.reduce((s, t) => s + t, 0),
  };
}

export interface PosPaymentInput {
  method: PosPaymentMethod;
  amount: number;
  /** Solo efectivo: lo que entregó el cliente. */
  received?: number;
  reference?: string;
}

/** Valida pagos (incluido mixto) y calcula el cambio. Solo el efectivo puede dar cambio. */
export function settlePayments(total: number, payments: PosPaymentInput[]): { paid: number; change: number; cashIn: number; byMethod: Record<PosPaymentMethod, number> } {
  if (!payments.length) throw new Error('Agrega al menos un medio de pago');
  const byMethod = Object.fromEntries(POS_PAYMENT_KEYS.map((k) => [k, 0])) as Record<PosPaymentMethod, number>;
  let paid = 0;
  let cashReceived = 0;
  for (const p of payments) {
    if (!Number.isInteger(p.amount) || p.amount <= 0) throw new Error('Monto de pago inválido');
    if (p.method !== 'CASH' && p.received !== undefined) throw new Error('Solo el efectivo registra lo recibido');
    byMethod[p.method] += p.amount;
    paid += p.amount;
    if (p.method === 'CASH') {
      const rec = p.received ?? p.amount;
      if (!Number.isInteger(rec) || rec < p.amount) throw new Error('El efectivo recibido es menor al monto');
      cashReceived += rec;
    }
  }
  if (paid !== total) throw new Error(paid < total ? 'Falta dinero por pagar' : 'Los pagos superan el total');
  const change = cashReceived - byMethod.CASH;
  return { paid, change, cashIn: byMethod.CASH, byMethod };
}

/** Efectivo esperado en caja: base + ventas en efectivo − devoluciones en efectivo + ingresos − egresos − retiros. */
export function expectedCash(s: { openingFloat: number; cashSales: number; cashRefunds?: number; ins?: number; outs?: number; withdrawals?: number }): number {
  return s.openingFloat + s.cashSales - (s.cashRefunds ?? 0) + (s.ins ?? 0) - (s.outs ?? 0) - (s.withdrawals ?? 0);
}

// ───────────────────────── Esquemas (online y cola offline) ─────────────────────────

const uuid = z.string().uuid();
const money = z.number().int().min(0).max(1_000_000_000);

export const posSaleLineSchema = z
  .object({
    variantId: uuid,
    saleUnitId: uuid.optional(),
    quantity: z.number().int().min(1).max(100_000),
    /** Precio unitario con impuesto (pesos) visto en el POS; el servidor valida contra la lista. */
    unitPrice: money,
    discount: money.default(0),
    taxCode: z.enum(TAX_CODE_KEYS).optional(),
  })
  .strict();

export const posPaymentSchema = z
  .object({
    method: z.enum(POS_PAYMENT_KEYS),
    amount: money.refine((v) => v > 0, 'Monto inválido'),
    received: money.optional(),
    reference: z.string().trim().max(60).optional(),
  })
  .strict();

/**
 * Venta POS (también la que se guarda offline). `clientId` lo genera el dispositivo (UUID) y es la
 * llave de idempotencia: reenviarla nunca duplica la venta.
 */
export const posSaleSchema = z
  .object({
    clientId: uuid,
    sessionClientId: uuid,
    /** Número provisional local (p. ej. "C1-000123") para la tirilla offline. */
    provisionalNumber: z.string().regex(/^[A-Z0-9-]{3,30}$/),
    createdAt: z.string().datetime(),
    lines: z.array(posSaleLineSchema).min(1).max(200),
    globalDiscount: money.default(0),
    payments: z.array(posPaymentSchema).min(1).max(6),
    customerId: uuid.optional(),
    /** 'POS' = documento equivalente electrónico (consumidor final); 'INVOICE' = factura con datos del cliente. */
    document: z.enum(['NONE', 'POS', 'INVOICE']).default('POS'),
    /** Aprobación de supervisor (token firmado por el API) para descuentos sobre el umbral. */
    supervisorApproval: z.string().max(600).optional(),
    offline: z.boolean().default(false),
    /**
     * Bolsas plásticas entregadas en la venta (impuesto nacional al consumo de bolsas, art. 512-15 E.T.). Opcional:
     * el impuesto (bolsas × tarifa del año) se separa del ingreso al contabilizar; no cambia el total cobrado.
     */
    plasticBags: z.number().int().min(0).max(500).optional(),
  })
  .strict();
export type PosSaleInput = z.infer<typeof posSaleSchema>;

export const cashSessionOpenSchema = z
  .object({
    clientId: uuid,
    registerId: uuid,
    openingFloat: money,
    openedAt: z.string().datetime(),
    deviceId: z.string().regex(/^[a-zA-Z0-9-]{8,64}$/),
  })
  .strict();

export const cashMovementSchema = z
  .object({
    clientId: uuid,
    sessionClientId: uuid,
    type: z.enum(['IN', 'OUT', 'WITHDRAWAL']),
    amount: money.refine((v) => v > 0, 'Monto inválido'),
    reason: z.string().trim().min(3).max(200),
    receiptMediaKey: z.string().regex(/^[a-z0-9/_.-]{1,200}$/i).optional(),
    createdAt: z.string().datetime(),
  })
  .strict();

export const cashSessionCloseSchema = z
  .object({
    sessionClientId: uuid,
    counted: denominationCountSchema,
    /** Lo contado por otros medios (vouchers del datáfono, etc.). */
    countedOther: z.record(z.enum(POS_PAYMENT_KEYS), money).default({}),
    notes: z.string().trim().max(500).optional(),
    closedAt: z.string().datetime(),
    /** Confirmación explícita si quedaban ventas sin sincronizar en el dispositivo. */
    forceWithPending: z.boolean().default(false),
    /**
     * Aprobación de supervisor (token firmado por el API, acción `cash_close_diff`) cuando la diferencia
     * de efectivo supera el umbral configurado del comercio.
     */
    supervisorApproval: z.string().max(600).optional(),
    /** Motivo de la diferencia (obligatorio, mínimo 5 caracteres, cuando se requiere supervisor). */
    reason: z.string().trim().max(300).optional(),
    /** true si el cierre se hizo sin conexión (no se pudo pedir el PIN del supervisor en ese momento). */
    offline: z.boolean().default(false),
  })
  .strict();

/** Umbral por defecto (pesos) de diferencia de efectivo desde el cual cerrar caja requiere supervisor. */
export const POS_CASH_DIFF_SUPERVISOR_THRESHOLD = 50_000;
/** Largo mínimo del motivo de una diferencia de caja aprobada por supervisor. */
export const POS_CLOSE_REASON_MIN = 5;

/** Umbral por defecto (en % del total) desde el cual un descuento requiere supervisor. */
export const POS_DISCOUNT_SUPERVISOR_PCT = 10;
