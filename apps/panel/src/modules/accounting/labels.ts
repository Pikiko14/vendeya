import {
  ACCOUNTING_BUSINESS_TYPES,
  ACCOUNTING_EVENTS,
  ACCOUNTING_METHODS as SHARED_METHODS,
  accountLabel as sharedAccountLabel,
  THIRD_PARTY_DOC_TYPES,
  THIRD_PARTY_ROLES as SHARED_TP_ROLES,
  VOUCHER_TYPE_KEYS as SHARED_VOUCHER_TYPE_KEYS,
  VOUCHER_TYPES as SHARED_VOUCHER_TYPES,
  type AccountingBusinessType,
  type VoucherType,
} from '@vendeya/shared';

/**
 * Textos de Contabilidad en lenguaje sencillo, con el término técnico como apoyo.
 * El "Modo contador" muestra el nombre técnico y el código PUC; apagado, el nombre amigable.
 */

export type { VoucherType } from '@vendeya/shared';
/** El API solo maneja DRAFT y POSTED; un reverso es otro comprobante enlazado (`reversedById`). */
export type VoucherStatus = 'DRAFT' | 'POSTED';

/** Tipos de movimiento contable: amigable · técnico (del núcleo compartido). */
export const VOUCHER_TYPE_KEYS = SHARED_VOUCHER_TYPE_KEYS;
/** Tipos que se pueden crear a mano (las ventas llegan solas). */
export const MANUAL_VOUCHER_TYPES: VoucherType[] = ['ADJUSTMENT', 'NOTE', 'OPENING', 'RECEIPT', 'DISBURSEMENT'];

export const VOUCHER_STATUS: Record<VoucherStatus, { label: string; variant: 'default' | 'success' | 'warning' | 'danger' }> = {
  DRAFT: { label: 'Borrador', variant: 'warning' },
  POSTED: { label: 'Contabilizado', variant: 'success' },
};

export function voucherTypeLabel(type: string, accountantMode: boolean): string {
  const t = SHARED_VOUCHER_TYPES[type as VoucherType];
  if (!t) return type;
  return accountantMode ? t.label : t.friendly;
}

export function voucherStatusLabel(status: string): string {
  return VOUCHER_STATUS[status as VoucherStatus]?.label ?? status;
}

/** Nombres de las secciones del módulo: amigable con el técnico entre paréntesis. */
export const SECTION_LABELS = {
  vouchers: { friendly: 'Movimientos contables', technical: 'Comprobantes' },
  accounts: { friendly: 'Plan de cuentas', technical: 'PUC' },
  thirdParties: { friendly: 'Terceros', technical: 'Clientes, proveedores y empleados' },
  costCenters: { friendly: 'Centros de costo', technical: 'Sedes o áreas' },
  periods: { friendly: 'Cierres de mes', technical: 'Periodos contables' },
  rules: { friendly: 'Reglas automáticas', technical: 'Reglas de contabilización' },
  pending: { friendly: 'Pendientes por contabilizar', technical: 'Eventos pendientes' },
  reports: { friendly: 'Reportes', technical: 'Libros oficiales' },
} as const;

export interface AccountLike {
  code: string;
  name: string;
  friendlyName?: string | null;
}

/**
 * Nombre de la cuenta según el modo (núcleo compartido):
 * - Modo contador: "11050501 · Caja general" (código PUC y nombre técnico).
 * - Normal: el nombre sencillo ("Efectivo del negocio").
 */
export function accountLabel(a: AccountLike | null | undefined, accountantMode: boolean): string {
  if (!a) return '';
  return sharedAccountLabel({ code: a.code, name: a.name, friendlyName: a.friendlyName?.trim() || null }, accountantMode);
}

/** Texto secundario: en modo normal muestra el término técnico como apoyo. */
export function accountHint(a: AccountLike | null | undefined, accountantMode: boolean): string {
  if (!a) return '';
  if (accountantMode) return a.friendlyName?.trim() && a.friendlyName !== a.name ? a.friendlyName : '';
  const main = accountLabel(a, false);
  return main === a.name ? '' : a.name;
}

/** "Lo que cuesta lo que vendiste (Costo de ventas)" o solo el técnico en modo contador. */
export function termLabel(friendly: string, technical: string, accountantMode: boolean): string {
  return accountantMode ? technical : `${friendly} (${technical})`;
}

/** Tarjetas del resumen del mes. */
export const SUMMARY_TERMS = {
  sales: { friendly: 'Cuánto vendiste', technical: 'Ingresos operacionales' },
  salesWithTax: { friendly: 'Cuánto vendiste', technical: 'Ventas con impuestos' },
  salesProfit: { friendly: 'Ganancia de tus ventas', technical: 'Utilidad bruta' },
  costs: { friendly: 'Cuánto te cuesta', technical: 'Costos y gastos' },
  costOfSales: { friendly: 'Lo que cuesta lo que vendiste', technical: 'Costo de ventas' },
  expenses: { friendly: 'Otros gastos', technical: 'Gastos operacionales' },
  otherIncome: { friendly: 'Otros ingresos (sobrantes y ajustes a favor)', technical: 'Ingresos no operacionales' },
  profit: { friendly: 'Ganancia del mes', technical: 'Utilidad del periodo' },
  money: { friendly: 'Dinero en caja y bancos', technical: 'Efectivo y equivalentes' },
} as const;

export const NATURE_LABELS: Record<string, { friendly: string; technical: string }> = {
  DEBIT: { friendly: 'Aumenta con entradas', technical: 'Débito' },
  CREDIT: { friendly: 'Aumenta con salidas', technical: 'Crédito' },
};

/** Nombre del nivel según la longitud del código (1, 2, 4, 6 u 8+ dígitos). */
export const LEVEL_LABELS: Record<number, string> = { 1: 'Clase', 2: 'Grupo', 4: 'Cuenta', 6: 'Subcuenta', 8: 'Auxiliar' };

/** Nivel según la longitud del código PUC (Decreto 2650/1993). */
export function levelOf(code: string): number {
  const n = code.length;
  if (n <= 1) return 1;
  if (n <= 2) return 2;
  if (n <= 4) return 4;
  if (n <= 6) return 6;
  return 8;
}

export const FRAMEWORKS = {
  MICRO: {
    label: 'Microempresa (Grupo 3)',
    sentence: 'Contabilidad simplificada para negocios pequeños: hasta 10 empleados y activos por menos de 500 salarios mínimos.',
  },
  NIIF_PYMES: {
    label: 'NIIF para Pymes (Grupo 2)',
    sentence: 'Para empresas medianas o que superan los topes de microempresa; la exigen bancos e inversionistas con más frecuencia.',
  },
} as const;
export type Framework = keyof typeof FRAMEWORKS;
export const RECOMMENDED_FRAMEWORK: Framework = 'MICRO';

const BUSINESS_HINTS: Record<BusinessType, string> = {
  RETAIL: 'Vendes productos al público: minimercado, ropa, ferretería, droguería…',
  WHOLESALE: 'Vendes a otros negocios, con crédito y rutas.',
  RESTAURANT: 'Preparas y vendes alimentos o bebidas.',
  SERVICES: 'Vendes servicios: peluquería, taller, asesorías…',
  OTHER: 'Otro tipo de negocio.',
};
export const BUSINESS_TYPES = Object.fromEntries(
  (Object.keys(ACCOUNTING_BUSINESS_TYPES) as BusinessType[]).map((k) => [k, { label: ACCOUNTING_BUSINESS_TYPES[k], hint: BUSINESS_HINTS[k] }]),
) as Record<BusinessType, { label: string; hint: string }>;
export type BusinessType = AccountingBusinessType;

export type BankKind = 'BANK' | 'WALLET';
export const COMMON_BANKS: { name: string; kind: BankKind }[] = [
  { name: 'Bancolombia', kind: 'BANK' },
  { name: 'Davivienda', kind: 'BANK' },
  { name: 'Banco de Bogotá', kind: 'BANK' },
  { name: 'BBVA', kind: 'BANK' },
  { name: 'Banco de Occidente', kind: 'BANK' },
  { name: 'Banco Caja Social', kind: 'BANK' },
  { name: 'Nequi', kind: 'WALLET' },
  { name: 'Daviplata', kind: 'WALLET' },
  { name: 'Bre-B (llaves)', kind: 'WALLET' },
];
export const BANK_KIND_LABELS: Record<BankKind, string> = { BANK: 'Banco', WALLET: 'Billetera digital' };

/** Medios de pago para reglas, comisiones y cuentas de destino. */
export const ACCOUNTING_METHODS: Record<string, string> = SHARED_METHODS;
export const methodName = (m: string | null | undefined) => (m ? (ACCOUNTING_METHODS[m] ?? m) : '');

/** Eventos de contabilización automática (el API también envía sus etiquetas). */
export const eventLabel = (e: string) => (ACCOUNTING_EVENTS as Record<string, { label: string }>)[e]?.label ?? e;

/** Roles y tipos de documento de un tercero. */
export const THIRD_PARTY_ROLES: Record<string, string> = SHARED_TP_ROLES;
export const DOC_TYPES: Record<string, string> = THIRD_PARTY_DOC_TYPES;

/** Ayudas "?" con explicación corta y un ejemplo en pesos. */
export const HELP: Record<string, { title: string; text: string; example?: string }> = {
  sales: {
    title: 'Tus ventas sin IVA',
    text: 'Lo que vendiste sin el IVA ni el impuesto al consumo, que son de la DIAN. Las devoluciones ya están restadas.',
    example: 'Vendiste una camisa en $119.000 con IVA: aquí cuentan $100.000; los $19.000 son de la DIAN.',
  },
  salesWithTax: {
    title: 'Cuánto vendiste',
    text: 'Todo lo que te pagaron o te deben por tus ventas del mes, con IVA. Un pedido cuenta el día en que se paga o se entrega; también suman las facturas sin pedido y restan las devoluciones y anulaciones. Debajo ves qué parte es IVA y de dónde sale cada valor.',
    example: 'Vendiste 2 camisas de $119.000: aquí ves $238.000, de los que $38.000 son IVA para la DIAN y $200.000 son tus ventas.',
  },
  salesProfit: {
    title: 'Ganancia de tus ventas',
    text: 'Tus ventas sin IVA menos lo que te costó la mercancía que vendiste, ya con los ajustes de inventario de los conteos y las mermas.',
    example: 'Vendiste $200.000 sin IVA de camisas que te costaron $120.000: ganaste $80.000 con tus ventas.',
  },
  costOfSales: {
    title: 'Lo que cuesta lo que vendiste',
    text: 'Lo que pagaste por la mercancía que salió con tus ventas, al costo promedio de tu inventario.',
    example: 'Vendiste una camisa que te costó $60.000: aquí suman $60.000.',
  },
  inventoryAdjustments: {
    title: 'Ajustes de inventario',
    text: 'Cuando un conteo encuentra mercancía de más, tu costo baja; cuando falta o se daña (mermas), tu costo sube. No es una ganancia ni un gasto aparte: corrige lo que te costó la mercancía.',
    example: 'En el conteo aparecen 3 camisas de más que costaron $90.000: tu costo de ventas baja $90.000.',
  },
  otherLines: {
    title: 'Otros ingresos y gastos',
    text: 'Lo que no viene de vender mercancía: faltantes y sobrantes de caja, comisiones de datáfono o pasarela, gastos pagados con la caja, intereses… Toca «Ver movimientos» para ver de dónde sale cada uno.',
    example: 'Al cerrar la caja faltaron $20.000 y el datáfono cobró $5.000: aquí ves −$20.000 y −$5.000.',
  },
  costs: {
    title: 'Cuánto te cuesta',
    text: 'Lo que te costó la mercancía que vendiste más los gastos del mes (comisiones, arriendo, servicios…).',
    example: 'Esa camisa te costó $60.000 y el datáfono cobró $3.000: aquí suman $63.000.',
  },
  profit: {
    title: 'Ganancia del mes',
    text: 'La ganancia de tus ventas más los otros ingresos y menos los otros gastos. Si es negativa, el mes dio pérdida.',
    example: '$80.000 de ganancia en ventas − $5.000 de comisiones del datáfono = $75.000 de ganancia del mes.',
  },
  money: {
    title: 'Dinero en caja y bancos',
    text: 'El saldo en tus cajas, cuentas de banco y billeteras según la contabilidad al final del mes.',
    example: 'Si la caja tiene $200.000 y Nequi $350.000, verás $550.000.',
  },
  doubleEntry: {
    title: 'Débitos y créditos',
    text: 'Cada movimiento tiene dos lados que deben sumar lo mismo: de dónde sale el dinero (crédito) y a dónde llega (débito).',
    example: 'Pagas $50.000 de arriendo en efectivo: débito $50.000 a «Arriendos» y crédito $50.000 a «Dinero en caja».',
  },
  framework: {
    title: 'Marco normativo',
    text: 'Es el conjunto de reglas contables que te aplica según el tamaño de tu negocio. Puedes cambiarlo después con tu contador.',
    example: 'Una tienda con 3 empleados y $80.000.000 en activos normalmente es Microempresa (Grupo 3).',
  },
  costCenter: {
    title: 'Centro de costo',
    text: 'Sirve para saber cuánto vende y gasta cada sede o área de tu negocio.',
    example: 'El arriendo de $1.500.000 del local norte se marca con el centro «Sede Norte».',
  },
  thirdParty: {
    title: 'Tercero',
    text: 'La persona o empresa con la que hiciste el movimiento: cliente, proveedor o empleado.',
    example: 'Le debes $300.000 a «Distribuidora La 14»: ese es el tercero de la cuenta por pagar.',
  },
  periods: {
    title: 'Cerrar el mes',
    text: 'Al cerrar un mes nadie puede agregar ni cambiar movimientos de esas fechas. Así tus reportes no cambian después de presentarlos.',
    example: 'Cierras noviembre después de declarar el IVA: una venta de $50.000 con fecha de noviembre ya no se puede registrar.',
  },
  rules: {
    title: 'Reglas automáticas',
    text: 'Dicen a qué cuentas va cada operación del negocio. Vienen listas; cámbialas solo con la ayuda de tu contador.',
    example: 'Una venta de $119.000 en Nequi: débito $119.000 a Nequi, crédito $100.000 a Ventas y $19.000 a IVA por pagar.',
  },
  fees: {
    title: 'Comisiones por medio de pago',
    text: 'Lo que te cobra el datáfono o la pasarela por cada pago. Se registra como gasto financiero.',
    example: 'Datáfono 2,99 % + $300: en una venta de $100.000 la comisión es $3.290.',
  },
  trialBalance: {
    title: 'Balance de prueba',
    text: 'Lista todas las cuentas con sus movimientos del mes. Si la contabilidad está bien, los débitos y créditos suman lo mismo.',
    example: 'Débitos $5.430.000 y créditos $5.430.000: cuadra.',
  },
  pending: {
    title: 'Pendientes por contabilizar',
    text: 'Operaciones que no se pudieron registrar solas, casi siempre porque falta una regla o una cuenta está inactiva. No se pierden.',
    example: 'Una venta de $80.000 con Daviplata queda pendiente si no hay cuenta para Daviplata. Créala y dale «Reintentar».',
  },
};
