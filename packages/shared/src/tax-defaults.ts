import type { CalendarObligation, FormCasilla, TaxCalendarEntry, TaxFormDefinition, TaxYearConfig } from './taxes';

/**
 * Semillas de Impuestos (fase 3). Son DATOS: la API los copia a la base (TaxYearParams, TaxFormDefinition) la
 * primera vez y la plataforma los edita con auditoría (`/api/platform/tax-params/...`). Cada valor lleva
 * `verified` y `source`; lo marcado [INCIERTO] en la investigación queda con verified=false.
 * Investigación: impuestos-fuentes-A.md (2026-12-02).
 */

const DIGIT_ORDER = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];

type Row = [obligation: CalendarObligation, period: string, dueMonth: string, days: number[]];

function entries(rows: Row[], source: string, verified: boolean): TaxCalendarEntry[] {
  return rows.map(([obligation, period, dueMonth, days]) => ({
    obligation,
    period,
    taxpayerClass: 'ANY',
    digits: 1,
    dueDates: Object.fromEntries(DIGIT_ORDER.map((d, i) => [d, `${dueMonth}-${String(days[i]).padStart(2, '0')}`])),
    verified,
    source,
  }));
}

const CAL26 = 'Calendario tributario 2026, PDF oficial DIAN (modificado 2026-07-01, incluye el festivo de la Ley 2578 de 2026 — Comunicado DIAN 092 de 2026); regla del Decreto 2229 de 2023 (7.º a 16.º día hábil por último dígito del NIT)';
const CAL25 = 'Calendario tributario 2025, PDF oficial DIAN (versión de enero de 2025); regla del Decreto 2229 de 2023';

const ROWS_2026: Row[] = [
  ['IVA_BIMESTRAL', 'B1', '2026-03', [10, 11, 12, 13, 16, 17, 18, 19, 20, 24]],
  ['IVA_BIMESTRAL', 'B2', '2026-05', [12, 13, 14, 15, 19, 20, 21, 22, 25, 26]],
  ['IVA_BIMESTRAL', 'B3', '2026-07', [9, 10, 14, 15, 16, 17, 21, 22, 23, 24]],
  ['IVA_BIMESTRAL', 'B4', '2026-09', [9, 10, 11, 14, 15, 16, 17, 18, 21, 22]],
  ['IVA_BIMESTRAL', 'B5', '2026-11', [11, 12, 13, 17, 18, 19, 20, 23, 24, 25]],
  ['IVA_BIMESTRAL', 'B6', '2027-01', [13, 14, 15, 18, 19, 20, 21, 22, 25, 26]],
  ['IVA_CUATRIMESTRAL', 'C1', '2026-05', [12, 13, 14, 15, 19, 20, 21, 22, 25, 26]],
  ['IVA_CUATRIMESTRAL', 'C2', '2026-09', [9, 10, 11, 14, 15, 16, 17, 18, 21, 22]],
  ['IVA_CUATRIMESTRAL', 'C3', '2027-01', [13, 14, 15, 18, 19, 20, 21, 22, 25, 26]],
  ['RETENCION', '01', '2026-02', [10, 11, 12, 13, 16, 17, 18, 19, 20, 23]],
  ['RETENCION', '02', '2026-03', [10, 11, 12, 13, 16, 17, 18, 19, 20, 24]],
  ['RETENCION', '03', '2026-04', [13, 14, 15, 16, 20, 21, 22, 23, 24, 27]],
  ['RETENCION', '04', '2026-05', [12, 13, 14, 15, 19, 20, 21, 22, 25, 26]],
  ['RETENCION', '05', '2026-06', [10, 11, 12, 16, 17, 18, 19, 22, 23, 24]],
  ['RETENCION', '06', '2026-07', [9, 10, 14, 15, 16, 17, 21, 22, 23, 24]],
  ['RETENCION', '07', '2026-08', [12, 13, 14, 18, 19, 20, 21, 24, 25, 26]],
  ['RETENCION', '08', '2026-09', [9, 10, 11, 14, 15, 16, 17, 18, 21, 22]],
  ['RETENCION', '09', '2026-10', [9, 13, 14, 15, 16, 19, 20, 21, 22, 23]],
  ['RETENCION', '10', '2026-11', [11, 12, 13, 17, 18, 19, 20, 23, 24, 25]],
  ['RETENCION', '11', '2026-12', [10, 11, 14, 15, 16, 17, 18, 21, 22, 23]],
  ['RETENCION', '12', '2027-01', [13, 14, 15, 18, 19, 20, 21, 22, 25, 26]],
];

const ROWS_2025: Row[] = [
  ['IVA_BIMESTRAL', 'B1', '2025-03', [11, 12, 13, 14, 17, 18, 19, 20, 21, 25]],
  ['IVA_BIMESTRAL', 'B2', '2025-05', [12, 13, 14, 15, 16, 19, 20, 21, 22, 23]],
  ['IVA_BIMESTRAL', 'B3', '2025-07', [9, 10, 11, 14, 15, 16, 17, 18, 21, 22]],
  ['IVA_BIMESTRAL', 'B4', '2025-09', [9, 10, 11, 12, 15, 16, 17, 18, 19, 22]],
  ['IVA_BIMESTRAL', 'B5', '2025-11', [12, 13, 14, 18, 19, 20, 21, 24, 25, 26]],
  ['IVA_BIMESTRAL', 'B6', '2026-01', [13, 14, 15, 16, 19, 20, 21, 22, 23, 26]],
  ['IVA_CUATRIMESTRAL', 'C1', '2025-05', [12, 13, 14, 15, 16, 19, 20, 21, 22, 23]],
  ['IVA_CUATRIMESTRAL', 'C2', '2025-09', [9, 10, 11, 12, 15, 16, 17, 18, 19, 22]],
  ['IVA_CUATRIMESTRAL', 'C3', '2026-01', [13, 14, 15, 16, 19, 20, 21, 22, 23, 26]],
  ['RETENCION', '01', '2025-02', [11, 12, 13, 14, 17, 18, 19, 20, 21, 24]],
  ['RETENCION', '02', '2025-03', [11, 12, 13, 14, 17, 18, 19, 20, 21, 25]],
  ['RETENCION', '03', '2025-04', [9, 10, 11, 14, 15, 16, 21, 22, 23, 24]],
  ['RETENCION', '04', '2025-05', [12, 13, 14, 15, 16, 19, 20, 21, 22, 23]],
  ['RETENCION', '05', '2025-06', [11, 12, 13, 16, 17, 18, 19, 20, 24, 25]],
  ['RETENCION', '06', '2025-07', [9, 10, 11, 14, 15, 16, 17, 18, 21, 22]],
  ['RETENCION', '07', '2025-08', [12, 13, 14, 15, 19, 20, 21, 22, 25, 26]],
  ['RETENCION', '08', '2025-09', [9, 10, 11, 12, 15, 16, 17, 18, 19, 22]],
  ['RETENCION', '09', '2025-10', [9, 10, 14, 15, 16, 17, 20, 21, 22, 23]],
  ['RETENCION', '10', '2025-11', [12, 13, 14, 18, 19, 20, 21, 24, 25, 26]],
  ['RETENCION', '11', '2025-12', [10, 11, 12, 15, 16, 17, 18, 19, 22, 23]],
  ['RETENCION', '12', '2026-01', [13, 14, 15, 16, 19, 20, 21, 22, 23, 26]],
];

/**
 * Parámetros por año. `ivaBimonthlyThresholdUvt`: art. 600 E.T. (92.000 UVT; la conversión a pesos usa la UVT
 * del año anterior por convención — [INCIERTO], por eso verified=false en el año). Los grandes contribuyentes
 * tienen las mismas fechas (una sola tabla en el calendario oficial).
 */
export const TAX_YEAR_DEFAULTS: TaxYearConfig[] = [
  {
    year: 2025,
    ivaBimonthlyThresholdUvt: 92_000,
    alertDays: [10, 5, 1],
    calendar: entries(ROWS_2025, CAL25, true),
    source: `Umbral: art. 600 E.T. (mod. art. 196 Ley 1819 de 2016). Fechas: ${CAL25}.`,
    verified: false,
    notes: '[INCIERTO] Umbral en pesos = 92.000 × UVT del año anterior (convención doctrinal, no texto expreso). Calendario 2025: no se buscaron ajustes posteriores a enero de 2025.',
  },
  {
    year: 2026,
    ivaBimonthlyThresholdUvt: 92_000,
    alertDays: [10, 5, 1],
    calendar: entries(ROWS_2026, CAL26, true),
    source: `Umbral: art. 600 E.T. (mod. art. 196 Ley 1819 de 2016). Fechas: ${CAL26}.`,
    verified: false,
    notes: '[INCIERTO] Umbral en pesos = 92.000 × UVT del año anterior (convención doctrinal, no texto expreso). Fechas del calendario 2026 confirmadas con el PDF oficial.',
  },
];

// ───────────── Formulario 300 (Res. DIAN 000019 de 2020; art. 1.2.2.18 Res. 227 de 2025) ─────────────

const k = (key: string) => ({ key });
const zero = { const: 0 };
const F300_SOURCE = 'Formulario 300 e instructivo, versión 2020 (Res. DIAN 000019 de 2020, art. 3; compilada en el art. 1.2.2.18 de la Res. DIAN 000227 de 2025)';
const notCalculated = 'VendeYa no registra estas operaciones: complétala con tu contador si aplica.';

const F300: FormCasilla[] = [
  { number: 27, section: 'Ingresos brutos', label: 'Por operaciones gravadas al 5%', value: k('ingresos.gravados.5') },
  { number: 28, section: 'Ingresos brutos', label: 'Por operaciones gravadas a la tarifa general', value: { keys: ['ingresos.gravados.19', 'ingresos.gravados.otras'] }, note: 'Incluye otras tarifas que no son 5 % (revisar).' },
  { number: 29, section: 'Ingresos brutos', label: 'A.I.U. por operaciones gravadas (base gravable especial)', value: zero, note: notCalculated },
  { number: 30, section: 'Ingresos brutos', label: 'Por exportación de bienes', value: zero, note: notCalculated },
  { number: 31, section: 'Ingresos brutos', label: 'Por exportación de servicios', value: zero, note: notCalculated },
  { number: 32, section: 'Ingresos brutos', label: 'Por ventas a sociedades de comercialización internacional', value: zero, note: notCalculated },
  { number: 33, section: 'Ingresos brutos', label: 'Por ventas a Zonas Francas', value: zero, note: notCalculated },
  { number: 34, section: 'Ingresos brutos', label: 'Por juegos de suerte y azar', value: zero, note: notCalculated },
  { number: 35, section: 'Ingresos brutos', label: 'Por operaciones exentas', value: k('ingresos.exentos') },
  { number: 36, section: 'Ingresos brutos', label: 'Por venta de cerveza de producción nacional o importada', value: zero, note: notCalculated },
  { number: 37, section: 'Ingresos brutos', label: 'Por venta de gaseosas y similares', value: zero, note: notCalculated },
  { number: 38, section: 'Ingresos brutos', label: 'Por venta de licores, aperitivos, vinos y similares', value: zero, note: notCalculated },
  { number: 39, section: 'Ingresos brutos', label: 'Por operaciones excluidas', value: k('ingresos.excluidos') },
  { number: 40, section: 'Ingresos brutos', label: 'Por operaciones no gravadas', value: k('ingresos.noGravados'), note: 'Incluye domicilios y otros ingresos registrados sin IVA: tu contador debe revisar si están gravados.' },
  { number: 41, section: 'Ingresos brutos', label: 'Total ingresos brutos', value: { sum: [27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40] } },
  { number: 42, section: 'Ingresos brutos', label: 'Devoluciones en ventas anuladas, rescindidas o resueltas', value: k('ingresos.devoluciones') },
  { number: 43, section: 'Ingresos brutos', label: 'Total ingresos netos recibidos durante el período', value: { sum: [41], minus: [42] } },
  { number: 44, section: 'Compras', label: 'Importaciones de bienes gravados a la tarifa del 5%', value: zero, note: notCalculated },
  { number: 45, section: 'Compras', label: 'Importaciones de bienes gravados a la tarifa general', value: zero, note: notCalculated },
  { number: 46, section: 'Compras', label: 'De bienes y servicios gravados provenientes de zonas francas', value: zero, note: notCalculated },
  { number: 47, section: 'Compras', label: 'Importaciones de bienes no gravados', value: zero, note: notCalculated },
  { number: 48, section: 'Compras', label: 'De bienes excluidos, exentos y no gravados provenientes de zonas francas', value: zero, note: notCalculated },
  { number: 49, section: 'Compras', label: 'Importaciones de servicios', value: zero, note: notCalculated },
  { number: 50, section: 'Compras', label: 'Nacionales de bienes gravados a la tarifa del 5%', value: k('compras.bienes.5') },
  { number: 51, section: 'Compras', label: 'Nacionales de bienes gravados a la tarifa general', value: k('compras.bienes.19') },
  { number: 52, section: 'Compras', label: 'Nacionales de servicios gravados a la tarifa del 5%', value: k('compras.servicios.5') },
  { number: 53, section: 'Compras', label: 'Nacionales de servicios gravados a la tarifa general', value: k('compras.servicios.19') },
  { number: 54, section: 'Compras', label: 'Nacionales de bienes y servicios excluidos, exentos y no gravados', value: { keys: ['compras.exentas', 'compras.excluidas'] } },
  { number: 55, section: 'Compras', label: 'Total compras e importaciones brutas', value: { sum: [44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54] } },
  { number: 56, section: 'Compras', label: 'Devoluciones en compras anuladas, rescindidas o resueltas en este período', value: k('compras.devoluciones') },
  { number: 57, section: 'Compras', label: 'Total compras netas realizadas durante el período', value: { sum: [55], minus: [56] } },
  { number: 58, section: 'Impuesto generado', label: 'A la tarifa del 5%', value: k('iva.generado.5') },
  { number: 59, section: 'Impuesto generado', label: 'A la tarifa general', value: { keys: ['iva.generado.19', 'iva.generado.otras'] } },
  { number: 60, section: 'Impuesto generado', label: 'Sobre A.I.U. en operaciones gravadas (base gravable especial)', value: zero, note: notCalculated },
  { number: 61, section: 'Impuesto generado', label: 'En juegos de suerte y azar', value: zero, note: notCalculated },
  { number: 62, section: 'Impuesto generado', label: 'En venta cerveza de producción nacional o importada', value: zero, note: notCalculated },
  { number: 63, section: 'Impuesto generado', label: 'En venta de gaseosas y similares', value: zero, note: notCalculated },
  { number: 64, section: 'Impuesto generado', label: 'En venta de licores, aperitivos, vinos y similares 5%', value: zero, note: notCalculated },
  { number: 65, section: 'Impuesto generado', label: 'En retiro de inventario para activos fijos, consumo, muestras gratis o donaciones', value: zero, note: notCalculated },
  { number: 66, section: 'Impuesto generado', label: 'IVA recuperado en devoluciones en compras anuladas, rescindidas o resueltas', value: k('iva.recuperadoDevolucionesCompras') },
  { number: 67, section: 'Impuesto generado', label: 'Total impuesto generado por operaciones gravadas', value: { sum: [58, 59, 60, 61, 62, 63, 64, 65, 66] } },
  { number: 68, section: 'Impuesto descontable', label: 'Por importaciones gravadas a la tarifa del 5%', value: zero, note: notCalculated },
  { number: 69, section: 'Impuesto descontable', label: 'Por importaciones gravadas a la tarifa general', value: zero, note: notCalculated },
  { number: 70, section: 'Impuesto descontable', label: 'De bienes y servicios gravados provenientes de zonas francas', value: zero, note: notCalculated },
  { number: 71, section: 'Impuesto descontable', label: 'Por compras de bienes gravados a la tarifa del 5%', value: k('iva.descontable.bienes.5') },
  { number: 72, section: 'Impuesto descontable', label: 'Por compras de bienes gravados a la tarifa general', value: { keys: ['iva.descontable.bienes.19', 'iva.descontable.otras'] } },
  { number: 73, section: 'Impuesto descontable', label: 'Por licores, aperitivos, vinos y similares', value: zero, note: notCalculated },
  { number: 74, section: 'Impuesto descontable', label: 'Por servicios gravados a la tarifa del 5%', value: k('iva.descontable.servicios.5') },
  { number: 75, section: 'Impuesto descontable', label: 'Por servicios gravados a la tarifa general', value: k('iva.descontable.servicios.19') },
  { number: 76, section: 'Impuesto descontable', label: 'Descuento IVA exploración hidrocarburos Art. 485-2 E.T.', value: zero, note: notCalculated },
  { number: 77, section: 'Impuesto descontable', label: 'Total impuesto pagado o facturado', value: { sum: [68, 69, 70, 71, 72, 73, 74, 75, 76] } },
  { number: 78, section: 'Impuesto descontable', label: 'IVA retenido por servicios prestados en Colombia por no domiciliados o no residentes', value: zero, note: notCalculated },
  { number: 79, section: 'Impuesto descontable', label: 'IVA resultante por devoluciones en ventas anuladas, rescindidas o resueltas', value: k('iva.devolucionesVentas') },
  { number: 80, section: 'Impuesto descontable', label: 'Ajuste impuestos descontables (pérdidas, hurto o castigo de inventarios)', value: zero, note: notCalculated },
  { number: 81, section: 'Impuesto descontable', label: 'Total impuestos descontables', value: { sum: [77, 78, 79], minus: [80] } },
  { number: 82, section: 'Liquidación privada', label: 'Saldo a pagar por el período fiscal', value: { sum: [67], minus: [81], floor0: true } },
  { number: 83, section: 'Liquidación privada', label: 'Saldo a favor del período fiscal', value: { sum: [81], minus: [67], floor0: true } },
  { number: 84, section: 'Liquidación privada', label: 'Saldo a favor del período fiscal anterior', value: k('iva.saldoFavorAnterior') },
  { number: 85, section: 'Liquidación privada', label: 'Retenciones por IVA que le practicaron', value: k('iva.retencionesSufridas') },
  { number: 86, section: 'Liquidación privada', label: 'Saldo a pagar por impuesto', value: { sum: [82], minus: [84, 85], floor0: true } },
  { number: 87, section: 'Liquidación privada', label: 'Sanciones', value: zero, note: 'Solo si hay sanción (mínimo 10 UVT): la calcula tu contador.' },
  { number: 88, section: 'Liquidación privada', label: 'Total saldo a pagar', value: { sum: [82, 87], minus: [84, 85], floor0: true } },
  { number: 89, section: 'Liquidación privada', label: 'Total saldo a favor', value: { sum: [83, 84, 85], minus: [82, 87], floor0: true }, verified: false, note: '[INCIERTO] La transcripción de la fuente dice 83 + 84 + 85 − 87; por coherencia con la casilla 88 también se resta la 82. Validar con el instructivo.' },
  { number: 90, section: 'Control de saldos a favor', label: 'Saldo a favor susceptible de devolución y/o compensación por el presente período', value: zero, note: 'La decide tu contador si vas a pedir devolución.' },
  { number: 93, section: 'Control de saldos a favor', label: 'Total saldo a favor a imputar al periodo siguiente', value: { sum: [89], minus: [90], floor0: true } },
];

// ───────────── Formulario 350 (Res. DIAN 000031 de 2024, desde el 1 ago 2024; art. 1.2.2.26 Res. 227 de 2025) ─────────────

const F350_SOURCE = 'Formulario 350 e instructivo, versión 2024 (Res. DIAN 000031 de 2024, art. 1; compilada en el art. 1.2.2.26 de la Res. DIAN 000227 de 2025)';
const SERVICE_CONCEPTS = ['SERVICIOS', 'RESTAURANTES', 'VIGILANCIA_ASEO', 'TEMPORALES', 'TRANSPORTE', 'TRANSPORTE_AEREO_MARITIMO', 'TRANSPORTE_PASAJEROS'];
const rf = (concepts: string[], f: 'base' | 'valor') => ({ keys: concepts.map((c) => `rf.${c}.${f}`) });

const F350: FormCasilla[] = [
  { number: 27, section: 'Retenciones a título de renta — base', label: 'Rentas de trabajo', value: zero, note: notCalculated },
  { number: 28, section: 'Retenciones a título de renta — base', label: 'Rentas de pensiones', value: zero, note: notCalculated },
  { number: 29, section: 'Retenciones a título de renta — base', label: 'Honorarios', value: rf(['HONORARIOS'], 'base'), note: 'VendeYa agrupa honorarios y comisiones en un solo concepto: si son comisiones, pásalas a la casilla 30.' },
  { number: 30, section: 'Retenciones a título de renta — base', label: 'Comisiones', value: zero },
  { number: 31, section: 'Retenciones a título de renta — base', label: 'Servicios', value: rf(SERVICE_CONCEPTS, 'base'), note: 'Incluye servicios en general, transporte, hoteles y restaurantes, vigilancia, aseo y temporales.' },
  { number: 32, section: 'Retenciones a título de renta — base', label: 'Rendimientos financieros e intereses', value: zero, note: notCalculated },
  { number: 33, section: 'Retenciones a título de renta — base', label: 'Arrendamientos (muebles e inmuebles)', value: rf(['ARRENDAMIENTOS', 'ARRENDAMIENTO_MUEBLES'], 'base') },
  { number: 34, section: 'Retenciones a título de renta — base', label: 'Regalías y explotación de la propiedad intelectual', value: zero, note: notCalculated },
  { number: 35, section: 'Retenciones a título de renta — base', label: 'Dividendos y participaciones', value: zero, note: notCalculated },
  { number: 36, section: 'Retenciones a título de renta — base', label: 'Compras', value: rf(['COMPRAS', 'AGRICOLAS'], 'base') },
  { number: 37, section: 'Retenciones a título de renta — base', label: 'Transacciones con tarjetas débito y crédito', value: zero, note: notCalculated },
  { number: 38, section: 'Retenciones a título de renta — base', label: 'Contratos de construcción', value: zero, note: notCalculated },
  { number: 39, section: 'Retenciones a título de renta — base', label: 'Enajenación de activos fijos de personas naturales ante notarios y autoridades de tránsito', value: zero, note: notCalculated },
  { number: 40, section: 'Retenciones a título de renta — base', label: 'Loterías, rifas, apuestas y similares', value: zero, note: notCalculated },
  { number: 41, section: 'Retenciones a título de renta — base', label: 'Otros pagos sujetos a retención', value: rf(['OTROS'], 'base') },
  { number: 52, section: 'Retenciones a título de renta — retención', label: 'Rentas de trabajo', value: zero, note: notCalculated },
  { number: 53, section: 'Retenciones a título de renta — retención', label: 'Rentas de pensiones', value: zero, note: notCalculated },
  { number: 54, section: 'Retenciones a título de renta — retención', label: 'Honorarios', value: rf(['HONORARIOS'], 'valor') },
  { number: 55, section: 'Retenciones a título de renta — retención', label: 'Comisiones', value: zero },
  { number: 56, section: 'Retenciones a título de renta — retención', label: 'Servicios', value: rf(SERVICE_CONCEPTS, 'valor') },
  { number: 57, section: 'Retenciones a título de renta — retención', label: 'Rendimientos financieros e intereses', value: zero, note: notCalculated },
  { number: 58, section: 'Retenciones a título de renta — retención', label: 'Arrendamientos (muebles e inmuebles)', value: rf(['ARRENDAMIENTOS', 'ARRENDAMIENTO_MUEBLES'], 'valor') },
  { number: 59, section: 'Retenciones a título de renta — retención', label: 'Regalías y explotación de la propiedad intelectual', value: zero, note: notCalculated },
  { number: 60, section: 'Retenciones a título de renta — retención', label: 'Dividendos y participaciones', value: zero, note: notCalculated },
  { number: 61, section: 'Retenciones a título de renta — retención', label: 'Compras', value: rf(['COMPRAS', 'AGRICOLAS'], 'valor') },
  { number: 62, section: 'Retenciones a título de renta — retención', label: 'Transacciones con tarjetas débito y crédito', value: zero, note: notCalculated },
  { number: 63, section: 'Retenciones a título de renta — retención', label: 'Contratos de construcción', value: zero, note: notCalculated },
  { number: 64, section: 'Retenciones a título de renta — retención', label: 'Enajenación de activos fijos de personas naturales ante notarios y autoridades de tránsito', value: zero, note: notCalculated },
  { number: 65, section: 'Retenciones a título de renta — retención', label: 'Loterías, rifas, apuestas y similares', value: zero, note: notCalculated },
  { number: 66, section: 'Retenciones a título de renta — retención', label: 'Otros pagos sujetos a retención', value: rf(['OTROS'], 'valor') },
  { number: 77, section: 'Totales renta', label: 'Menos retenciones practicadas en exceso o indebidas o por operaciones anuladas, rescindidas o resueltas', value: k('rf.anuladas') },
  { number: 78, section: 'Totales renta', label: 'Total retenciones renta y complementario', value: { sum: [52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66], minus: [77] }, note: 'La fórmula oficial suma de la 52 a la 76; VendeYa no calcula autorretenciones (67–74) ni pagos al exterior (75–76).' },
  { number: 79, section: 'Retenciones por otros impuestos', label: 'A responsables del impuesto sobre las ventas', value: k('reteiva.responsables.valor') },
  { number: 80, section: 'Retenciones por otros impuestos', label: 'Practicadas por servicios a no residentes o no domiciliados', value: zero, note: notCalculated },
  { number: 81, section: 'Retenciones por otros impuestos', label: 'Menos retenciones practicadas en exceso o indebidas o por operaciones anuladas, rescindidas o resueltas', value: k('reteiva.anuladas') },
  { number: 82, section: 'Retenciones por otros impuestos', label: 'Total retenciones IVA', value: { sum: [79, 80], minus: [81] } },
  { number: 83, section: 'Retenciones por otros impuestos', label: 'Retenciones impuesto de timbre nacional', value: zero, note: notCalculated },
  { number: 84, section: 'Retenciones por otros impuestos', label: 'Retenciones contribución de laudos arbitrales', value: zero, note: notCalculated },
  { number: 85, section: 'Totales', label: 'Total retenciones', value: { sum: [78, 82, 83, 84] } },
  { number: 86, section: 'Totales', label: 'Sanciones', value: zero, note: 'Solo si hay sanción (mínimo 10 UVT): la calcula tu contador.' },
  { number: 87, section: 'Totales', label: 'Total retenciones más sanciones', value: { sum: [85, 86] } },
];

export const TAX_FORM_DEFAULTS: TaxFormDefinition[] = [
  {
    form: '300',
    version: '2020',
    validFrom: '2020-01',
    name: 'Declaración del Impuesto sobre las Ventas — IVA (formulario 300)',
    source: F300_SOURCE,
    verified: true,
    rounding: 1000,
    notes: '[INCIERTO] Casillas temporales 104–107 (juegos de suerte y azar, D. Legislativo 175 de 2025) no incluidas: solo existen en el servicio de diligenciamiento. Casilla 89 por validar.',
    casillas: F300,
  },
  {
    form: '350',
    version: '2024',
    validFrom: '2024-08',
    name: 'Declaración mensual de retenciones en la fuente (formulario 350)',
    source: F350_SOURCE,
    verified: true,
    rounding: 1000,
    notes: '[INCIERTO] Casillas temporales 211/212 (D. Legislativo 175 de 2025) no incluidas. Autorretenciones (42–49 / 67–74) y pagos al exterior (50–51 / 75–76) no se calculan.',
    casillas: F350,
  },
];

/** Cuentas que usa Impuestos (también en la semilla del PUC; documentadas en docs/impuestos.md). */
export const TAX_ACCOUNTS = {
  ivaGenerated: '24080101',
  ivaDeductible: '24080201',
  ivaPayable: '24080501',
  ivaFavor: '13552001',
  reteIvaSuffered: '13551701',
  interest: '53052002',
  roundingIncome: '42958101',
  roundingExpense: '53958101',
} as const;
