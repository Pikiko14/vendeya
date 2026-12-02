import { z } from 'zod';
import { nitCheckDigit } from './einvoice';

/**
 * Contabilidad — Fase 1 (núcleo compartido entre API y panel).
 *
 * Plan Único de Cuentas (PUC) para comerciantes, Decreto 2650 de 1993: clase (1 dígito), grupo (2),
 * cuenta (4), subcuenta (6) y auxiliar (8 o más). SOLO las auxiliares reciben movimientos.
 * Todos los montos son ENTEROS en pesos colombianos (sin decimales ni flotantes).
 *
 * IMPORTANTE: las cuentas y reglas por defecto son una propuesta razonable para un comercio al por
 * menor; un contador público debe validarlas antes de usarlas para declarar (ver docs/contabilidad.md).
 *
 * "Todo debe ser amigable": cada cuenta trae un `friendlyName` en lenguaje sencillo. El panel muestra
 * el nombre técnico y el código PUC solo en "Modo contador".
 */

// ───────────────────────── Estructura del PUC ─────────────────────────

export const ACCOUNT_NATURES = { DEBIT: 'Débito', CREDIT: 'Crédito' } as const;
export type AccountNature = keyof typeof ACCOUNT_NATURES;

/** Niveles del PUC: 1 clase · 2 grupo · 3 cuenta · 4 subcuenta · 5 auxiliar. */
export const ACCOUNT_LEVELS = { 1: 'Clase', 2: 'Grupo', 3: 'Cuenta', 4: 'Subcuenta', 5: 'Auxiliar' } as const;
export type AccountLevel = keyof typeof ACCOUNT_LEVELS;

/** Nivel según la longitud del código (1, 2, 4, 6, 8+ dígitos). `null` si el código no es válido. */
export function accountLevel(code: string): AccountLevel | null {
  if (!/^\d+$/.test(code)) return null;
  const n = code.length;
  if (n === 1) return 1;
  if (n === 2) return 2;
  if (n === 4) return 3;
  if (n === 6) return 4;
  if (n >= 8 && n <= 12 && n % 2 === 0) return 5;
  return null;
}

/** Código del padre en el árbol (clase → null). */
export function parentAccountCode(code: string): string | null {
  const lvl = accountLevel(code);
  if (!lvl || lvl === 1) return null;
  if (lvl === 2) return code.slice(0, 1);
  if (lvl === 3) return code.slice(0, 2);
  if (lvl === 4) return code.slice(0, 4);
  return code.slice(0, 6);
}

/** Naturaleza por clase (1, 5, 6, 7 y 8 débito; 2, 3, 4 y 9 crédito). Las cuentas correctoras se indican explícitamente. */
export function natureForCode(code: string): AccountNature {
  return ['1', '5', '6', '7', '8'].includes(code[0] ?? '') ? 'DEBIT' : 'CREDIT';
}

export type PucSeedAccount = {
  code: string;
  name: string;
  /** Nombre en lenguaje sencillo (lo que ve quien no es contador). */
  friendlyName: string;
  nature?: AccountNature;
  requiresThirdParty?: boolean;
  requiresCostCenter?: boolean;
};

/**
 * Semilla del PUC (estructura del Decreto 2650/1993) con las cuentas que usa un comercio y las
 * auxiliares de 8 dígitos que reciben la contabilización automática. El comercio puede crear más
 * auxiliares bajo cualquier subcuenta.
 */
export const PUC_SEED: PucSeedAccount[] = [
  // ── Clase 1: Activo ──
  { code: '1', name: 'Activo', friendlyName: 'Lo que tienes' },
  { code: '11', name: 'Disponible', friendlyName: 'Dinero disponible' },
  { code: '1105', name: 'Caja', friendlyName: 'Efectivo' },
  { code: '110505', name: 'Caja general', friendlyName: 'Efectivo del negocio' },
  { code: '11050501', name: 'Caja general', friendlyName: 'Efectivo del negocio' },
  { code: '11050502', name: 'Caja punto de venta (POS)', friendlyName: 'Efectivo en las cajas del punto de venta' },
  { code: '110510', name: 'Cajas menores', friendlyName: 'Caja menor' },
  { code: '11051001', name: 'Caja menor', friendlyName: 'Caja menor (gastos pequeños)' },
  { code: '1110', name: 'Bancos', friendlyName: 'Bancos' },
  { code: '111005', name: 'Moneda nacional', friendlyName: 'Cuentas en bancos' },
  { code: '11100501', name: 'Banco principal', friendlyName: 'Tu cuenta de banco' },
  { code: '1120', name: 'Cuentas de ahorro', friendlyName: 'Cuentas de ahorro y billeteras' },
  { code: '112005', name: 'Bancos', friendlyName: 'Ahorros y billeteras digitales' },
  { code: '11200501', name: 'Billetera digital', friendlyName: 'Tu billetera digital (Nequi, Daviplata…)' },
  { code: '12', name: 'Inversiones', friendlyName: 'Inversiones' },
  { code: '1225', name: 'Certificados', friendlyName: 'Certificados de depósito' },
  { code: '122505', name: 'Certificados de depósito a término (CDT)', friendlyName: 'CDT' },
  { code: '13', name: 'Deudores', friendlyName: 'Dinero que te deben' },
  { code: '1305', name: 'Clientes', friendlyName: 'Dinero que te deben tus clientes' },
  { code: '130505', name: 'Nacionales', friendlyName: 'Clientes que te deben' },
  { code: '13050501', name: 'Clientes nacionales', friendlyName: 'Dinero que te deben tus clientes', requiresThirdParty: true },
  { code: '1330', name: 'Anticipos y avances', friendlyName: 'Pagos anticipados' },
  { code: '133005', name: 'A proveedores', friendlyName: 'Anticipos a proveedores' },
  { code: '13300501', name: 'Anticipos a proveedores', friendlyName: 'Lo que le adelantaste a proveedores', requiresThirdParty: true },
  { code: '1355', name: 'Anticipo de impuestos y contribuciones o saldos a favor', friendlyName: 'Impuestos a tu favor' },
  { code: '135515', name: 'Retención en la fuente', friendlyName: 'Retenciones que te hicieron' },
  { code: '13551501', name: 'Retención en la fuente que nos practicaron', friendlyName: 'Retención en la fuente que te descontaron', requiresThirdParty: true },
  { code: '135517', name: 'Impuesto a las ventas retenido', friendlyName: 'ReteIVA que te hicieron' },
  { code: '13551701', name: 'ReteIVA que nos practicaron', friendlyName: 'ReteIVA que te descontaron', requiresThirdParty: true },
  { code: '135518', name: 'Impuesto de industria y comercio retenido', friendlyName: 'ReteICA que te hicieron' },
  { code: '13551801', name: 'ReteICA que nos practicaron', friendlyName: 'ReteICA que te descontaron', requiresThirdParty: true },
  { code: '135520', name: 'Sobrantes en liquidación privada de impuestos', friendlyName: 'Saldos a favor en tus declaraciones' },
  { code: '13552001', name: 'Saldo a favor en declaraciones de IVA', friendlyName: 'Saldo a favor de IVA (se descuenta en la próxima declaración)' },
  { code: '13552002', name: 'Saldo a favor en declaraciones de ICA', friendlyName: 'Saldo a favor de ICA (se descuenta en la próxima declaración del municipio)' },
  { code: '135595', name: 'Otros', friendlyName: 'Otros anticipos de impuestos' },
  { code: '13559501', name: 'Anticipos del impuesto unificado SIMPLE', friendlyName: 'Anticipos que pagaste del Régimen SIMPLE' },
  { code: '1380', name: 'Deudores varios', friendlyName: 'Otros que te deben' },
  { code: '138095', name: 'Otros', friendlyName: 'Otros deudores' },
  { code: '13809501', name: 'Deudores varios', friendlyName: 'Otras personas que te deben', requiresThirdParty: true },
  { code: '1365', name: 'Cuentas por cobrar a trabajadores', friendlyName: 'Lo que te deben tus empleados' },
  { code: '136595', name: 'Otros', friendlyName: 'Otros cobros a empleados' },
  { code: '13659501', name: 'Faltantes de caja por cobrar a cajeros', friendlyName: 'Faltantes de caja que debe reponer el cajero' },
  { code: '14', name: 'Inventarios', friendlyName: 'Inventario' },
  { code: '1435', name: 'Mercancías no fabricadas por la empresa', friendlyName: 'Mercancía para vender' },
  { code: '143505', name: 'Mercancías no fabricadas por la empresa', friendlyName: 'Mercancía para vender' },
  { code: '14350501', name: 'Mercancías para la venta', friendlyName: 'Lo que tienes en inventario' },
  { code: '1465', name: 'Inventarios en tránsito', friendlyName: 'Mercancía en camino' },
  { code: '146505', name: 'Mercancías en tránsito', friendlyName: 'Mercancía comprada que aún no llega' },
  { code: '14650501', name: 'Mercancías en tránsito', friendlyName: 'Mercancía comprada que aún no llega' },
  { code: '15', name: 'Propiedades, planta y equipo', friendlyName: 'Equipos y muebles' },
  { code: '1524', name: 'Equipo de oficina', friendlyName: 'Muebles y equipo' },
  { code: '152405', name: 'Muebles y enseres', friendlyName: 'Muebles' },
  { code: '15240501', name: 'Muebles y enseres', friendlyName: 'Muebles del negocio' },
  { code: '1528', name: 'Equipo de computación y comunicación', friendlyName: 'Computadores y celulares' },
  { code: '152805', name: 'Equipos de procesamiento de datos', friendlyName: 'Computadores' },
  { code: '15280501', name: 'Equipos de cómputo', friendlyName: 'Computadores y equipos' },
  { code: '1592', name: 'Depreciación acumulada', friendlyName: 'Desgaste acumulado de los equipos', nature: 'CREDIT' },
  { code: '159215', name: 'Equipo de oficina', friendlyName: 'Desgaste de muebles', nature: 'CREDIT' },
  { code: '15921501', name: 'Depreciación equipo de oficina', friendlyName: 'Desgaste de muebles', nature: 'CREDIT' },
  { code: '17', name: 'Diferidos', friendlyName: 'Gastos pagados por adelantado' },
  { code: '1705', name: 'Gastos pagados por anticipado', friendlyName: 'Gastos pagados por adelantado' },
  { code: '170520', name: 'Arrendamientos', friendlyName: 'Arriendo pagado por adelantado' },
  { code: '17052001', name: 'Arrendamientos pagados por anticipado', friendlyName: 'Arriendo pagado por adelantado' },

  // ── Clase 2: Pasivo ──
  { code: '2', name: 'Pasivo', friendlyName: 'Lo que debes' },
  { code: '21', name: 'Obligaciones financieras', friendlyName: 'Préstamos' },
  { code: '2105', name: 'Bancos nacionales', friendlyName: 'Préstamos de bancos' },
  { code: '210510', name: 'Pagarés', friendlyName: 'Préstamos bancarios' },
  { code: '21051001', name: 'Pagarés bancarios', friendlyName: 'Préstamos que debes al banco', requiresThirdParty: true },
  { code: '22', name: 'Proveedores', friendlyName: 'Lo que le debes a tus proveedores' },
  { code: '2205', name: 'Nacionales', friendlyName: 'Proveedores' },
  { code: '220505', name: 'Proveedores nacionales', friendlyName: 'Proveedores' },
  { code: '22050501', name: 'Proveedores nacionales', friendlyName: 'Lo que le debes a tus proveedores', requiresThirdParty: true },
  { code: '23', name: 'Cuentas por pagar', friendlyName: 'Cuentas por pagar' },
  { code: '2335', name: 'Costos y gastos por pagar', friendlyName: 'Gastos por pagar' },
  { code: '233595', name: 'Otros', friendlyName: 'Otros gastos por pagar' },
  { code: '23359501', name: 'Costos y gastos por pagar', friendlyName: 'Gastos que aún no has pagado', requiresThirdParty: true },
  { code: '2365', name: 'Retención en la fuente', friendlyName: 'Retenciones por pagar a la DIAN' },
  { code: '236540', name: 'Compras', friendlyName: 'Retención por compras' },
  { code: '23654001', name: 'Retención en la fuente por compras', friendlyName: 'Retención que descontaste a proveedores', requiresThirdParty: true },
  { code: '236515', name: 'Honorarios', friendlyName: 'Retención por honorarios' },
  { code: '23651501', name: 'Retención en la fuente por honorarios', friendlyName: 'Retención que descontaste por honorarios', requiresThirdParty: true },
  { code: '236525', name: 'Servicios', friendlyName: 'Retención por servicios' },
  { code: '23652501', name: 'Retención en la fuente por servicios', friendlyName: 'Retención que descontaste por servicios', requiresThirdParty: true },
  { code: '23652502', name: 'Retención en la fuente por transporte de carga', friendlyName: 'Retención que descontaste por fletes', requiresThirdParty: true },
  { code: '236530', name: 'Arrendamientos', friendlyName: 'Retención por arriendos' },
  { code: '23653001', name: 'Retención en la fuente por arrendamientos', friendlyName: 'Retención que descontaste por arriendo', requiresThirdParty: true },
  { code: '2367', name: 'Impuesto a las ventas retenido', friendlyName: 'ReteIVA por pagar a la DIAN' },
  { code: '236701', name: 'Impuesto a las ventas retenido', friendlyName: 'ReteIVA que descontaste' },
  { code: '23670101', name: 'ReteIVA practicado por pagar', friendlyName: 'ReteIVA que descontaste a proveedores', requiresThirdParty: true },
  { code: '2368', name: 'Impuesto de industria y comercio retenido', friendlyName: 'ReteICA por pagar al municipio' },
  { code: '236801', name: 'Impuesto de industria y comercio retenido', friendlyName: 'ReteICA que descontaste' },
  { code: '23680101', name: 'ReteICA practicado por pagar', friendlyName: 'ReteICA que descontaste a proveedores', requiresThirdParty: true },
  { code: '24', name: 'Impuestos, gravámenes y tasas', friendlyName: 'Impuestos por pagar' },
  { code: '2404', name: 'De renta y complementarios', friendlyName: 'Impuesto de renta por pagar' },
  { code: '240405', name: 'Vigencia fiscal corriente', friendlyName: 'Impuesto de renta del año' },
  { code: '24040501', name: 'Impuesto unificado SIMPLE por pagar', friendlyName: 'Impuesto SIMPLE del año por pagar' },
  { code: '2408', name: 'Impuesto sobre las ventas por pagar', friendlyName: 'IVA por pagar' },
  { code: '240801', name: 'IVA generado', friendlyName: 'IVA que cobraste' },
  { code: '24080101', name: 'IVA generado en ventas', friendlyName: 'IVA que cobraste y debes pagar a la DIAN' },
  { code: '240802', name: 'IVA descontable', friendlyName: 'IVA que pagaste en compras' },
  { code: '24080201', name: 'IVA descontable en compras', friendlyName: 'IVA de tus compras (se descuenta)', nature: 'DEBIT' },
  { code: '240805', name: 'IVA por pagar según declaración', friendlyName: 'IVA declarado por pagar' },
  { code: '24080501', name: 'IVA por pagar según declaración', friendlyName: 'IVA que declaraste y falta pagar a la DIAN' },
  { code: '2412', name: 'De industria y comercio', friendlyName: 'ICA por pagar' },
  { code: '241205', name: 'Vigencia fiscal corriente', friendlyName: 'ICA del año' },
  { code: '24120501', name: 'Impuesto de industria y comercio', friendlyName: 'ICA por pagar al municipio' },
  { code: '24120502', name: 'Impuesto de avisos y tableros', friendlyName: 'Avisos y tableros por pagar al municipio' },
  { code: '24120503', name: 'Sobretasa bomberil', friendlyName: 'Sobretasa bomberil por pagar al municipio' },
  { code: '2495', name: 'Otros', friendlyName: 'Otros impuestos por pagar' },
  { code: '249505', name: 'Impuesto nacional al consumo', friendlyName: 'Impuesto al consumo (INC)' },
  { code: '24950501', name: 'Impuesto nacional al consumo (INC) por pagar', friendlyName: 'Impuesto al consumo que cobraste' },
  { code: '24950502', name: 'Impuesto nacional al consumo de bolsas plásticas por pagar', friendlyName: 'Impuesto de las bolsas plásticas que entregaste' },
  { code: '25', name: 'Obligaciones laborales', friendlyName: 'Lo que debes a tus empleados' },
  { code: '2505', name: 'Salarios por pagar', friendlyName: 'Sueldos por pagar' },
  { code: '250505', name: 'Salarios por pagar', friendlyName: 'Sueldos por pagar' },
  { code: '25050501', name: 'Salarios por pagar', friendlyName: 'Sueldos por pagar', requiresThirdParty: true },
  { code: '28', name: 'Otros pasivos', friendlyName: 'Otras deudas' },
  { code: '2805', name: 'Anticipos y avances recibidos', friendlyName: 'Anticipos de clientes' },
  { code: '280505', name: 'De clientes', friendlyName: 'Lo que te pagaron por adelantado' },
  { code: '28050501', name: 'Anticipos de clientes', friendlyName: 'Lo que te pagaron por adelantado', requiresThirdParty: true },

  // ── Clase 3: Patrimonio ──
  { code: '3', name: 'Patrimonio', friendlyName: 'Lo que es tuyo (patrimonio)' },
  { code: '31', name: 'Capital social', friendlyName: 'Capital' },
  { code: '3105', name: 'Capital suscrito y pagado', friendlyName: 'Capital de la empresa' },
  { code: '310505', name: 'Capital autorizado', friendlyName: 'Capital' },
  { code: '31050501', name: 'Capital autorizado', friendlyName: 'Capital de la empresa' },
  { code: '3115', name: 'Aportes sociales', friendlyName: 'Aportes de los socios' },
  { code: '311505', name: 'Cuotas o partes de interés social', friendlyName: 'Aportes de los socios' },
  { code: '31150501', name: 'Aportes de socios', friendlyName: 'Lo que aportaron los dueños', requiresThirdParty: true },
  { code: '36', name: 'Resultados del ejercicio', friendlyName: 'Ganancia o pérdida del año' },
  { code: '3605', name: 'Utilidad del ejercicio', friendlyName: 'Ganancia del año' },
  { code: '360505', name: 'Utilidad del ejercicio', friendlyName: 'Ganancia del año' },
  { code: '36050501', name: 'Utilidad del ejercicio', friendlyName: 'Ganancia del año' },
  { code: '3610', name: 'Pérdida del ejercicio', friendlyName: 'Pérdida del año', nature: 'DEBIT' },
  { code: '361005', name: 'Pérdida del ejercicio', friendlyName: 'Pérdida del año', nature: 'DEBIT' },
  { code: '36100501', name: 'Pérdida del ejercicio', friendlyName: 'Pérdida del año', nature: 'DEBIT' },
  { code: '37', name: 'Resultados de ejercicios anteriores', friendlyName: 'Ganancias de años anteriores' },
  { code: '3705', name: 'Utilidades acumuladas', friendlyName: 'Ganancias acumuladas' },
  { code: '370505', name: 'Utilidades acumuladas', friendlyName: 'Ganancias acumuladas' },
  { code: '37050501', name: 'Utilidades acumuladas', friendlyName: 'Ganancias de años anteriores' },
  { code: '37050502', name: 'Saldos iniciales', friendlyName: 'Lo que ya tenías al empezar (saldos iniciales)' },

  // ── Clase 4: Ingresos ──
  { code: '4', name: 'Ingresos', friendlyName: 'Lo que ganaste (ingresos)' },
  { code: '41', name: 'Operacionales', friendlyName: 'Ventas' },
  { code: '4135', name: 'Comercio al por mayor y al por menor', friendlyName: 'Ventas de mercancía' },
  { code: '413595', name: 'Venta de otros productos', friendlyName: 'Ventas de mercancía' },
  { code: '41359501', name: 'Venta de mercancías', friendlyName: 'Lo que vendiste' },
  { code: '41359502', name: 'Ingresos por domicilios', friendlyName: 'Domicilios que cobraste' },
  { code: '4175', name: 'Devoluciones en ventas (DB)', friendlyName: 'Devoluciones de clientes', nature: 'DEBIT' },
  { code: '417505', name: 'Comercio al por mayor y al por menor', friendlyName: 'Devoluciones de clientes', nature: 'DEBIT' },
  { code: '41750501', name: 'Devoluciones en ventas', friendlyName: 'Devoluciones y notas crédito', nature: 'DEBIT' },
  { code: '42', name: 'No operacionales', friendlyName: 'Otros ingresos' },
  { code: '4210', name: 'Financieros', friendlyName: 'Intereses que recibiste' },
  { code: '421005', name: 'Intereses', friendlyName: 'Intereses' },
  { code: '42100501', name: 'Intereses bancarios', friendlyName: 'Intereses que te pagó el banco' },
  { code: '4250', name: 'Recuperaciones', friendlyName: 'Recuperaciones y sobrantes' },
  { code: '425050', name: 'Reintegro de otros costos y gastos', friendlyName: 'Sobrantes' },
  { code: '42505001', name: 'Sobrantes de caja', friendlyName: 'Dinero de más en la caja' },
  { code: '42505002', name: 'Sobrantes de inventario', friendlyName: 'Mercancía de más en el inventario' },
  { code: '4295', name: 'Diversos', friendlyName: 'Otros ingresos' },
  { code: '429595', name: 'Otros', friendlyName: 'Otros ingresos' },
  { code: '42959501', name: 'Otros ingresos diversos', friendlyName: 'Otros ingresos' },
  { code: '429581', name: 'Ajuste al peso', friendlyName: 'Redondeos a tu favor' },
  { code: '42958101', name: 'Ajuste al peso', friendlyName: 'Redondeo de declaraciones a tu favor' },

  // ── Clase 5: Gastos ──
  { code: '5', name: 'Gastos', friendlyName: 'Lo que gastaste' },
  { code: '51', name: 'Operacionales de administración', friendlyName: 'Gastos del negocio' },
  { code: '5105', name: 'Gastos de personal', friendlyName: 'Sueldos' },
  { code: '510506', name: 'Sueldos', friendlyName: 'Sueldos' },
  { code: '51050601', name: 'Sueldos', friendlyName: 'Sueldos de empleados', requiresThirdParty: true },
  { code: '5110', name: 'Honorarios', friendlyName: 'Honorarios' },
  { code: '511095', name: 'Otros', friendlyName: 'Honorarios de profesionales' },
  { code: '51109501', name: 'Honorarios', friendlyName: 'Contador, abogado y otros profesionales', requiresThirdParty: true },
  { code: '5115', name: 'Impuestos', friendlyName: 'Impuestos del negocio' },
  { code: '511505', name: 'Industria y comercio', friendlyName: 'Industria y comercio (ICA)' },
  { code: '51150501', name: 'Impuesto de industria y comercio', friendlyName: 'ICA del municipio' },
  { code: '51150502', name: 'Impuesto de avisos y tableros', friendlyName: 'Avisos y tableros' },
  { code: '51150503', name: 'Sobretasa bomberil', friendlyName: 'Sobretasa bomberil' },
  { code: '5120', name: 'Arrendamientos', friendlyName: 'Arriendo' },
  { code: '512010', name: 'Construcciones y edificaciones', friendlyName: 'Arriendo del local' },
  { code: '51201001', name: 'Arrendamiento de local', friendlyName: 'Arriendo del local', requiresThirdParty: true },
  { code: '5135', name: 'Servicios', friendlyName: 'Servicios' },
  { code: '513530', name: 'Energía eléctrica', friendlyName: 'Luz' },
  { code: '51353001', name: 'Energía eléctrica', friendlyName: 'Recibo de la luz' },
  { code: '513535', name: 'Teléfono', friendlyName: 'Teléfono e internet' },
  { code: '51353501', name: 'Teléfono e internet', friendlyName: 'Teléfono e internet' },
  { code: '513595', name: 'Otros', friendlyName: 'Otros servicios' },
  { code: '51359501', name: 'Servicios públicos', friendlyName: 'Agua, luz y gas' },
  { code: '5145', name: 'Mantenimiento y reparaciones', friendlyName: 'Mantenimiento y arreglos' },
  { code: '514510', name: 'Construcciones y edificaciones', friendlyName: 'Arreglos del local' },
  { code: '51451001', name: 'Mantenimiento y reparaciones del local', friendlyName: 'Mantenimiento y arreglos' },
  { code: '5195', name: 'Diversos', friendlyName: 'Otros gastos' },
  { code: '519525', name: 'Elementos de aseo y cafetería', friendlyName: 'Aseo y cafetería' },
  { code: '51952501', name: 'Elementos de aseo y cafetería', friendlyName: 'Productos de aseo y cafetería' },
  { code: '519530', name: 'Útiles, papelería y fotocopias', friendlyName: 'Papelería' },
  { code: '51953001', name: 'Útiles, papelería y fotocopias', friendlyName: 'Papelería y fotocopias' },
  { code: '519595', name: 'Otros', friendlyName: 'Otros gastos' },
  { code: '51959501', name: 'Gastos pagados desde la caja', friendlyName: 'Gastos pagados con dinero de la caja' },
  { code: '51959502', name: 'Faltantes y mermas anormales de inventario', friendlyName: 'Mercancía perdida o dañada fuera de lo normal' },
  { code: '51959599', name: 'Otros gastos diversos', friendlyName: 'Otros gastos' },
  { code: '52', name: 'Operacionales de ventas', friendlyName: 'Gastos de ventas' },
  { code: '5235', name: 'Servicios', friendlyName: 'Servicios para vender' },
  { code: '523550', name: 'Transporte, fletes y acarreos', friendlyName: 'Domicilios y envíos' },
  { code: '52355001', name: 'Transporte, fletes y acarreos', friendlyName: 'Domicilios y envíos que pagaste' },
  { code: '523560', name: 'Publicidad, propaganda y promoción', friendlyName: 'Publicidad' },
  { code: '52356001', name: 'Publicidad, propaganda y promoción', friendlyName: 'Publicidad y promoción' },
  { code: '53', name: 'No operacionales', friendlyName: 'Gastos financieros y otros' },
  { code: '5305', name: 'Financieros', friendlyName: 'Gastos financieros' },
  { code: '530505', name: 'Gastos bancarios', friendlyName: 'Lo que te cobra el banco' },
  { code: '53050501', name: 'Gastos bancarios', friendlyName: 'Lo que te cobra el banco' },
  { code: '530515', name: 'Comisiones', friendlyName: 'Comisiones' },
  { code: '53051501', name: 'Comisiones de pasarelas y datáfonos', friendlyName: 'Comisiones por cobros con tarjeta o en línea' },
  { code: '530520', name: 'Intereses', friendlyName: 'Intereses que pagaste' },
  { code: '53052001', name: 'Intereses', friendlyName: 'Intereses de préstamos' },
  { code: '53052002', name: 'Intereses de mora por impuestos', friendlyName: 'Intereses por pagar tarde los impuestos' },
  { code: '5395', name: 'Gastos diversos', friendlyName: 'Otros gastos' },
  { code: '539581', name: 'Ajuste al peso', friendlyName: 'Redondeos' },
  { code: '53958101', name: 'Ajuste al peso', friendlyName: 'Redondeo de declaraciones a tu cargo' },
  { code: '5315', name: 'Gastos extraordinarios', friendlyName: 'Pérdidas' },
  { code: '531595', name: 'Otros', friendlyName: 'Faltantes y mermas' },
  { code: '53159501', name: 'Faltantes de caja', friendlyName: 'Dinero que faltó en la caja' },
  { code: '53159502', name: 'Mermas y pérdidas de inventario', friendlyName: 'Mercancía dañada, vencida o perdida' },
  { code: '54', name: 'Impuesto de renta y complementarios', friendlyName: 'Impuesto de renta' },
  { code: '5405', name: 'Impuesto de renta y complementarios', friendlyName: 'Impuesto de renta' },
  { code: '540505', name: 'Impuesto de renta y complementarios', friendlyName: 'Impuesto de renta del año' },
  { code: '54050501', name: 'Impuesto unificado SIMPLE', friendlyName: 'Impuesto del Régimen SIMPLE del año' },

  // ── Clase 6: Costos de ventas ──
  { code: '6', name: 'Costos de ventas', friendlyName: 'Lo que cuesta lo que vendiste' },
  { code: '61', name: 'Costo de ventas y de prestación de servicios', friendlyName: 'Costo de ventas' },
  { code: '6135', name: 'Comercio al por mayor y al por menor', friendlyName: 'Costo de la mercancía vendida' },
  { code: '613595', name: 'Venta de otros productos', friendlyName: 'Costo de la mercancía vendida' },
  { code: '61359501', name: 'Costo de mercancías vendidas', friendlyName: 'Lo que te costó lo que vendiste' },

  // ── Clases 7, 8 y 9 (encabezados) ──
  { code: '7', name: 'Costos de producción o de operación', friendlyName: 'Costos de producción' },
  { code: '8', name: 'Cuentas de orden deudoras', friendlyName: 'Cuentas de control (deudoras)' },
  { code: '9', name: 'Cuentas de orden acreedoras', friendlyName: 'Cuentas de control (acreedoras)' },
];

const PUC_BY_CODE = new Map(PUC_SEED.map((a) => [a.code, a]));

/** Nombre sencillo de una cuenta de la semilla (o el de su padre más cercano). */
export function friendlyAccountName(code: string, fallback?: string): string {
  let c: string | null = code;
  while (c) {
    const a = PUC_BY_CODE.get(c);
    if (a) return c === code ? a.friendlyName : (fallback ?? a.friendlyName);
    c = parentAccountCode(c);
  }
  return fallback ?? code;
}

/** Texto a mostrar según el modo: contador (código + nombre técnico) o sencillo. */
export function accountLabel(a: { code: string; name: string; friendlyName?: string | null }, accountantMode: boolean): string {
  return accountantMode ? `${a.code} · ${a.name}` : (a.friendlyName ?? friendlyAccountName(a.code, a.name));
}

// ───────────────────────── Cuentas por defecto y reglas ─────────────────────────

/** Medios de pago que la contabilidad distingue (pedidos en línea + POS). */
export const ACCOUNTING_METHODS = {
  CASH: 'Efectivo',
  CASH_ON_DELIVERY: 'Contraentrega (efectivo)',
  CARD: 'Datáfono (tarjeta)',
  NEQUI: 'Nequi',
  DAVIPLATA: 'Daviplata',
  BRE_B: 'Bre-B',
  TRANSFER: 'Transferencia bancaria',
  ONLINE: 'Pago en línea (Wompi)',
} as const;
export type AccountingMethod = keyof typeof ACCOUNTING_METHODS;
export const ACCOUNTING_METHOD_KEYS = Object.keys(ACCOUNTING_METHODS) as [AccountingMethod, ...AccountingMethod[]];

/** Normaliza los códigos de medio de pago del POS y de pedidos (p. ej. BREB → BRE_B). */
export function normalizeAccountingMethod(m: string | null | undefined): AccountingMethod {
  const v = String(m ?? '').toUpperCase();
  if (v === 'BREB') return 'BRE_B';
  return (v in ACCOUNTING_METHODS ? v : 'TRANSFER') as AccountingMethod;
}

/** Cuenta por defecto donde entra el dinero de cada medio de pago. */
export const DEFAULT_PAYMENT_ACCOUNTS: Record<AccountingMethod, string> = {
  CASH: '11050501',
  CASH_ON_DELIVERY: '11050501',
  CARD: '11100501',
  NEQUI: '11200501',
  DAVIPLATA: '11200501',
  BRE_B: '11100501',
  TRANSFER: '11100501',
  ONLINE: '11100501',
};

type RoleDef = { label: string; help: string; default: string; byCategory?: boolean; byMethod?: boolean };
type EventDef = { label: string; friendly: string; help: string; roles: Record<string, RoleDef> };

/**
 * Eventos de contabilización automática y cuentas por defecto de cada papel (rol) de la regla.
 * Las reglas del comercio pueden cambiar cualquier cuenta y sobrescribirla por categoría de
 * producto (`byCategory`) o por medio de pago (`byMethod`).
 */
export const ACCOUNTING_EVENTS = {
  SALE: {
    label: 'Venta',
    friendly: 'Cuando vendes',
    help: 'Pedido pagado o entregado, venta del punto de venta o factura electrónica aceptada. Ej.: vendes $119.000 con IVA: $100.000 son ingreso y $19.000 IVA que debes a la DIAN.',
    roles: {
      receivable: { label: 'Dinero que te deben (clientes)', help: 'Queda la deuda del cliente hasta que te paga.', default: '13050501' },
      income: { label: 'Ingresos por ventas', help: 'El valor de la venta sin impuestos.', default: '41359501', byCategory: true },
      shipping: { label: 'Domicilios cobrados', help: 'Lo que cobras por envíos.', default: '41359502' },
      iva: { label: 'IVA generado', help: 'IVA que cobraste y pagas a la DIAN.', default: '24080101' },
      inc: { label: 'Impuesto al consumo (INC)', help: 'INC que cobraste (restaurantes, bares).', default: '24950501' },
      plasticBags: { label: 'Impuesto a las bolsas plásticas', help: 'Bolsas que entregaste × tarifa del año: se separa del ingreso de la venta.', default: '24950502' },
      retefuente: { label: 'Retención en la fuente que te hicieron', help: 'Lo que el cliente descontó como anticipo de renta.', default: '13551501' },
      reteiva: { label: 'ReteIVA que te hicieron', help: 'Parte del IVA que el cliente retuvo.', default: '13551701' },
      reteica: { label: 'ReteICA que te hicieron', help: 'Anticipo de industria y comercio que retuvo el cliente.', default: '13551801' },
    },
  },
  POS_SALE: {
    label: 'Venta en el punto de venta',
    friendly: 'Efectivo que entra a la caja del POS',
    help: 'El efectivo de las ventas del POS entra a la caja del punto de venta; los demás medios van a su banco o billetera.',
    roles: { cash: { label: 'Caja del punto de venta', help: 'Efectivo que recibe la caja.', default: '11050502' } },
  },
  RECEIPT: {
    label: 'Recaudo',
    friendly: 'Cuando te pagan',
    help: 'Pago confirmado de un pedido. Ej.: te pagan $100.000 por Wompi con comisión de $3.000: entran $97.000 al banco y $3.000 son gasto.',
    roles: {
      payment: { label: 'Dónde entra el dinero', help: 'Caja, banco o billetera según el medio de pago.', default: '11100501', byMethod: true },
      fee: { label: 'Comisión de pasarela o datáfono', help: 'Lo que te cobra la pasarela o el datáfono.', default: '53051501', byMethod: true },
      receivable: { label: 'Dinero que te deben (clientes)', help: 'Se descuenta la deuda del cliente.', default: '13050501' },
    },
  },
  COST_OF_SALES: {
    label: 'Costo de ventas',
    friendly: 'Lo que te costó lo que vendiste',
    help: 'Sale del inventario al costo promedio del kardex. Ej.: vendes algo que te costó $60.000.',
    roles: {
      cost: { label: 'Costo de ventas', help: 'Lo que te costó la mercancía vendida.', default: '61359501', byCategory: true },
      inventory: { label: 'Inventario', help: 'La mercancía que sale.', default: '14350501' },
    },
  },
  SALE_RETURN: {
    label: 'Nota crédito o devolución',
    friendly: 'Cuando devuelves dinero o anulas una venta',
    help: 'Nota crédito aceptada que no corresponde a una anulación ya contabilizada.',
    roles: {
      returns: { label: 'Devoluciones en ventas', help: 'Disminuye tus ventas.', default: '41750501' },
      iva: { label: 'IVA generado', help: 'Se reversa el IVA.', default: '24080101' },
      inc: { label: 'Impuesto al consumo (INC)', help: 'Se reversa el INC.', default: '24950501' },
      receivable: { label: 'Dinero que te deben (clientes)', help: 'Se disminuye la deuda del cliente.', default: '13050501' },
    },
  },
  CASH_OPEN: {
    label: 'Apertura de caja',
    friendly: 'Base de la caja al abrir el turno',
    help: 'Traslado de la base desde la caja general a la caja del punto de venta.',
    roles: {
      cashPos: { label: 'Caja del punto de venta', help: 'Recibe la base.', default: '11050502' },
      cashGeneral: { label: 'Caja general', help: 'De donde sale la base.', default: '11050501' },
    },
  },
  CASH_MOVEMENT: {
    label: 'Movimientos de caja',
    friendly: 'Ingresos, gastos y retiros de la caja',
    help: 'Ingreso: entra efectivo a la caja. Egreso: un gasto pagado con la caja. Retiro: el efectivo pasa a la caja fuerte.',
    roles: {
      cashPos: { label: 'Caja del punto de venta', help: 'La caja del turno.', default: '11050502' },
      cashGeneral: { label: 'Caja general (caja fuerte)', help: 'Contrapartida de ingresos y retiros.', default: '11050501' },
      expense: { label: 'Gastos pagados con la caja', help: 'Egresos de caja.', default: '51959501' },
    },
  },
  CASH_CLOSE: {
    label: 'Cierre de caja (arqueo)',
    friendly: 'Lo que pasa con el efectivo al cerrar el turno',
    help: 'El efectivo contado pasa a la caja general. Si falta dinero es un gasto (o, si así lo configuras, una deuda del cajero) y si sobra es un ingreso. Ej.: esperabas $500.000 y contaste $498.000: faltante de $2.000.',
    roles: {
      cashPos: { label: 'Caja del punto de venta', help: 'Se vacía al cerrar.', default: '11050502' },
      cashGeneral: { label: 'Caja general', help: 'Recibe lo contado.', default: '11050501' },
      shortage: { label: 'Faltantes de caja (gasto)', help: 'Dinero que faltó y asume el negocio.', default: '53159501' },
      shortageEmployee: { label: 'Faltantes de caja a cargo del cajero', help: 'Dinero que faltó y debe reponer el cajero (cuenta por cobrar a trabajadores).', default: '13659501' },
      overage: { label: 'Sobrantes de caja', help: 'Dinero de más.', default: '42505001' },
    },
  },
  PURCHASE: {
    label: 'Compra de mercancía',
    friendly: 'Cuando le compras a un proveedor',
    help: 'Factura de compra: la mercancía entra al inventario (sin IVA), el IVA se descuenta y lo que debes queda por pagar al proveedor, menos las retenciones que le practicas. Ej.: compras $100.000 + IVA $19.000 con retención de $2.500: debes $116.500.',
    roles: {
      inventory: { label: 'Inventario', help: 'Mercancía que entra.', default: '14350501' },
      inTransit: { label: 'Mercancía en tránsito', help: 'Mercancía facturada que aún no llega a la bodega.', default: '14650501' },
      iva: { label: 'IVA descontable', help: 'IVA de tus compras que restas del IVA que cobras.', default: '24080201' },
      payable: { label: 'Proveedores', help: 'Lo que le debes al proveedor.', default: '22050501' },
      returnDifference: { label: 'Diferencia en devoluciones a proveedores', help: 'La mercancía devuelta sale del inventario al costo promedio y el proveedor la descuenta al precio de compra: la diferencia ajusta el costo de ventas.', default: '61359501' },
    },
  },
  EXPENSE: {
    label: 'Gastos',
    friendly: 'Cuando pagas un gasto',
    help: 'Cada categoría de gasto va a su cuenta. Ej.: pagas el arriendo de $1.200.000: es gasto de arriendo.',
    roles: {
      rent: { label: 'Arriendo', help: 'Arriendo del local o bodega.', default: '51201001' },
      utilities: { label: 'Servicios públicos', help: 'Agua, luz y gas.', default: '51359501' },
      internet: { label: 'Internet y teléfono', help: 'Planes de internet y celular.', default: '51353501' },
      advertising: { label: 'Publicidad', help: 'Pauta, volantes, promoción.', default: '52356001' },
      transport: { label: 'Transporte', help: 'Fletes, domicilios y envíos.', default: '52355001' },
      maintenance: { label: 'Mantenimiento', help: 'Arreglos del local y equipos.', default: '51451001' },
      fees: { label: 'Honorarios', help: 'Contador, abogado y otros profesionales.', default: '51109501' },
      stationery: { label: 'Papelería', help: 'Útiles, papelería y fotocopias.', default: '51953001' },
      cleaning: { label: 'Aseo', help: 'Productos de aseo y cafetería.', default: '51952501' },
      other: { label: 'Otros gastos', help: 'Lo que no entra en otra categoría.', default: '51959599' },
      payable: { label: 'Gastos por pagar', help: 'Gastos que quedaron a crédito.', default: '23359501' },
    },
  },
  WITHHOLDING_PRACTICED: {
    label: 'Retenciones que practicas',
    friendly: 'Lo que le descuentas al proveedor para pagarlo a la DIAN o al municipio',
    help: 'Si eres agente de retención, descuentas una parte del pago al proveedor y la declaras. Ej.: compra de $1.000.000 con retención del 2,5 %: le pagas $975.000 y $25.000 son para la DIAN.',
    roles: {
      purchases: { label: 'Retención por compras', help: 'Concepto compras.', default: '23654001' },
      services: { label: 'Retención por servicios', help: 'Servicios en general, hoteles y restaurantes.', default: '23652501' },
      fees: { label: 'Retención por honorarios', help: 'Profesionales independientes.', default: '23651501' },
      rent: { label: 'Retención por arrendamientos', help: 'Arriendo de inmuebles.', default: '23653001' },
      transport: { label: 'Retención por transporte de carga', help: 'Fletes.', default: '23652502' },
      reteiva: { label: 'ReteIVA practicado', help: 'Parte del IVA que retienes al proveedor.', default: '23670101' },
      reteica: { label: 'ReteICA practicado', help: 'Industria y comercio que retienes al proveedor.', default: '23680101' },
    },
  },
  PETTY_CASH: {
    label: 'Caja menor',
    friendly: 'El fondo para gastos pequeños',
    help: 'El fondo se crea con dinero del banco o de la caja general. Los gastos se registran en su cuenta cuando se reembolsa (legalización) y el reembolso vuelve a llenar el fondo.',
    roles: {
      fund: { label: 'Caja menor', help: 'Cuenta del fondo (cada fondo tiene su auxiliar 110510xx).', default: '11051001' },
      source: { label: 'De dónde sale el dinero del fondo', help: 'Banco o caja general que llena la caja menor.', default: '11100501' },
      shortage: { label: 'Faltantes en el arqueo', help: 'Dinero que faltó en la caja menor.', default: '53159501' },
      overage: { label: 'Sobrantes en el arqueo', help: 'Dinero de más en la caja menor.', default: '42505001' },
    },
  },
  INVENTORY_ADJUSTMENT: {
    label: 'Ajustes y mermas de inventario',
    friendly: 'Mercancía perdida, dañada o encontrada',
    help: 'Por defecto los ajustes corrigen el costo de la mercancía (práctica común con NIIF para Pymes): si sobra mercancía tu costo baja y si falta o se daña tu costo sube. Ej.: en el conteo aparecen 2 camisetas de más que costaron $30.000: tu costo de ventas baja $30.000.',
    roles: {
      inventory: { label: 'Inventario', help: 'Mercancía que sale o entra.', default: '14350501' },
      gain: { label: 'Sobrantes de inventario (conteo o ajuste)', help: 'Mercancía encontrada de más: disminuye el costo de ventas. Alternativa: 42505002 Recuperaciones.', default: '61359501' },
      loss: { label: 'Faltantes de inventario (conteo o ajuste)', help: 'Mercancía que no apareció: aumenta el costo de ventas. Alternativa para faltantes anormales: 51959502.', default: '61359501' },
      waste: { label: 'Mermas', help: 'Mercancía dañada o vencida: aumenta el costo de ventas. Alternativa para mermas anormales: 51959502.', default: '61359501' },
    },
  },
  INITIAL_INVENTORY: {
    label: 'Inventario inicial',
    friendly: 'La mercancía con la que empiezas',
    help: 'La mercancía que ya tenías cuando empezaste a usar VendeYa. Se registra como saldo inicial (patrimonio), no como ganancia. Ej.: empiezas con 100 camisetas que te costaron $1.500.000.',
    roles: {
      inventory: { label: 'Inventario', help: 'Mercancía que ya tenías.', default: '14350501' },
      equity: { label: 'Saldos iniciales (patrimonio)', help: 'Contrapartida de los saldos con los que empiezas.', default: '37050502' },
    },
  },
  TAX_SETTLEMENT: {
    label: 'Declaraciones de impuestos',
    friendly: 'Cuando presentas y pagas el IVA y las retenciones',
    help: 'Al presentar el IVA se cierra el IVA que cobraste contra el IVA de tus compras y la ReteIVA que te hicieron: queda el IVA por pagar (o el saldo a favor). Al pagar, sale el dinero del banco. Las retenciones se pagan directo desde las cuentas 2365 y 2367. Ej.: cobraste $190.000 de IVA y pagaste $76.000 en compras: declaras y pagas $114.000.',
    roles: {
      ivaGenerated: { label: 'IVA generado', help: 'Se cierra al presentar.', default: '24080101' },
      ivaDeductible: { label: 'IVA descontable', help: 'Se cierra al presentar (solo el que tiene soporte válido).', default: '24080201' },
      reteIvaSuffered: { label: 'ReteIVA que te hicieron', help: 'Se descuenta en la declaración.', default: '13551701' },
      ivaPayable: { label: 'IVA por pagar según declaración', help: 'Lo que quedó por pagar a la DIAN.', default: '24080501' },
      ivaFavor: { label: 'Saldo a favor de IVA', help: 'Saldo a favor que pasa a la próxima declaración.', default: '13552001' },
      interest: { label: 'Intereses de mora', help: 'Intereses por pagar después del vencimiento.', default: '53052002' },
      roundingIncome: { label: 'Ajuste al peso a tu favor', help: 'La DIAN pide valores en miles: la diferencia del redondeo.', default: '42958101' },
      roundingExpense: { label: 'Ajuste al peso a tu cargo', help: 'La DIAN pide valores en miles: la diferencia del redondeo.', default: '53958101' },
    },
  },
  LOCAL_TAXES: {
    label: 'ICA, impuesto al consumo y SIMPLE',
    friendly: 'Cuando presentas y pagas el ICA, el impuesto al consumo o el SIMPLE',
    help: 'ICA: al presentar se registra el gasto (ICA, avisos y tableros, bomberil) contra las retenciones de ICA que te hicieron y el ICA por pagar. ReteICA e impuesto al consumo: al pagar se cancelan los pasivos. SIMPLE: los anticipos quedan como anticipo de impuestos y la declaración anual registra el gasto del año. Ej.: ICA a cargo $120.000 con $20.000 de ReteICA: pagas $100.000.',
    roles: {
      icaExpense: { label: 'Gasto de ICA', help: 'Impuesto de industria y comercio del periodo.', default: '51150501' },
      avisosExpense: { label: 'Gasto de avisos y tableros', help: '15 % del ICA si tienes avisos a la calle.', default: '51150502' },
      bomberilExpense: { label: 'Gasto de sobretasa bomberil', help: 'Sobretasa sobre el ICA (según la ciudad).', default: '51150503' },
      icaPayable: { label: 'ICA por pagar', help: 'Lo que quedó por pagar al municipio.', default: '24120501' },
      icaFavor: { label: 'Saldo a favor de ICA', help: 'Si las retenciones superan el impuesto.', default: '13552002' },
      reteIcaSuffered: { label: 'ReteICA que te hicieron', help: 'Se descuenta en la declaración de ICA.', default: '13551801' },
      incPayable: { label: 'Impuesto al consumo por pagar', help: 'INC que cobraste (restaurantes y bares).', default: '24950501' },
      bagsPayable: { label: 'Impuesto de bolsas por pagar', help: 'Bolsas plásticas entregadas.', default: '24950502' },
      simpleAdvance: { label: 'Anticipos del SIMPLE', help: 'Recibos bimestrales del SIMPLE (formulario 2593).', default: '13559501' },
      simpleExpense: { label: 'Gasto del impuesto SIMPLE', help: 'Impuesto SIMPLE del año (declaración anual).', default: '54050501' },
      simplePayable: { label: 'SIMPLE por pagar', help: 'Saldo de la declaración anual del SIMPLE.', default: '24040501' },
    },
  },
} as const satisfies Record<string, EventDef>;
export type AccountingEvent = keyof typeof ACCOUNTING_EVENTS;
export const ACCOUNTING_EVENT_KEYS = Object.keys(ACCOUNTING_EVENTS) as [AccountingEvent, ...AccountingEvent[]];

/** Cuenta por defecto de un papel de una regla (con el medio de pago si aplica). */
export function defaultRuleAccount(event: AccountingEvent, role: string, method?: AccountingMethod | null): string | null {
  if (event === 'RECEIPT' && role === 'payment' && method) return DEFAULT_PAYMENT_ACCOUNTS[method];
  const r = (ACCOUNTING_EVENTS[event].roles as Record<string, RoleDef>)[role];
  return r?.default ?? null;
}

// ───────────────────────── Comprobantes ─────────────────────────

export const VOUCHER_TYPES = {
  SALE: { label: 'Venta', friendly: 'Venta', prefix: 'V' },
  RECEIPT: { label: 'Recibo de caja (recaudo)', friendly: 'Te pagaron', prefix: 'RC' },
  DISBURSEMENT: { label: 'Comprobante de egreso', friendly: 'Pagaste', prefix: 'CE' },
  ADJUSTMENT: { label: 'Ajuste', friendly: 'Ajuste', prefix: 'AJ' },
  OPENING: { label: 'Apertura (saldos iniciales)', friendly: 'Saldos iniciales', prefix: 'AP' },
  NOTE: { label: 'Nota de contabilidad', friendly: 'Corrección o devolución', prefix: 'NC' },
} as const;
export type VoucherType = keyof typeof VOUCHER_TYPES;
export const VOUCHER_TYPE_KEYS = Object.keys(VOUCHER_TYPES) as [VoucherType, ...VoucherType[]];

export const VOUCHER_STATUSES = { DRAFT: 'Borrador', POSTED: 'Contabilizado' } as const;
export type VoucherStatus = keyof typeof VOUCHER_STATUSES;

/** Número visible del comprobante (p. ej. RC-000012). */
export function voucherDisplayNumber(type: VoucherType, number: number | null | undefined): string {
  return number ? `${VOUCHER_TYPES[type].prefix}-${String(number).padStart(6, '0')}` : 'Borrador';
}

/** Estado de la contabilización automática de un documento de origen. */
export const SOURCE_STATUSES = {
  POSTED: 'Contabilizado',
  PENDING: 'Pendiente por revisar',
  SKIPPED: 'No requiere asiento',
} as const;
export type SourceStatus = keyof typeof SOURCE_STATUSES;

/** Documentos de origen que se contabilizan solos. */
export const SOURCE_TYPES = {
  ORDER: 'Pedido o venta',
  PAYMENT: 'Pago recibido',
  EDOC: 'Documento electrónico',
  CASH_SESSION: 'Turno de caja',
  CASH_MOVEMENT: 'Movimiento de caja',
  STOCK_ENTRY: 'Entrada de mercancía',
  STOCK_ADJUSTMENT: 'Ajuste de inventario',
  PURCHASE_INVOICE: 'Factura de compra o gasto',
  PURCHASE_CREDIT_NOTE: 'Nota crédito de proveedor',
  SUPPLIER_PAYMENT: 'Pago a proveedor',
  PETTY_CASH: 'Caja menor',
  TAX_DECLARATION: 'Declaración de impuestos',
} as const;
export type SourceType = keyof typeof SOURCE_TYPES;

export const SOURCE_KINDS = {
  SALE: 'Venta',
  COST: 'Costo de la venta',
  REVERSAL: 'Reverso de la venta',
  COST_REVERSAL: 'Reverso del costo',
  RECEIPT: 'Recaudo',
  CREDIT_NOTE: 'Nota crédito',
  OPEN: 'Apertura de caja',
  CLOSE: 'Cierre de caja',
  MOVEMENT: 'Movimiento de caja',
  PURCHASE: 'Compra',
  ADJUSTMENT: 'Ajuste de inventario',
  RECEPTION: 'Recepción de mercancía',
  ENTRY_REVERSAL: 'Reverso del asiento provisional de la entrada',
  VOID: 'Anulación',
  RECEPTION_VOID: 'Anulación de la recepción',
  PAYMENT: 'Pago a proveedor',
  LEGALIZE: 'Legalización de caja menor',
  REPLENISH: 'Reembolso de caja menor',
  COUNT: 'Arqueo de caja menor',
  SETTLEMENT: 'Cierre del IVA del periodo (declaración presentada)',
  TAX_PAYMENT: 'Pago de la declaración',
} as const;
export type SourceKind = keyof typeof SOURCE_KINDS;

/** Qué pasa con el faltante de caja del POS al cerrar el turno. */
export const CASH_SHORTAGE_TREATMENTS = {
  EXPENSE: { label: 'Lo asume el negocio (gasto)', help: 'El faltante se registra como gasto del mes.' },
  EMPLOYEE: { label: 'Lo debe reponer el cajero', help: 'El faltante queda como dinero que te debe el cajero (cuenta por cobrar a trabajadores).' },
} as const;
export type CashShortageTreatment = keyof typeof CASH_SHORTAGE_TREATMENTS;

/** Versión de las cuentas y reglas por defecto (sube cuando cambian; los comercios existentes se actualizan una vez). */
export const ACCOUNTING_DEFAULTS_VERSION = 5;

/**
 * Cuentas por defecto que cambiaron en cada versión: si la regla base del comercio sigue en la cuenta
 * anterior, se mueve a la nueva (si el contador la cambió, se respeta).
 */
export const ACCOUNTING_DEFAULT_UPGRADES: Array<{ version: number; event: AccountingEvent; role: string; from: string; to: string }> = [
  { version: 2, event: 'INVENTORY_ADJUSTMENT', role: 'gain', from: '42505002', to: '61359501' },
  { version: 2, event: 'INVENTORY_ADJUSTMENT', role: 'loss', from: '53159502', to: '61359501' },
];

/** Cuentas de la semilla cuyo nombre cambió (solo se renombran si el comercio no las renombró). */
export const ACCOUNTING_ACCOUNT_RENAMES: Array<{ version: number; code: string; from: string; to: string }> = [
  { version: 3, code: '22050501', from: 'Proveedores nacionales (provisional)', to: 'Proveedores nacionales' },
];

export const PERIOD_STATUSES = { OPEN: 'Abierto', CLOSED: 'Cerrado' } as const;
export type PeriodStatus = keyof typeof PERIOD_STATUSES;

/** Mensajes humanos de error (el API responde `{ message, code }`). */
export const ACCOUNTING_MESSAGES = {
  PERIOD_CLOSED: 'Este mes ya está cerrado. Pídele a tu contador que lo reabra si necesitas corregir algo.',
  NOT_BALANCED: 'El movimiento no cuadra: lo que entra (débitos) debe ser igual a lo que sale (créditos).',
  NOT_CONFIGURED: 'Primero configura la contabilidad: son 3 pasos y tarda menos de un minuto.',
  POSTED_IMMUTABLE: 'Este movimiento ya está contabilizado y no se puede cambiar. Si hay un error, revérsalo.',
} as const;

// ───────────────────────── Partida doble ─────────────────────────

export type EntryLineInput = { accountId?: string; debit: number; credit: number };
export type DoubleEntryResult = { ok: boolean; totalDebit: number; totalCredit: number; difference: number; errors: string[] };

/**
 * Valida la partida doble: cada línea con un solo valor positivo (débito o crédito), enteros en
 * pesos, al menos dos líneas y Σdébitos = Σcréditos > 0.
 */
export function validateDoubleEntry(lines: EntryLineInput[]): DoubleEntryResult {
  const errors: string[] = [];
  let totalDebit = 0;
  let totalCredit = 0;
  if (!Array.isArray(lines) || lines.length < 2) errors.push('Un movimiento necesita al menos dos líneas (de dónde sale y a dónde va el dinero).');
  (lines ?? []).forEach((l, i) => {
    const d = l.debit ?? 0;
    const c = l.credit ?? 0;
    if (!Number.isSafeInteger(d) || !Number.isSafeInteger(c) || d < 0 || c < 0) {
      errors.push(`Línea ${i + 1}: los valores deben ser pesos enteros, sin decimales ni negativos.`);
      return;
    }
    if ((d > 0 && c > 0) || (d === 0 && c === 0)) errors.push(`Línea ${i + 1}: escribe el valor en débito o en crédito (solo uno).`);
    totalDebit += d;
    totalCredit += c;
  });
  if (!errors.length && totalDebit !== totalCredit) errors.push(`${ACCOUNTING_MESSAGES.NOT_BALANCED} Diferencia: $${Math.abs(totalDebit - totalCredit).toLocaleString('es-CO')}.`);
  if (!errors.length && totalDebit <= 0) errors.push('El movimiento no puede ser de $0.');
  return { ok: errors.length === 0, totalDebit, totalCredit, difference: totalDebit - totalCredit, errors };
}

/** Saldo con signo según la naturaleza de la cuenta (positivo = saldo "normal"). */
export function balanceByNature(nature: AccountNature, debit: number, credit: number): number {
  return nature === 'DEBIT' ? debit - credit : credit - debit;
}

/** Comisión de un medio de pago: porcentaje (hasta 2 decimales) + valor fijo, en pesos enteros. */
export function paymentFee(amount: number, fee: { pct?: number; fixed?: number } | null | undefined): number {
  if (!fee || amount <= 0) return 0;
  const bp = Math.round((fee.pct ?? 0) * 100); // 2,99 % → 299 pb
  const pctPart = Math.round((amount * bp) / 10_000);
  return Math.min(amount, Math.max(0, pctPart + Math.round(fee.fixed ?? 0)));
}

// ───────────────────────── Terceros ─────────────────────────

export const THIRD_PARTY_DOC_TYPES = {
  CC: 'Cédula de ciudadanía',
  NIT: 'NIT',
  CE: 'Cédula de extranjería',
  PP: 'Pasaporte',
  TI: 'Tarjeta de identidad',
  RC: 'Registro civil',
  NIT_EXT: 'NIT de otro país / documento extranjero',
  PEP: 'Permiso especial de permanencia (PEP)',
  PPT: 'Permiso por protección temporal (PPT)',
} as const;
export type ThirdPartyDocType = keyof typeof THIRD_PARTY_DOC_TYPES;
export const THIRD_PARTY_DOC_KEYS = Object.keys(THIRD_PARTY_DOC_TYPES) as [ThirdPartyDocType, ...ThirdPartyDocType[]];

/** Tipo de documento de facturación electrónica (ID_TYPES) → tipo de documento del tercero. */
export function thirdPartyDocFromIdType(idType: string): ThirdPartyDocType {
  const map: Record<string, ThirdPartyDocType> = { CC: 'CC', NIT: 'NIT', CE: 'CE', PASAPORTE: 'PP', DOC_EXTRANJERO: 'NIT_EXT', TI: 'TI', RC: 'RC', PEP: 'PEP', PPT: 'PPT' };
  return map[idType] ?? 'CC';
}

export const THIRD_PARTY_ROLES = { CUSTOMER: 'Cliente', SUPPLIER: 'Proveedor', EMPLOYEE: 'Empleado', OTHER: 'Otro' } as const;
export type ThirdPartyRole = keyof typeof THIRD_PARTY_ROLES;
export const THIRD_PARTY_ROLE_KEYS = Object.keys(THIRD_PARTY_ROLES) as [ThirdPartyRole, ...ThirdPartyRole[]];

/** Tercero genérico para ventas sin cliente identificado (identificación de la DIAN para consumidor final). */
export const GENERIC_THIRD_PARTY = { docType: 'CC' as ThirdPartyDocType, docNumber: '222222222222', name: 'Consumidor final / terceros varios' };

/** Dígito de verificación (módulo 11 DIAN). Solo aplica a NIT; para otros documentos devuelve null. */
export function thirdPartyDv(docType: string, docNumber: string): number | null {
  if (docType !== 'NIT') return null;
  const digits = docNumber.replace(/\D/g, '');
  if (!digits || digits.length > 15) return null;
  return nitCheckDigit(digits);
}

// ───────────────────────── Configuración ─────────────────────────

export const ACCOUNTING_FRAMEWORKS = {
  NIIF_PYMES: { label: 'NIIF para Pymes (Grupo 2)', help: 'Para empresas medianas o que deben reportar a la Superintendencia con estándares internacionales.' },
  MICRO: { label: 'Microempresas (Grupo 3)', help: 'Contabilidad simplificada para negocios pequeños: la opción más común para tiendas.' },
} as const;
export type AccountingFramework = keyof typeof ACCOUNTING_FRAMEWORKS;

export const ACCOUNTING_BUSINESS_TYPES = {
  RETAIL: 'Tienda o comercio al por menor',
  WHOLESALE: 'Distribuidor o mayorista',
  RESTAURANT: 'Restaurante, cafetería o bar',
  SERVICES: 'Servicios',
  OTHER: 'Otro',
} as const;
export type AccountingBusinessType = keyof typeof ACCOUNTING_BUSINESS_TYPES;

// ───────────────────────── Exportación CSV ─────────────────────────

/**
 * Columnas del CSV genérico importable (una fila por línea de comprobante contabilizado):
 * fecha (AAAA-MM-DD), comprobante (p. ej. V-000012), cuenta (código PUC), tercero (número de
 * documento), centro_costo (código), debito y credito (pesos enteros), detalle.
 */
export const ACCOUNTING_CSV_COLUMNS = ['fecha', 'comprobante', 'cuenta', 'tercero', 'centro_costo', 'debito', 'credito', 'detalle'] as const;
export const ACCOUNTING_CSV_COLUMN_HELP: Record<(typeof ACCOUNTING_CSV_COLUMNS)[number], string> = {
  fecha: 'Fecha del comprobante (AAAA-MM-DD)',
  comprobante: 'Tipo y número del comprobante (p. ej. V-000012)',
  cuenta: 'Código PUC de la cuenta auxiliar',
  tercero: 'Número de documento del tercero (sin DV)',
  centro_costo: 'Código del centro de costo',
  debito: 'Valor débito en pesos enteros',
  credito: 'Valor crédito en pesos enteros',
  detalle: 'Descripción de la línea',
};

// ───────────────────────── Esquemas (API y panel) ─────────────────────────

const text = (max: number) => z.string().trim().min(1).max(max).refine((v) => !/[<>]/.test(v), 'Texto inválido');
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida (AAAA-MM-DD)');
const money = z.number().int('Usa pesos enteros, sin decimales').min(0).max(2_000_000_000);
const feeSchema = z
  .object({
    method: z.enum(ACCOUNTING_METHOD_KEYS),
    pct: z.number().min(0).max(20).refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, 'Máximo dos decimales').default(0),
    fixed: z.number().int().min(0).max(1_000_000).default(0),
  })
  .strict();

export const accountingSetupSchema = z
  .object({
    businessType: z.enum(Object.keys(ACCOUNTING_BUSINESS_TYPES) as [AccountingBusinessType, ...AccountingBusinessType[]]),
    framework: z.enum(Object.keys(ACCOUNTING_FRAMEWORKS) as [AccountingFramework, ...AccountingFramework[]]),
    startDate: day,
    banks: z.array(z.object({ name: text(60), kind: z.enum(['BANK', 'WALLET']) }).strict()).max(10).default([]),
    /** Medios de pago y a qué banco/billetera (por nombre de la lista `banks`) llega cada uno. */
    methods: z.array(z.object({ method: z.enum(ACCOUNTING_METHOD_KEYS), bank: text(60).optional() }).strict()).max(20).optional(),
  })
  .strict();
export type AccountingSetupInput = z.infer<typeof accountingSetupSchema>;

export const accountingSettingsPatchSchema = z
  .object({
    framework: z.enum(Object.keys(ACCOUNTING_FRAMEWORKS) as [AccountingFramework, ...AccountingFramework[]]).optional(),
    businessType: z.enum(Object.keys(ACCOUNTING_BUSINESS_TYPES) as [AccountingBusinessType, ...AccountingBusinessType[]]).optional(),
    startDate: day.optional(),
    fees: z.array(feeSchema).max(20).optional(),
    paymentAccounts: z.array(z.object({ method: z.enum(ACCOUNTING_METHOD_KEYS), accountId: z.string().uuid() }).strict()).max(20).optional(),
    /** Preferencia del usuario actual: mostrar códigos PUC y nombres técnicos. */
    accountantMode: z.boolean().optional(),
    /** Faltantes de caja: gasto del negocio o cuenta por cobrar al cajero. */
    cashShortageTreatment: z.enum(['EXPENSE', 'EMPLOYEE']).optional(),
  })
  .strict();

export const accountCreateSchema = z
  .object({
    parentCode: z.string().regex(/^\d{6}$/, 'Elige una subcuenta (6 dígitos)'),
    /** Opcional: código completo de 8 dígitos; si no viene se asigna el siguiente. */
    code: z.string().regex(/^\d{8}$/, 'El código de la auxiliar debe tener 8 dígitos').optional(),
    name: text(120),
    requiresThirdParty: z.boolean().optional(),
    requiresCostCenter: z.boolean().optional(),
  })
  .strict();

export const accountUpdateSchema = z
  .object({ name: text(120).optional(), requiresThirdParty: z.boolean().optional(), requiresCostCenter: z.boolean().optional(), active: z.boolean().optional() })
  .strict();

export const thirdPartySchema = z
  .object({
    docType: z.enum(THIRD_PARTY_DOC_KEYS),
    docNumber: z.string().trim().regex(/^[0-9A-Za-z-]{3,20}$/, 'Número de documento inválido'),
    personType: z.enum(['NATURAL', 'JURIDICA']).default('NATURAL'),
    name: text(200),
    tradeName: text(200).optional(),
    roles: z.array(z.enum(THIRD_PARTY_ROLE_KEYS)).min(1).max(4).default(['OTHER']),
    regime: z.enum(['RESPONSABLE_IVA', 'NO_RESPONSABLE_IVA', 'SIMPLE']).optional(),
    responsibilities: z.array(z.string().regex(/^[A-Z0-9-]{2,10}$/)).max(6).default([]),
    cityCode: z.string().regex(/^\d{5}$/, 'Código DANE inválido (5 dígitos)').optional(),
    email: z.string().trim().email().max(200).optional(),
    phone: z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/, 'Teléfono inválido').optional(),
    address: text(200).optional(),
    /** Declara renta (retención de no declarantes: compras 3,5 %, servicios 6 %). null = no sabemos. */
    declarant: z.boolean().nullable().optional(),
  })
  .strict()
  .superRefine((p, ctx) => {
    if (p.docType === 'NIT' && !/^\d{5,15}$/.test(p.docNumber)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['docNumber'], message: 'El NIT debe tener solo dígitos, sin el dígito de verificación' });
  });
export const thirdPartyUpdateSchema = z
  .object({
    personType: z.enum(['NATURAL', 'JURIDICA']).optional(),
    name: text(200).optional(),
    tradeName: text(200).nullable().optional(),
    roles: z.array(z.enum(THIRD_PARTY_ROLE_KEYS)).min(1).max(4).optional(),
    regime: z.enum(['RESPONSABLE_IVA', 'NO_RESPONSABLE_IVA', 'SIMPLE']).nullable().optional(),
    responsibilities: z.array(z.string().regex(/^[A-Z0-9-]{2,10}$/)).max(6).optional(),
    cityCode: z.string().regex(/^\d{5}$/).nullable().optional(),
    email: z.string().trim().email().max(200).nullable().optional(),
    phone: z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/).nullable().optional(),
    address: text(200).nullable().optional(),
    declarant: z.boolean().nullable().optional(),
    active: z.boolean().optional(),
  })
  .strict();

export const costCenterSchema = z.object({ code: z.string().trim().regex(/^[A-Z0-9-]{1,12}$/i, 'Código inválido'), name: text(80), locationId: z.string().uuid().nullable().optional() }).strict();
export const costCenterUpdateSchema = z.object({ name: text(80).optional(), active: z.boolean().optional() }).strict();

export const voucherLineSchema = z
  .object({
    accountId: z.string().uuid(),
    thirdPartyId: z.string().uuid().nullable().optional(),
    costCenterId: z.string().uuid().nullable().optional(),
    debit: money.default(0),
    credit: money.default(0),
    description: text(200).optional(),
  })
  .strict();
export const voucherSchema = z
  .object({
    type: z.enum(VOUCHER_TYPE_KEYS),
    date: day,
    description: text(300),
    lines: z.array(voucherLineSchema).min(2, 'Un movimiento necesita al menos dos líneas').max(200),
  })
  .strict();
export type VoucherInput = z.infer<typeof voucherSchema>;
export const voucherUpdateSchema = z
  .object({ type: z.enum(VOUCHER_TYPE_KEYS).optional(), date: day.optional(), description: text(300).optional(), lines: z.array(voucherLineSchema).min(2).max(200).optional() })
  .strict();

export const reasonSchema = z.object({ reason: text(300).refine((v) => v.length >= 5, 'Escribe el motivo (mínimo 5 caracteres)') }).strict();

export const rulesPutSchema = z
  .object({
    rules: z
      .array(
        z
          .object({
            event: z.enum(ACCOUNTING_EVENT_KEYS),
            role: z.string().regex(/^[a-zA-Z]{2,20}$/),
            categoryId: z.string().uuid().nullable().optional(),
            method: z.enum(ACCOUNTING_METHOD_KEYS).nullable().optional(),
            /** null elimina la excepción (por categoría o medio). La regla base no se puede eliminar. */
            accountId: z.string().uuid().nullable(),
          })
          .strict(),
      )
      .min(1)
      .max(200),
  })
  .strict();

export const backfillSchema = z.object({ from: day }).strict();

/** Reclasificar los ajustes de inventario de un mes abierto con las reglas actuales. */
export const reclassifySchema = z.object({ period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Mes inválido (AAAA-MM)') }).strict();
