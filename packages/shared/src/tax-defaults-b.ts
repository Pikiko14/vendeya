import type { FormCasilla, TaxCalendarEntry, TaxFormDefinition } from './taxes';
import type { IcaActivityRate, MunicipalCalendarEntry, MunicipalFormLayout, MunicipalTaxConfig, SimpleRange, TaxNationalConfig } from './taxes-local';

/**
 * Semillas de Impuestos parte B (ICA/ReteICA por ciudad, INC, bolsas plásticas y SIMPLE). Son DATOS: la API los
 * copia a la base (MunicipalTaxParams, TaxNationalParams, TaxFormDefinition) la primera vez y la plataforma los edita
 * con auditoría. Cada valor lleva `verified` y `source`: lo marcado [INCIERTO] en la investigación queda con
 * verified=false. Investigación: impuestos-fuentes-B.md (2026-12-02).
 *
 * Barranquilla NO se investigó (el sitio oficial no respondió): se siembra la estructura vacía, sin verificar.
 */

// ───────────────────────── Formularios municipales genéricos ─────────────────────────

const GENERIC_NOTE = 'Diseño GENÉRICO de VendeYa (no es el formulario oficial del municipio): pasa estos valores al formulario de la Secretaría de Hacienda con tu contador.';

const ICA_CASILLAS: FormCasilla[] = [
  { number: 10, section: 'Base gravable', label: 'Ingresos brutos ordinarios y extraordinarios del periodo en el municipio', value: { key: 'ica.ingresosBrutos' } },
  { number: 11, section: 'Base gravable', label: 'Menos devoluciones, rebajas y descuentos', value: { key: 'ica.devoluciones' } },
  { number: 12, section: 'Base gravable', label: 'Menos ingresos por actividades excluidas, exentas o fuera del municipio', value: { const: 0 }, note: 'VendeYa no los calcula: complétalos con tu contador si aplica.' },
  { number: 13, section: 'Base gravable', label: 'Total ingresos gravables', value: { sum: [10], minus: [11, 12] } },
  { number: 20, section: 'Liquidación privada', label: 'Impuesto de industria y comercio', value: { key: 'ica.impuesto' } },
  { number: 21, section: 'Liquidación privada', label: 'Impuesto de avisos y tableros', value: { key: 'ica.avisos' } },
  { number: 22, section: 'Liquidación privada', label: 'Sobretasa bomberil', value: { key: 'ica.bomberil' } },
  { number: 23, section: 'Liquidación privada', label: 'Total impuesto a cargo', value: { sum: [20, 21, 22] } },
  { number: 30, section: 'Liquidación privada', label: 'Menos retenciones de ICA que te practicaron', value: { key: 'ica.retenciones' } },
  { number: 31, section: 'Liquidación privada', label: 'Menos saldo a favor del periodo anterior', value: { key: 'ica.saldoFavorAnterior' } },
  { number: 40, section: 'Liquidación privada', label: 'Saldo a pagar', value: { sum: [23], minus: [30, 31], floor0: true } },
  { number: 41, section: 'Liquidación privada', label: 'Saldo a favor', value: { sum: [30, 31], minus: [23], floor0: true } },
  { number: 50, section: 'Pago', label: 'Sanciones', value: { const: 0 }, note: 'Solo si hay sanción: la calcula tu contador.' },
  { number: 60, section: 'Pago', label: 'Total a pagar', value: { sum: [40, 50] } },
];

const RETEICA_CASILLAS: FormCasilla[] = [
  { number: 10, section: 'Retenciones', label: 'Base de los pagos sujetos a retención de ICA', value: { key: 'reteica.base' } },
  { number: 11, section: 'Retenciones', label: 'Retenciones de ICA practicadas', value: { key: 'reteica.practicadas' } },
  { number: 12, section: 'Retenciones', label: 'Menos retenciones anuladas, rescindidas o devueltas', value: { key: 'reteica.anuladas' } },
  { number: 13, section: 'Retenciones', label: 'Total retenciones a declarar', value: { sum: [11], minus: [12], floor0: true } },
  { number: 20, section: 'Pago', label: 'Sanciones', value: { const: 0 }, note: 'Solo si hay sanción: la calcula tu contador.' },
  { number: 21, section: 'Pago', label: 'Total a pagar', value: { sum: [13, 20] } },
];

const forms = (name: string, rounding = 1000): MunicipalTaxConfig['forms'] => ({
  ica: { name: `Declaración de industria y comercio — ${name} (borrador genérico)`, note: GENERIC_NOTE, rounding, verified: false, casillas: ICA_CASILLAS } satisfies MunicipalFormLayout,
  reteIca: { name: `Declaración de retenciones de ICA — ${name} (borrador genérico)`, note: GENERIC_NOTE, rounding, verified: false, casillas: RETEICA_CASILLAS } satisfies MunicipalFormLayout,
});

const one = (obligation: MunicipalCalendarEntry['obligation'], period: string, date: string, verified: boolean, source: string, periodicity?: 'BIMESTRAL' | 'ANUAL'): MunicipalCalendarEntry => ({ obligation, period, digits: 0, dueDates: { '*': date }, verified, source, ...(periodicity ? { periodicity } : {}) });
const byDigit = (obligation: MunicipalCalendarEntry['obligation'], period: string, dates: Record<string, string>, verified: boolean, source: string, extra: Partial<MunicipalCalendarEntry> = {}): MunicipalCalendarEntry => ({ obligation, period, digits: 1, dueDates: dates, verified, source, ...extra });
/** Fechas por pares de dígitos (1-2, 3-4, 5-6, 7-8, 9-0). */
const pairs = (dates: [string, string, string, string, string]) => ({ '1': dates[0], '2': dates[0], '3': dates[1], '4': dates[1], '5': dates[2], '6': dates[2], '7': dates[3], '8': dates[3], '9': dates[4], '0': dates[4] });

const rate = (code: string, label: string, perMil: number, verified: boolean, source: string, extra: Partial<IcaActivityRate> = {}): IcaActivityRate => ({ code, label, perMil, verified, source, ...extra });
const residual = (group: IcaActivityRate['group'], label: string, perMil: number, verified: boolean, source: string, extra: Partial<IcaActivityRate> = {}): IcaActivityRate => ({ code: `*${group}`, label, perMil, group, residual: true, verified, source, ...extra });

// ───────────────────────── Bogotá D.C. (11001) ─────────────────────────

const BOG_A65 = 'Acuerdo 65 de 2002 art. 3 (columna «2003 y siguientes»), con los ajustes del Acuerdo 780 de 2020 art. 6 — SISJUR';
const BOG_1084 = 'Acuerdo 1084 de 2026 art. 21 (sustituye el art. 3 del Acuerdo 65/2002), compilado en el Decreto Distrital 517 de 2026 — SISJUR';
const BOG_MAP = 'Tarifa confirmada; la correspondencia CIIU → grupo del Acuerdo 65 la hacía una resolución de la SDH no leída (por validar).';

/** Tarifas anteriores al Acuerdo 1084 (anuales todo 2026; bimestrales hasta septiembre-octubre de 2026). */
const bogOld = (extra: Partial<IcaActivityRate>): IcaActivityRate[] => [
  rate('4711', 'Tiendas, minimercados y supermercados de alimentos', 4.14, false, BOG_A65, { group: 'COMERCIAL', note: BOG_MAP, ...extra }),
  rate('472', 'Venta al detal de alimentos y productos agrícolas', 4.14, false, BOG_A65, { group: 'COMERCIAL', note: BOG_MAP, ...extra }),
  rate('4773', 'Droguerías (drogas y medicamentos)', 4.14, false, BOG_A65, { group: 'COMERCIAL', note: BOG_MAP, ...extra }),
  rate('4761', 'Libros y textos escolares', 4.14, false, BOG_A65, { group: 'COMERCIAL', note: BOG_MAP, ...extra }),
  rate('47112', 'Cigarrillos y licores', 13.8, false, BOG_A65, { group: 'COMERCIAL', note: BOG_MAP, ...extra }),
  rate('4724', 'Bebidas y tabaco (licoreras)', 13.8, false, BOG_A65, { group: 'COMERCIAL', note: BOG_MAP, ...extra }),
  rate('4752', 'Ferreterías (demás actividades comerciales)', 11.04, false, BOG_A65, { group: 'COMERCIAL', note: BOG_MAP, ...extra }),
  rate('4771', 'Prendas de vestir (demás actividades comerciales)', 11.04, false, BOG_A65, { group: 'COMERCIAL', note: BOG_MAP, ...extra }),
  rate('561', 'Restaurantes, cafeterías y similares', 13.8, false, BOG_A65, { group: 'SERVICIOS', note: BOG_MAP, ...extra }),
  rate('5630', 'Bares, grill, discotecas y similares', 13.8, false, BOG_A65, { group: 'SERVICIOS', note: BOG_MAP, ...extra }),
  rate('108', 'Industria: producción de alimentos (excepto bebidas)', 4.14, false, BOG_A65, { group: 'INDUSTRIAL', note: BOG_MAP, ...extra }),
  residual('COMERCIAL', 'Demás actividades comerciales', 11.04, true, BOG_A65, extra),
  residual('SERVICIOS', 'Demás actividades de servicios (peluquerías, etc.)', 9.66, true, BOG_A65, extra),
  residual('INDUSTRIAL', 'Demás actividades industriales', 11.04, true, BOG_A65, extra),
  residual('FINANCIERO', 'Actividades financieras', 13.1, true, `${BOG_A65} (Acuerdo 780 art. 6: 2024 y siguientes)`, extra),
];

/** Tarifas del Acuerdo 1084 de 2026 (por CIIU). */
const bog1084 = (extra: Partial<IcaActivityRate>): IcaActivityRate[] => [
  ...[
    ['47111', 'Supermercados, minimercados y tiendas con surtido principalmente de alimentos y bebidas no alcohólicas', 4],
    ['47112', 'Establecimientos no especializados con surtido principalmente de bebidas alcohólicas y tabaco', 19],
    ['47191', 'Establecimientos no especializados con surtido principalmente de drogas, medicamentos, textos escolares y libros', 4],
    ['4721', 'Productos agrícolas', 4],
    ['4722', 'Leche, productos lácteos y huevos', 4],
    ['4723', 'Carnes, productos cárnicos, pescados', 4],
    ['4729', 'Otros productos alimenticios n.c.p.', 4],
    ['47241', 'Bebidas no alcohólicas en establecimientos especializados', 11],
    ['47242', 'Bebidas alcohólicas y tabaco (licoreras)', 19],
    ['4741', 'Computadores, periféricos y telecomunicaciones', 11],
    ['4751', 'Productos textiles', 11],
    ['47521', 'Materiales de construcción', 7],
    ['47522', 'Ferreterías, pinturas y productos de vidrio', 11],
    ['4754', 'Electrodomésticos y muebles', 11],
    ['4755', 'Utensilios domésticos', 11],
    ['4759', 'Otros artículos domésticos', 11],
    ['47611', 'Libros, textos escolares y cuadernos', 4],
    ['47612', 'Papelería', 11],
    ['4771', 'Prendas de vestir y accesorios (tiendas de ropa)', 11],
    ['4772', 'Calzado y artículos de cuero', 11],
    ['47731', 'Productos farmacéuticos y medicinales (droguerías)', 4],
    ['47732', 'Cosméticos y artículos de tocador', 11],
    ['4774', 'Otros productos nuevos', 11],
    ['4775', 'Artículos de segunda mano', 11],
    ['47811', 'Puestos móviles: alimentos', 4],
    ['47812', 'Puestos móviles: bebidas no alcohólicas', 11],
    ['47813', 'Puestos móviles: bebidas alcohólicas y tabaco', 19],
    ['4782', 'Puestos móviles: textiles, ropa y calzado', 11],
    ['4789', 'Puestos móviles: otros productos', 11],
    ['47911', 'Por internet: alimentos, libros y drogas', 4],
    ['47912', 'Por internet: materiales de construcción', 7],
    ['47913', 'Por internet: bebidas alcohólicas y tabaco', 19],
    ['47914', 'Por internet: combustibles y joyas', 13],
    ['47915', 'Por internet: demás productos', 11],
    ['4631', 'Al por mayor de productos alimenticios', 4],
    ['46321', 'Al por mayor de bebidas no alcohólicas', 11],
    ['46322', 'Al por mayor de bebidas alcohólicas y tabaco', 19],
    ['46451', 'Al por mayor de productos farmacéuticos', 4],
    ['46452', 'Al por mayor de cosméticos', 11],
    ['46631', 'Al por mayor de materiales de construcción', 7],
    ['46632', 'Al por mayor de artículos de ferretería', 11],
    ['4690', 'Al por mayor no especializado', 11],
    ['5611', 'Restaurantes a la mesa', 12],
    ['5612', 'Restaurantes de autoservicio', 12],
    ['5613', 'Cafeterías', 12],
    ['5619', 'Otros expendios de comidas preparadas', 12],
    ['5621', 'Catering para eventos', 12],
    ['5629', 'Otros servicios de comidas', 12],
    ['5630', 'Expendio de bebidas alcohólicas para consumo en el establecimiento (bares)', 11],
    ['9602', 'Peluquería y otros tratamientos de belleza', 10],
    ['6201', 'Desarrollo de sistemas informáticos', 10],
    ['1011', 'Industria: procesamiento de carnes', 4],
    ['1081', 'Industria: panadería', 4],
    ['1084', 'Industria: comidas y platos preparados', 4],
    ['1089', 'Industria: otros productos alimenticios', 4],
    ['110', 'Industria de bebidas', 11],
  ].map(([code, label, perMil]) => rate(code as string, label as string, perMil as number, true, BOG_1084, extra)),
  residual('COMERCIAL', 'Demás actividades comerciales', 11, true, BOG_1084, extra),
  residual('SERVICIOS', 'Demás actividades de servicios', 10, true, BOG_1084, extra),
  residual('INDUSTRIAL', 'Demás actividades industriales', 11, true, BOG_1084, extra),
  residual('FINANCIERO', 'Actividades financieras (tarifa progresiva: 20 ‰ hasta 2027, 19 ‰ en 2028, 18 ‰ desde 2029)', 20, true, BOG_1084, extra),
];

const BOG_TRANSITION = 'Transición del Acuerdo 1084 (parágrafo del art. 3 nuevo): bimestrales desde el bimestre siguiente a su aprobación (lectura de VendeYa: noviembre-diciembre de 2026 [INCIERTO]); anuales desde el 1 de enero de 2027.';
const BOG_CAL = 'Resolución SDH 195 de 12-dic-2025 (calendario tributario 2026), tablas oficiales';
const BOG_RETE = 'Decreto Distrital 517 de 2026 arts. 424-439 (antes Acuerdo 65/2002) y Decreto 639 de 2025 arts. 16-30';

const bogota = (year: 2025 | 2026 | 2027): MunicipalTaxConfig => ({
  cityCode: '11001',
  year,
  name: 'Bogotá D.C.',
  department: 'Bogotá D.C.',
  researched: true,
  verified: year === 2026,
  source: `Régimen Legal de Bogotá (SISJUR): ${BOG_A65}; ${BOG_1084}; ${BOG_CAL}.`,
  notes:
    year === 2026
      ? `${BOG_TRANSITION} Bases mínimas de ReteICA en pesos 2026 no localizadas (valores base 2002: compras $430.000 y servicios $62.000, reajustables).`
      : year === 2027
        ? `Tarifas del Acuerdo 1084 para todos. ${BOG_TRANSITION} Umbral de la sobretasa bomberil (38.000 UVT): año desde el que rige [INCIERTO]. Calendario 2027 aún no cargado.`
        : 'Año 2025: tarifas del Acuerdo 65/2002 con los ajustes del Acuerdo 780/2020. Vencimiento de la declaración anual del año gravable 2025 tomado de un proyecto de resolución [INCIERTO].',
  ica: {
    activities: year === 2027 ? bog1084({}) : year === 2026 ? [...bogOld({ to: '2026-10' }), ...bog1084({ from: '2026-11', appliesTo: 'BIMESTRAL' })] : bogOld({}),
    periodicity: { default: 'ANUAL', bimonthlyAboveTaxUvt: 391, note: 'Bimestral (régimen común) si el impuesto a cargo del año anterior supera 391 UVT; si no, una declaración anual.', verified: true, source: 'Res. SDH 195/2025 art. 1; Decreto 517/2026 art. 278' },
    regimes:
      year === 2027
        ? [
            { key: 'NO_DECLARANTE', label: 'Régimen preferencial (no declarante)', help: 'Ingresos netos del año menores a 1.933 UVT: no declaras; tu impuesto son las retenciones que te practicaron.', files: false, maxIncomeUvt: 1933, verified: true, source: 'Decreto 517/2026 art. 278 par. 3' },
            { key: 'COMUN', label: 'Régimen común', help: 'Declaras ICA (anual o bimestral según el impuesto del año anterior).', files: true, verified: true, source: 'Decreto 517/2026 art. 278' },
          ]
        : [{ key: 'COMUN', label: 'Régimen común', help: 'Declaras ICA (anual o bimestral según el impuesto del año anterior).', files: true, verified: true, source: 'Res. SDH 195/2025 art. 1' }],
    avisos: { pct: 15, verified: true, source: 'Decreto 517/2026 arts. 93-95: 15 % del impuesto de industria y comercio a cargo, con avisos visibles desde el espacio público o en vehículos' },
    bomberil: {
      pct: 1,
      minIncomeUvt: year === 2027 ? 38000 : 43498,
      lastPeriodOnly: true,
      verified: year !== 2027,
      source: year === 2027 ? 'Acuerdo 1084 art. 22; Decreto 517/2026 arts. 152-153' : 'Res. SDH 195/2025 art. 2 (umbral 2026: 43.498 UVT); Decreto 517/2026 arts. 152-153',
      note: 'Se declara una vez al año: los bimestrales la liquidan en el último bimestre (con anticipos bimestrales del 1 %). Solo si los ingresos netos del año llegan al umbral.',
    },
    ...(year === 2027
      ? {
          simpleConsolidated: [
            { group: '1' as const, perMil: 10, verified: true, source: 'Acuerdo 1084 art. 24 → Decreto 517/2026 art. 98' },
            { group: '2' as const, perMil: 14, verified: true, source: 'Acuerdo 1084 art. 24 → Decreto 517/2026 art. 98' },
            { group: '3' as const, perMil: 29, verified: true, source: 'Acuerdo 1084 art. 24 → Decreto 517/2026 art. 98' },
            { group: '3P' as const, perMil: 30, verified: true, source: 'Acuerdo 1084 art. 24 → Decreto 517/2026 art. 98' },
            { group: '6' as const, perMil: 14, verified: true, source: 'Acuerdo 1084 art. 24 → Decreto 517/2026 art. 98' },
          ],
        }
      : {}),
    rounding: 1000,
  },
  reteIca: { mode: 'ACTIVITY', periodicity: 'BIMESTRAL', agents: 'Entidades públicas, grandes contribuyentes de la DIAN, los designados por la Dirección Distrital de Impuestos, intermediarios, fiduciarias y grandes contribuyentes de ICA del Distrito.', verified: true, source: BOG_RETE, note: 'Tarifa: la de la actividad del proveedor (si no la informa, la máxima). Base: valor sin IVA. Bases mínimas en pesos del año por validar.' },
  calendar:
    year === 2026
      ? [
          ...(
            [
              ['B1', '2026-04-10', '2026-03-20'],
              ['B2', '2026-06-12', '2026-05-22'],
              ['B3', '2026-08-21', '2026-07-17'],
              ['B4', '2026-10-09', '2026-09-18'],
              ['B5', '2026-12-11', '2026-11-20'],
              ['B6', '2027-02-12', '2027-01-15'],
            ] as const
          ).flatMap(([b, ica, rete]) => [one('ICA', b, ica, true, BOG_CAL, 'BIMESTRAL'), one('RETEICA', b, rete, true, BOG_CAL)]),
          one('ICA', 'A', '2027-02-26', true, BOG_CAL, 'ANUAL'),
        ]
      : year === 2025
        ? [one('ICA', 'A', '2026-02-27', false, 'Proyecto de resolución SDH del calendario 2025 reportado por KPMG [INCIERTO]', 'ANUAL')]
        : [],
  forms: forms('Bogotá D.C.'),
});

// ───────────────────────── Medellín (05001) ─────────────────────────

const MED_SRC = 'Acuerdo 093 de 2023 (Gaceta Oficial 5281), norma sustantiva tributaria de Medellín';
const MED_CAL = 'Calendario tributario 2026 — Resolución 202550100057 de 09-dic-2025 (folleto oficial)';
const MED_RATES: Array<[string, string, number]> = [
  ['4711', 'Supermercados, minimercados y tiendas (alimentos, bebidas o tabaco)', 5],
  ['4719', 'Almacenes de variedades (no especializados, sin predominio de alimentos)', 8],
  ['4721', 'Productos agrícolas', 4],
  ['4722', 'Leche, lácteos y huevos', 4],
  ['4723', 'Carnes, productos cárnicos y pescados', 4],
  ['4724', 'Bebidas y tabaco en establecimientos especializados', 10],
  ['4729', 'Otros productos alimenticios', 4],
  ['4741', 'Computadores y telecomunicaciones', 8],
  ['4751', 'Productos textiles', 4],
  ['4752', 'Ferreterías, pinturas y vidrio', 5],
  ['4754', 'Electrodomésticos y muebles', 7],
  ['4755', 'Artículos de uso doméstico', 8],
  ['4759', 'Otros artículos domésticos', 8],
  ['4761', 'Libros, periódicos y papelería', 4],
  ['4771', 'Prendas de vestir y accesorios (ropa)', 4],
  ['4772', 'Calzado y artículos de cuero', 4],
  ['4773', 'Droguerías, cosméticos y artículos de tocador', 5],
  ['4774', 'Otros productos nuevos', 8],
  ['4775', 'Artículos de segunda mano', 8],
  ['4781', 'Puestos móviles: alimentos, bebidas y tabaco', 10],
  ['4782', 'Puestos móviles: textiles, ropa y calzado', 4],
  ['4789', 'Puestos móviles: otros productos', 8],
  ['4791', 'Comercio por internet (TIC)', 3],
  ['4792', 'Ventas por correo', 8],
  ['4799', 'Otros comercios fuera de establecimientos', 8],
  ['4632', 'Al por mayor de bebidas y tabaco', 10],
  ['4641', 'Al por mayor de textiles', 4],
  ['4642', 'Al por mayor de prendas de vestir', 4],
  ['4643', 'Al por mayor de calzado', 4],
  ['4645', 'Al por mayor de farmacéuticos y cosméticos', 5],
  ['4663', 'Al por mayor de materiales de construcción y ferretería', 5],
  ['4690', 'Al por mayor no especializado', 8],
  ['5611', 'Restaurantes a la mesa', 10],
  ['5612', 'Restaurantes de autoservicio', 10],
  ['5613', 'Cafeterías', 10],
  ['5619', 'Otros expendios de comidas', 10],
  ['5621', 'Catering', 10],
  ['5629', 'Otros servicios de comidas', 10],
  ['5630', 'Bares (expendio de bebidas alcohólicas)', 10],
  ['9602', 'Peluquería y tratamientos de belleza', 10],
  ['1081', 'Industria: panadería', 4],
  ['1089', 'Industria: otros productos alimenticios', 4],
];

const medellin = (year: 2025 | 2026): MunicipalTaxConfig => ({
  cityCode: '05001',
  year,
  name: 'Medellín',
  department: 'Antioquia',
  researched: true,
  verified: false,
  source: `${MED_SRC}; ${MED_CAL}.`,
  notes: 'Tarifas leídas en el Acuerdo 093/2023 art. 71; no se revisaron modificaciones posteriores (Acuerdo 026/2025 y otros) [INCIERTO vigencia 2025-2026]. Sin tarifas residuales cargadas: actividades no listadas → cargar con el contador. Tarifas del ICA consolidado del SIMPLE (art. 60) no extraídas.',
  ica: {
    activities: MED_RATES.map(([code, label, perMil]) => rate(code, label, perMil, true, `${MED_SRC}, art. 71`)),
    periodicity: { default: 'ANUAL', note: 'Periodo anual (1 de enero a 31 de diciembre); se declara el año siguiente.', verified: true, source: `${MED_SRC}, art. 43` },
    regimes: [
      { key: 'SIMPLIFICADO', label: 'Régimen simplificado de ICA', help: 'Persona natural con un solo establecimiento e ingresos de los dos años anteriores de hasta 2.500 UVT (que haya declarado dos años y no esté en el SIMPLE): no declaras; pagas una cuota fija por factura (más avisos y tableros).', files: false, personType: 'NATURAL', maxEstablishments: 1, maxIncomeUvt: 2500, inclusive: true, verified: true, source: `${MED_SRC}, arts. 61-68` },
      { key: 'COMUN', label: 'Régimen ordinario', help: 'Declaras ICA una vez al año.', files: true, verified: true, source: `${MED_SRC}, art. 43` },
    ],
    avisos: { pct: 15, verified: true, source: `${MED_SRC}, arts. 96-99 (15 % del ICA, aviso visible desde el espacio público)` },
    bomberil: { pct: 1, verified: true, source: `${MED_SRC}, arts. 100-106 (1 % del ICA liquidado; Acuerdo 069/2022)` },
    rounding: 1000,
  },
  reteIca: { mode: 'FLAT', flatPerMil: 1.8, minBaseUvt: 15, periodicity: 'BIMESTRAL', agents: 'Entidades públicas con presencia en Medellín y los contribuyentes designados por la Subsecretaría de Ingresos (y sus mandatarios).', verified: true, source: `${MED_SRC}, arts. 76, 81-83`, note: 'Tarifa fija de 1,8 por mil (no la de la actividad); a no domiciliados, la tarifa plena de la actividad. Pagos desde 15 UVT (acumulables en el bimestre). No se retiene a inscritos en el SIMPLE ni al régimen simplificado.' },
  calendar:
    year === 2026
      ? [
          ...(
            [
              ['B1', '2026-03-18', '2026-02-25'],
              ['B2', '2026-05-20', '2026-04-28'],
              ['B3', '2026-07-22', '2026-06-25'],
              ['B4', '2026-09-23', '2026-08-27'],
              ['B5', '2026-11-18', '2026-10-28'],
              ['B6', '2027-01-20', '2026-12-28'],
            ] as const
          ).flatMap(([b, rete, simp]) => [one('RETEICA', b, rete, true, MED_CAL), one('ICA_SIMPLIFICADO', b, simp, true, MED_CAL)]),
        ]
      : [byDigit('ICA', 'A', { '0': '2026-04-17', '9': '2026-04-20', '8': '2026-04-21', '7': '2026-04-22', '6': '2026-04-23', '5': '2026-04-24', '4': '2026-04-27', '3': '2026-04-28', '2': '2026-04-29', '1': '2026-04-30' }, false, `${MED_CAL} (asignación dígito-fecha leída de una tabla con texto desalineado: por validar). Pago de lo facturado hasta el 25-jun-2026.`, { periodicity: 'ANUAL' })],
  forms: forms('Medellín'),
});

// ───────────────────────── Santiago de Cali (76001) ─────────────────────────

const CALI_SRC = 'Decreto Extraordinario 411.2.010.20.0416 de 2021 (compilación del Estatuto Tributario de Cali), art. 97 — Normograma Cali';
const CALI_CAL = 'Resolución 0607 de 2025 (calendario 2026, publicación oficial de cali.gov.co)';
const CALI_RATES: Array<[string, string, number]> = [
  ['4711', 'Al por menor no especializado, principalmente alimentos, bebidas o tabaco', 3.3],
  ['47111', 'Supermercados y almacenes de cadena (alimentos con misceláneas)', 5.5],
  ['4719', 'Al por menor no especializado, productos diferentes de alimentos', 7.7],
  ['4721', 'Productos agrícolas', 3.3],
  ['4722', 'Lácteos y huevos', 3.3],
  ['4723', 'Carnes y pescados', 3.3],
  ['4729', 'Otros alimentos', 3.3],
  ['47731', 'Droguerías (productos farmacéuticos y medicinales)', 3.3],
  ['47732', 'Cosméticos y artículos de tocador', 7.7],
  ['4781', 'Puestos móviles de alimentos, bebidas y tabaco', 3.3],
  ['4724', 'Bebidas y tabaco en establecimientos especializados', 7.7],
  ['4741', 'Computadores y telecomunicaciones', 7.7],
  ['4751', 'Productos textiles', 7.7],
  ['4752', 'Ferreterías, pinturas y vidrio', 7.7],
  ['4754', 'Electrodomésticos y muebles', 7.7],
  ['4755', 'Utensilios domésticos', 7.7],
  ['4759', 'Otros artículos domésticos', 7.7],
  ['4761', 'Libros y papelería', 7.7],
  ['4771', 'Prendas de vestir (ropa)', 7.7],
  ['4772', 'Calzado y cuero', 7.7],
  ['4774', 'Otros productos nuevos', 7.7],
  ['4775', 'Artículos de segunda mano', 7.7],
  ['4782', 'Puestos móviles de textiles', 7.7],
  ['4789', 'Puestos móviles de otros productos', 7.7],
  ['4791', 'Comercio por internet', 7.7],
  ['4792', 'Ventas por correo', 7.7],
  ['4799', 'Otros comercios fuera de establecimientos', 7.7],
  ['4631', 'Al por mayor de productos alimenticios', 3.3],
  ['46451', 'Al por mayor de farmacéuticos y medicinales', 3.3],
  ['4632', 'Al por mayor de bebidas y tabaco', 7.7],
  ['4642', 'Al por mayor de prendas de vestir', 7.7],
  ['4643', 'Al por mayor de calzado', 7.7],
  ['4663', 'Al por mayor de materiales de construcción y ferretería', 7.7],
  ['4690', 'Al por mayor no especializado', 7.7],
  ['5611', 'Restaurantes a la mesa', 8.8],
  ['5612', 'Restaurantes de autoservicio', 8.8],
  ['5613', 'Cafeterías', 8.8],
  ['5619', 'Otros expendios de comidas', 8.8],
  ['5621', 'Catering', 8.8],
  ['5629', 'Otros servicios de comidas', 8.8],
  ['5630', 'Bares (expendio de bebidas alcohólicas)', 10],
  ['9602', 'Peluquería y belleza', 10],
  ['1081', 'Industria: panadería', 3.3],
  ['1084', 'Industria: comidas preparadas', 3.3],
  ['1089', 'Industria: otros alimentos', 3.3],
];

const cali = (year: 2025 | 2026): MunicipalTaxConfig => ({
  cityCode: '76001',
  year,
  name: 'Santiago de Cali',
  department: 'Valle del Cauca',
  researched: true,
  verified: false,
  source: `${CALI_SRC}; ${CALI_CAL}.`,
  notes: 'Los Acuerdos 0529/2022 y 0586/2024 modificaron actividades y tarifas del art. 97 y no se pudieron leer (HTTP 403): tarifas por validar para 2025-2026. El ICA bimestral de Cali (grandes contribuyentes) no se localizó en norma. La sobretasa bomberil de Cali se liquida sobre el predial, no sobre el ICA.',
  ica: {
    activities: CALI_RATES.map(([code, label, perMil]) => rate(code, label, perMil, false, `${CALI_SRC} (vigencia 2025-2026 por validar)`)),
    periodicity: { default: 'ANUAL', note: 'Periodo anual; se declara y paga en la vigencia siguiente. Existe un ICA bimestral para algunos contribuyentes (sujetos no localizados en norma).', verified: true, source: `${CALI_SRC}, art. 76` },
    regimes: [
      { key: 'SIMPLIFICADO', label: 'Régimen simplificado de ICA', help: 'Persona natural con un solo establecimiento, sin franquicias, con ingresos brutos del año anterior menores a 1.500 UVT: no declaras.', files: false, personType: 'NATURAL', maxEstablishments: 1, maxIncomeUvt: 1500, verified: false, source: `${CALI_SRC}, arts. 93-95 (el Acuerdo 0495/2021 fijó transitoriamente 3.000 UVT: umbral 2026 por validar)` },
      { key: 'COMUN', label: 'Régimen común', help: 'Declaras ICA una vez al año.', files: true, verified: true, source: `${CALI_SRC}, art. 76` },
    ],
    avisos: { pct: 15, verified: true, source: `${CALI_SRC}, arts. 125-127` },
    bomberil: null,
    rounding: 1000,
  },
  reteIca: { mode: 'ACTIVITY', periodicity: 'BIMESTRAL', agents: 'Sujetos pasivos y no pasivos del ICA en Cali y entidades de derecho público, sobre los pagos que sean ingreso gravado en Cali; también intermediarios.', verified: true, source: `${CALI_SRC}, arts. 99-105`, note: 'Tarifa: la de la actividad del proveedor (si no la informa, la máxima). Base mínima no localizada en el compilado.' },
  calendar:
    year === 2026
      ? [
          byDigit('RETEICA', 'B1', pairs(['2026-03-09', '2026-03-10', '2026-03-11', '2026-03-12', '2026-03-13']), true, CALI_CAL),
          byDigit('RETEICA', 'B2', pairs(['2026-05-11', '2026-05-12', '2026-05-13', '2026-05-14', '2026-05-15']), true, CALI_CAL),
          byDigit('RETEICA', 'B3', pairs(['2026-07-27', '2026-07-28', '2026-07-29', '2026-07-30', '2026-07-31']), false, `${CALI_CAL}; ampliado por la Res. 4131.010.21.1.0692 de 2026 (asignación por pares de dígitos por validar)`),
          byDigit('RETEICA', 'B4', pairs(['2026-09-07', '2026-09-08', '2026-09-09', '2026-09-10', '2026-09-11']), true, CALI_CAL),
          byDigit('RETEICA', 'B5', pairs(['2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13']), true, CALI_CAL),
          byDigit('RETEICA', 'B6', pairs(['2027-01-18', '2027-01-19', '2027-01-20', '2027-01-21', '2027-01-22']), true, CALI_CAL),
        ]
      : [
          byDigit('ICA', 'A', pairs(['2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05', '2026-03-06']), true, CALI_CAL, { periodicity: 'ANUAL', incomeUvtFrom: 131952 }),
          byDigit('ICA', 'A', pairs(['2026-04-06', '2026-04-07', '2026-04-08', '2026-04-09', '2026-04-10']), true, CALI_CAL, { periodicity: 'ANUAL', incomeUvtFrom: 32998, incomeUvtTo: 131952 }),
          byDigit('ICA', 'A', { '1': '2026-05-04', '2': '2026-05-06', '3': '2026-05-08', '4': '2026-05-11', '5': '2026-05-13', '6': '2026-05-15', '7': '2026-05-20', '8': '2026-05-22', '9': '2026-05-26', '0': '2026-05-28' }, true, CALI_CAL, { periodicity: 'ANUAL', incomeUvtFrom: 0, incomeUvtTo: 32998 }),
        ],
  forms: forms('Santiago de Cali'),
});

// ───────────────────────── Barranquilla (08001) — SIN INVESTIGAR ─────────────────────────

const barranquilla = (year: 2026): MunicipalTaxConfig => ({
  cityCode: '08001',
  year,
  name: 'Barranquilla',
  department: 'Atlántico',
  researched: false,
  verified: false,
  source: 'Sin investigar: barranquilla.gov.co no respondió a la consulta automática. Normas a revisar: Decreto 0119 de 2019 (Estatuto Tributario Distrital, art. 59 tarifas), Acuerdos 011/2021, 0006/2023 y 015/2024 (tarifas desde 2025), Gacetas 1082 y 1172 (CIIU ↔ código ↔ tarifa).',
  notes: 'Estructura vacía: tarifas, periodicidad, regímenes, ReteICA, avisos y tableros, sobretasa bomberil y calendario POR CARGAR. Hasta entonces VendeYa no calcula el ICA de Barranquilla.',
  ica: {
    activities: [],
    periodicity: { default: 'ANUAL', note: 'Sin investigar: confirma con tu contador si declaras anual o bimestral.', verified: false },
    regimes: [],
    avisos: { pct: 15, verified: false, source: 'Ley 14 de 1983 art. 37 (regla general; acuerdo distrital no leído)' },
    bomberil: null,
    rounding: 1000,
  },
  reteIca: null,
  calendar: [],
  forms: forms('Barranquilla'),
});

// ───────────────────────── Bucaramanga (68001) ─────────────────────────

const BGA_SRC = 'Decreto 0040 de 2022 (compila el régimen tributario de Bucaramanga: Acuerdos 044/2008, 033/2020 y 031/2021), art. 76';
const BGA_MAP = 'Bucaramanga tarifa por código municipal de actividad; la correspondencia CIIU → código es sugerida (por validar).';

const bucaramanga = (year: 2026): MunicipalTaxConfig => ({
  cityCode: '68001',
  year,
  name: 'Bucaramanga',
  department: 'Santander',
  researched: true,
  verified: false,
  source: `${BGA_SRC} (copia escaneada alojada por el Área Metropolitana de Bucaramanga).`,
  notes: 'Compilado de 2022: una actualización del Estatuto Tributario estaba en estudio en 2025 (vigencia 2026 por validar). Calendario 2026 no localizado. Base mínima de ReteICA: la fija Hacienda por resolución (no localizada).',
  ica: {
    activities: [
      rate('4711', 'Tiendas, graneros y supermercados (código 204)', 5.4, false, BGA_SRC, { group: 'COMERCIAL', note: BGA_MAP }),
      rate('472', 'Productos alimenticios (código 204)', 5.4, false, BGA_SRC, { group: 'COMERCIAL', note: BGA_MAP }),
      rate('4752', 'Ferretería y artículos eléctricos (código 204)', 5.4, false, BGA_SRC, { group: 'COMERCIAL', note: BGA_MAP }),
      rate('4773', 'Droguerías y farmacias (código 204)', 5.4, false, BGA_SRC, { group: 'COMERCIAL', note: BGA_MAP }),
      rate('4771', 'Prendas de vestir (código 205)', 4.2, false, BGA_SRC, { group: 'COMERCIAL', note: BGA_MAP }),
      rate('4772', 'Calzado (código 205)', 4.2, false, BGA_SRC, { group: 'COMERCIAL', note: BGA_MAP }),
      rate('4719', 'Almacenes de departamento y seccionales (código 203)', 8.5, false, BGA_SRC, { group: 'COMERCIAL', note: BGA_MAP }),
      rate('561', 'Restaurantes, cafés y otros (código 302)', 10, false, BGA_SRC, { group: 'SERVICIOS', note: BGA_MAP }),
      rate('5630', 'Bares (código 302)', 10, false, BGA_SRC, { group: 'SERVICIOS', note: BGA_MAP }),
      rate('9602', 'Salón de belleza y peluquería (código 319)', 7.2, false, BGA_SRC, { group: 'SERVICIOS', note: BGA_MAP }),
      rate('108', 'Fabricación de productos alimenticios (código 101)', 4, false, BGA_SRC, { group: 'INDUSTRIAL', note: BGA_MAP }),
      residual('COMERCIAL', 'Mercancías en general y otras actividades no clasificadas (código 215)', 9, true, BGA_SRC),
      residual('SERVICIOS', 'Otros servicios no clasificados (código 321)', 9, true, BGA_SRC),
      residual('INDUSTRIAL', 'Otras actividades industriales (código 113)', 7, true, BGA_SRC),
      residual('FINANCIERO', 'Entidades vigiladas por la Superfinanciera (código 400)', 14, true, BGA_SRC),
    ],
    periodicity: { default: 'ANUAL', note: 'Régimen común (ingresos del año anterior menores a 20.000 UVT): una declaración anual de ICA, avisos y bomberil. Los grandes contribuyentes municipales los clasifica Hacienda por resolución.', verified: true, source: `${BGA_SRC.replace('art. 76', 'arts. 87-89')}` },
    regimes: [
      { key: 'PREFERENCIAL', label: 'Régimen preferencial (opcional)', help: 'Persona natural con un establecimiento, ingresos del año anterior menores a 1.500 UVT (sin contratos ni consignaciones que lo superen): no declaras; pagas una cuota fija anual (que cubre ICA, avisos y bomberil) en máximo 2 cuotas.', files: false, personType: 'NATURAL', maxEstablishments: 1, maxIncomeUvt: 1500, fixedAnnualUvt: [{ upToIncomeUvt: 300, uvt: 5 }, { upToIncomeUvt: 700, uvt: 8 }, { upToIncomeUvt: 1500, uvt: 10 }], verified: false, source: `${BGA_SRC.replace('art. 76', 'arts. 83-84')} (unidad UVT de la cuota inferida de la tabla escaneada)` },
      { key: 'COMUN', label: 'Régimen común', help: 'Declaras ICA, avisos y bomberil una vez al año; las retenciones que te hicieron se descuentan.', files: true, verified: true, source: `${BGA_SRC.replace('art. 76', 'arts. 87-88')}` },
    ],
    avisos: { pct: 15, verified: true, source: `${BGA_SRC.replace('art. 76', 'art. 95')}` },
    bomberil: { pct: 10, verified: true, source: `${BGA_SRC.replace('art. 76', 'arts. 96-103')} (10 % del ICA)` },
    rounding: 1000,
  },
  reteIca: { mode: 'ACTIVITY', periodicity: 'MENSUAL', agents: 'Entidades públicas, grandes contribuyentes, emisores de tarjetas, intermediarios, fiduciarias, consorcios, designados y los responsables del régimen común de ICA que sean responsables de IVA. El régimen preferencial no retiene.', verified: true, source: `${BGA_SRC.replace('art. 76', 'arts. 393-401')}`, note: 'Declaración mensual (Decreto 038/2021 mod. 067/2021). Tarifa de la actividad del proveedor; base mínima por resolución de Hacienda (no localizada).' },
  calendar: [],
  forms: forms('Bucaramanga'),
});

/** Ciudades precargadas por año. Las demás ciudades se agregan desde la plataforma. */
export const MUNICIPAL_TAX_DEFAULTS: MunicipalTaxConfig[] = [bogota(2025), bogota(2026), bogota(2027), medellin(2025), medellin(2026), cali(2025), cali(2026), barranquilla(2026), bucaramanga(2026)];

/** Ciudades conocidas (código DANE → nombre) para elegir la ciudad de un establecimiento. */
export const MUNICIPALITIES: Array<{ code: string; name: string; department: string; aliases: string[] }> = [
  { code: '11001', name: 'Bogotá D.C.', department: 'Bogotá D.C.', aliases: ['bogota', 'bogota dc', 'santafe de bogota'] },
  { code: '05001', name: 'Medellín', department: 'Antioquia', aliases: ['medellin'] },
  { code: '76001', name: 'Santiago de Cali', department: 'Valle del Cauca', aliases: ['cali', 'santiago de cali'] },
  { code: '08001', name: 'Barranquilla', department: 'Atlántico', aliases: ['barranquilla'] },
  { code: '68001', name: 'Bucaramanga', department: 'Santander', aliases: ['bucaramanga'] },
];

// ───────────────────────── Parámetros nacionales de la parte B ─────────────────────────

const SIMPLE_SRC = 'Art. 908 E.T. (inc. mod. art. 44 Ley 2277 de 2022; num. 3 de profesionales revivido por la Sent. C-540 de 2023), E.T. compilado DIAN';
const ranges = (group: SimpleRange['group'], cuts: number[], rates: number[], verified = true, note?: string): SimpleRange[] =>
  rates.map((r, i) => ({ group, fromUvt: cuts[i]!, toUvt: cuts[i + 1] ?? null, ratePct: r, verified, ...(note ? { note } : {}) }));
const ANNUAL_CUTS = [0, 6000, 15000, 30000, 100000];
const BIM_CUTS = [0, 1000, 2500, 5000, 16666];

const SIMPLE_ANNUAL: SimpleRange[] = [
  ...ranges('1', ANNUAL_CUTS, [1.2, 2.8, 4.4, 5.6]),
  ...ranges('2', ANNUAL_CUTS, [1.6, 2.0, 3.5, 4.5]),
  ...ranges('3', ANNUAL_CUTS, [3.1, 3.4, 4.0, 4.5]),
  ...ranges('3P', ANNUAL_CUTS, [5.9, 7.3, 12, 14.5]),
  { group: '6', fromUvt: 0, toUvt: 100000, ratePct: 1.62, verified: true },
];
const SIMPLE_ANTICIPO: SimpleRange[] = [
  ...ranges('1', BIM_CUTS, [1.2, 2.8, 4.4, 5.6]),
  ...ranges('2', BIM_CUTS, [1.6, 2.0, 3.5, 4.5]),
  ...ranges('3', BIM_CUTS, [3.1, 3.4, 4.0, 4.5]),
  ...ranges('3P', BIM_CUTS, [5.9, 7.3, 12, 14.5], false, '[INCIERTO] Rangos bimestrales de profesionales por simetría con los demás grupos: verificar en la Ley 2155/2021 art. 42.'),
  { group: '6', fromUvt: 0, toUvt: 16666, ratePct: 1.62, verified: true },
];

const CAL26 = 'Calendario tributario 2026, PDF oficial DIAN; regla del Decreto 2229 de 2023 (DUR 1.6.1.13.2.50 a .52)';
const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];
const nat = (obligation: TaxCalendarEntry['obligation'], period: string, dueMonth: string, days: number[], verified: boolean, source: string): TaxCalendarEntry => ({
  obligation,
  period,
  taxpayerClass: 'ANY',
  digits: 1,
  dueDates: Object.fromEntries(DIGITS.map((d, i) => [d, `${dueMonth}-${String(days[i]).padStart(2, '0')}`])),
  verified,
  source,
});
const natPairs = (obligation: TaxCalendarEntry['obligation'], dueMonth: string, days: [number, number, number, number, number], verified: boolean, source: string): TaxCalendarEntry => nat(obligation, 'A', dueMonth, [days[0], days[0], days[1], days[1], days[2], days[2], days[3], days[3], days[4], days[4]], verified, source);

const SIMPLE_COMMON = { anticipo: SIMPLE_ANTICIPO, annual: SIMPLE_ANNUAL, exemptAnticipoUvt: 3500, incAddPct: 8, maxIncomeUvt: 100000, verified: true, source: `${SIMPLE_SRC}; art. 908 par. 1 y 4 (INC 8 %); art. 910 par. 3 (exoneración de anticipos hasta 3.500 UVT)`, notes: 'Rangos bimestrales de profesionales (3P) [INCIERTO]. ICA consolidado integrado en la tarifa (arts. 907 y 908 par. 2-3); su presentación en el recibo 2593 [INCIERTO].' };
const INC_COMMON = { restaurantRatePct: 8, nonResponsibleUvt: 3500, verified: true, source: 'Arts. 512-1 num. 3, 512-9, 512-11, 512-12 y 512-13 E.T. (mod. arts. 27-28 Ley 2010 de 2019)' };
const BAG_LEVELS: TaxNationalConfig['plasticBag']['levels'] = [
  { level: 0, pct: 100 },
  { level: 1, pct: 0 },
  { level: 2, pct: 25 },
  { level: 3, pct: 50 },
  { level: 4, pct: 75 },
];

export const TAX_NATIONAL_DEFAULTS: TaxNationalConfig[] = [
  {
    year: 2025,
    plasticBag: { rate: 70, levels: BAG_LEVELS, verified: false, source: 'Circular DIAN 000006 de diciembre de 2024 [INCIERTO: texto oficial no leído; fuentes secundarias coinciden en $70]' },
    inc: INC_COMMON,
    simple: SIMPLE_COMMON,
    calendar: [
      natPairs('SIMPLE_ANUAL', '2026-04', [20, 21, 22, 23, 24], true, `${CAL26} — declaración anual consolidada (formulario 260) del año gravable 2025`),
      natPairs('IVA_ANUAL', '2026-02', [16, 17, 18, 19, 20], true, `${CAL26} — declaración anual de IVA de los responsables del SIMPLE (DUR 1.6.1.13.2.51)`),
    ],
    source: 'Impuestos parte B — investigación impuestos-fuentes-B.md (2026-12-02).',
    verified: false,
    notes: 'Tarifa de bolsas 2025 sin confirmar en el texto oficial. Fechas de los anticipos SIMPLE de 2025 no cargadas.',
  },
  {
    year: 2026,
    plasticBag: { rate: 73, levels: BAG_LEVELS, verified: true, source: 'Circular DIAN 000005 de 16-dic-2025 (certificación No. 100152176-0748 de 10-dic-2025); art. 512-15 E.T.' },
    inc: INC_COMMON,
    simple: SIMPLE_COMMON,
    calendar: [
      nat('SIMPLE_ANTICIPO', 'B1', '2026-05', [12, 13, 14, 15, 19, 20, 21, 22, 25, 26], true, `${CAL26} (el anticipo de enero-febrero vence en mayo)`),
      nat('SIMPLE_ANTICIPO', 'B2', '2026-06', [10, 11, 12, 16, 17, 18, 19, 22, 23, 24], true, CAL26),
      nat('SIMPLE_ANTICIPO', 'B3', '2026-07', [9, 10, 14, 15, 16, 17, 21, 22, 23, 24], true, CAL26),
      nat('SIMPLE_ANTICIPO', 'B4', '2026-09', [9, 10, 11, 14, 15, 16, 17, 18, 21, 22], true, CAL26),
      nat('SIMPLE_ANTICIPO', 'B5', '2026-11', [11, 12, 13, 17, 18, 19, 20, 23, 24, 25], true, CAL26),
      nat('SIMPLE_ANTICIPO', 'B6', '2027-01', [13, 14, 15, 18, 19, 20, 21, 22, 25, 26], true, CAL26),
    ],
    source: 'Impuestos parte B — investigación impuestos-fuentes-B.md (2026-12-02).',
    verified: true,
    notes: 'Declaración anual SIMPLE e IVA anual del año gravable 2026 (vencen en 2027): calendario 2027 aún no publicado.',
  },
];

// ───────────────────────── Formularios nacionales de la parte B ─────────────────────────

const k = (key: string) => ({ key });
const zero = { const: 0 };
const notCalc = 'VendeYa no registra estas operaciones: complétala con tu contador si aplica.';
const F310_SRC = 'Formulario 310 e instructivo 2019 (Res. DIAN 000016 de 2019 art. 3; compilada en el art. 1.2.2.19 de la Res. DIAN 000227 de 2025)';

const F310: FormCasilla[] = [
  { number: 26, section: 'Base gravable', label: 'Servicios gravados al 4 % (telefonía móvil, datos)', value: zero, note: notCalc },
  { number: 27, section: 'Base gravable', label: 'Servicios gravados al 8 % (restaurantes, cafeterías, bares)', value: k('inc.base.8') },
  { number: 28, section: 'Base gravable', label: 'Venta de bienes gravados al 8 %', value: zero, note: notCalc },
  { number: 29, section: 'Base gravable', label: 'Importación de bienes gravados al 8 %', value: zero, note: notCalc },
  { number: 30, section: 'Base gravable', label: 'Venta de bienes gravados al 16 %', value: zero, note: notCalc },
  { number: 31, section: 'Base gravable', label: 'Importación de bienes gravados al 16 %', value: zero, note: notCalc },
  { number: 32, section: 'Base gravable', label: 'Cannabis', value: zero, note: notCalc },
  { number: 33, section: 'Impuesto generado', label: 'Servicios al 4 %', value: zero, note: notCalc },
  { number: 34, section: 'Impuesto generado', label: 'Servicios al 8 % (restaurantes, cafeterías, bares)', value: k('inc.impuesto.8') },
  { number: 35, section: 'Impuesto generado', label: 'Venta de bienes al 8 %', value: zero, note: notCalc },
  { number: 36, section: 'Impuesto generado', label: 'Importación de bienes al 8 %', value: zero, note: notCalc },
  { number: 37, section: 'Impuesto generado', label: 'Venta de bienes al 16 %', value: zero, note: notCalc },
  { number: 38, section: 'Impuesto generado', label: 'Importación de bienes al 16 %', value: zero, note: notCalc },
  { number: 39, section: 'Impuesto generado', label: 'Cannabis', value: zero, note: notCalc },
  { number: 40, section: 'Bolsas plásticas — cantidad', label: 'Tarifa plena (100 %)', value: { key: 'bolsas.cantidad.plena', noRound: true } },
  { number: 41, section: 'Bolsas plásticas — cantidad', label: 'Nivel 1 (0 %)', value: { key: 'bolsas.cantidad.n1', noRound: true } },
  { number: 42, section: 'Bolsas plásticas — cantidad', label: 'Nivel 2 (25 %)', value: { key: 'bolsas.cantidad.n2', noRound: true } },
  { number: 43, section: 'Bolsas plásticas — cantidad', label: 'Nivel 3 (50 %)', value: { key: 'bolsas.cantidad.n3', noRound: true } },
  { number: 44, section: 'Bolsas plásticas — cantidad', label: 'Nivel 4 (75 %)', value: { key: 'bolsas.cantidad.n4', noRound: true } },
  { number: 45, section: 'Bolsas plásticas — impuesto', label: 'Tarifa plena', value: k('bolsas.impuesto.plena') },
  { number: 46, section: 'Bolsas plásticas — impuesto', label: 'Nivel 1', value: k('bolsas.impuesto.n1') },
  { number: 47, section: 'Bolsas plásticas — impuesto', label: 'Nivel 2', value: k('bolsas.impuesto.n2') },
  { number: 48, section: 'Bolsas plásticas — impuesto', label: 'Nivel 3', value: k('bolsas.impuesto.n3') },
  { number: 49, section: 'Bolsas plásticas — impuesto', label: 'Nivel 4', value: k('bolsas.impuesto.n4') },
  { number: 50, section: 'Liquidación privada', label: 'Saldo a pagar por impuesto', value: { sum: [33, 34, 35, 36, 37, 38, 39, 45, 46, 47, 48, 49] }, note: 'Suma de los impuestos (casillas 33 a 39 y 45 a 49; las casillas 40 a 44 son cantidades de bolsas).' },
  { number: 51, section: 'Liquidación privada', label: 'Sanciones', value: zero, note: 'Solo si hay sanción (mínimo 10 UVT): la calcula tu contador.' },
  { number: 52, section: 'Liquidación privada', label: 'Total saldo a pagar', value: { sum: [50, 51] } },
];

const GENERIC_DIAN = 'Diseño GENÉRICO de VendeYa con los conceptos del recibo: los anexos oficiales del formulario no se pudieron leer. Pasa los valores al servicio de la DIAN con tu contador.';

const F2593: FormCasilla[] = [
  { number: 10, section: 'Ingresos', label: 'Ingresos brutos del bimestre', value: k('simple.ingresos') },
  { number: 20, section: 'Anticipo', label: 'Impuesto SIMPLE del bimestre (tarifa consolidada × ingresos)', value: k('simple.impuesto') },
  { number: 21, section: 'Anticipo', label: 'Componente ICA consolidado (municipios)', value: k('simple.ica'), verified: false, note: 'Integrado en la tarifa consolidada (arts. 907 y 908 E.T.): se informa por municipio en el anexo.' },
  { number: 22, section: 'Anticipo', label: 'Componente nacional', value: { sum: [20], minus: [21], floor0: true }, verified: false },
  { number: 23, section: 'Anticipo', label: 'Impuesto al consumo (8 %, expendio de comidas y bebidas)', value: k('simple.inc') },
  { number: 30, section: 'Total', label: 'Total anticipo a pagar (formulario 490)', value: { sum: [20, 23] } },
];

const F260: FormCasilla[] = [
  { number: 10, section: 'Ingresos', label: 'Ingresos brutos del año', value: k('simple.ingresos') },
  { number: 20, section: 'Liquidación', label: 'Impuesto SIMPLE del año (tarifa anual consolidada)', value: k('simple.impuesto') },
  { number: 21, section: 'Liquidación', label: 'Impuesto al consumo del año (8 %)', value: k('simple.inc') },
  { number: 22, section: 'Liquidación', label: 'Total impuesto', value: { sum: [20, 21] } },
  { number: 30, section: 'Liquidación', label: 'Menos anticipos pagados en el año (recibos 2593)', value: k('simple.anticipos') },
  { number: 40, section: 'Resultado', label: 'Saldo a pagar', value: { sum: [22], minus: [30], floor0: true } },
  { number: 41, section: 'Resultado', label: 'Saldo a favor', value: { sum: [30], minus: [22], floor0: true } },
];

export const TAX_FORM_DEFAULTS_B: TaxFormDefinition[] = [
  { form: '310', version: '2019', validFrom: '2019-01', name: 'Declaración del impuesto nacional al consumo (formulario 310)', source: F310_SRC, verified: true, rounding: 1000, notes: 'Casilla 50: VendeYa suma los impuestos (33–39 y 45–49), no las cantidades de bolsas (40–44).', casillas: F310 },
  { form: '2593', version: '2024', validFrom: '2024-01', name: 'Recibo electrónico del SIMPLE — anticipo bimestral (formulario 2593)', source: 'Res. DIAN 000081 de 30-abr-2024 (compilada en los arts. 1.2.2.37-1.2.2.38 de la Res. DIAN 000227 de 2025); pago con el formulario 490', verified: false, rounding: 1000, notes: GENERIC_DIAN, casillas: F2593 },
  { form: '260', version: '2024', validFrom: '2024-01', name: 'Declaración anual consolidada del SIMPLE (formulario 260)', source: 'Res. DIAN 000187 de 25-oct-2024 art. 1 (compilada en el art. 1.2.2.16 de la Res. DIAN 000227 de 2025)', verified: false, rounding: 1000, notes: GENERIC_DIAN, casillas: F260 },
];

/** Cuentas de la parte B (en la semilla del PUC; documentadas en docs/impuestos.md). */
export const TAX_ACCOUNTS_B = {
  icaExpense: '51150501',
  avisosExpense: '51150502',
  bomberilExpense: '51150503',
  icaPayable: '24120501',
  avisosPayable: '24120502',
  bomberilPayable: '24120503',
  reteIcaSuffered: '13551801',
  reteIcaPracticed: '23680101',
  icaFavor: '13552002',
  incPayable: '24950501',
  bagsPayable: '24950502',
  simpleAdvance: '13559501',
  simpleExpense: '54050501',
  simplePayable: '24040501',
} as const;
