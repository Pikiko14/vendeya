import { describe, expect, it } from 'vitest';
import { TAX_FORM_DEFAULTS, TAX_YEAR_DEFAULTS } from './tax-defaults';
import {
  alertThresholdFor,
  certificateRange,
  computeIvaTotals,
  daysBetween,
  distributeExact,
  dueDateFor,
  fillForm,
  formForPeriod,
  inferIvaRate,
  ivaSupportStatus,
  nitLastDigits,
  parseTaxPeriod,
  previousTaxPeriod,
  reteIvaWindow,
  roundToMultiple,
  suggestIvaPeriodicity,
  taxFormDefinitionSchema,
  taxPeriodFor,
  taxPeriodsOfYear,
  taxYearConfigSchema,
} from './taxes';

describe('periodos de impuestos', () => {
  it('bimestres, cuatrimestres y meses con sus fechas', () => {
    expect(parseTaxPeriod('2026-B6')).toMatchObject({ kind: 'BIMESTER', code: 'B6', from: '2026-11-01', to: '2026-12-31', toExclusive: '2027-01-01', months: ['2026-11', '2026-12'], label: 'noviembre-diciembre de 2026' });
    expect(parseTaxPeriod('2026-C1')).toMatchObject({ from: '2026-01-01', to: '2026-04-30', toExclusive: '2026-05-01' });
    expect(parseTaxPeriod('2026-02')).toMatchObject({ kind: 'MONTH', to: '2026-02-28', label: 'febrero de 2026' });
    expect(parseTaxPeriod('2024-02')!.to).toBe('2024-02-29');
    expect(parseTaxPeriod('2026-B7')).toBeNull();
    expect(parseTaxPeriod('2026-13')).toBeNull();
    expect(taxPeriodFor('IVA', '2026-12-02', 'BIMESTRAL')).toBe('2026-B6');
    expect(taxPeriodFor('IVA', '2026-05-31', 'CUATRIMESTRAL')).toBe('2026-C2');
    expect(taxPeriodFor('RETENCION', '2026-12-02')).toBe('2026-12');
    expect(previousTaxPeriod('2026-B1')).toBe('2025-B6');
    expect(previousTaxPeriod('2026-C1')).toBe('2025-C3');
    expect(previousTaxPeriod('2026-01')).toBe('2025-12');
    expect(taxPeriodsOfYear('IVA', 2026, 'CUATRIMESTRAL')).toEqual(['2026-C1', '2026-C2', '2026-C3']);
    expect(taxPeriodsOfYear('RETENCION', 2026)).toHaveLength(12);
    expect(daysBetween('2026-12-31', '2027-01-13')).toBe(13);
  });

  it('ventana de la ReteIVA sufrida: el periodo y los dos anteriores', () => {
    expect(reteIvaWindow('2026-B1')).toEqual(['2025-B5', '2025-B6', '2026-B1']);
  });
});

describe('periodicidad del IVA (art. 600 E.T.)', () => {
  it('umbral en UVT del año anterior como dato', () => {
    const base = { uvtPrevYear: 49_799, thresholdUvt: 92_000 };
    expect(suggestIvaPeriodicity({ ...base, grossIncomePrevYear: 4_581_508_000 })).toMatchObject({ periodicity: 'BIMESTRAL', thresholdPesos: 4_581_508_000 });
    expect(suggestIvaPeriodicity({ ...base, grossIncomePrevYear: 4_581_507_999 }).periodicity).toBe('CUATRIMESTRAL');
    expect(suggestIvaPeriodicity({ ...base, grossIncomePrevYear: 0, granContribuyente: true }).periodicity).toBe('BIMESTRAL');
  });
});

describe('calendario tributario', () => {
  const y2026 = TAX_YEAR_DEFAULTS.find((y) => y.year === 2026)!;
  it('las semillas son válidas y completas', () => {
    for (const { year: _y, ...y } of TAX_YEAR_DEFAULTS) expect(taxYearConfigSchema.safeParse(y).success).toBe(true);
    expect(y2026.calendar.filter((e) => e.obligation === 'RETENCION')).toHaveLength(12);
    expect(y2026.calendar.filter((e) => e.obligation === 'IVA_BIMESTRAL')).toHaveLength(6);
    expect(y2026.calendar.filter((e) => e.obligation === 'IVA_CUATRIMESTRAL')).toHaveLength(3);
  });
  it('fecha por último dígito del NIT (sin DV)', () => {
    expect(nitLastDigits('900123457', 1)).toBe('7');
    expect(nitLastDigits('900.123.450', 2)).toBe('50');
    expect(dueDateFor(y2026, 'IVA_BIMESTRAL', '2026-B6', '900123457')).toMatchObject({ dueDate: '2027-01-21', verified: true, digits: '7' });
    expect(dueDateFor(y2026, 'IVA_BIMESTRAL', '2026-B6', '900123450')!.dueDate).toBe('2027-01-26');
    expect(dueDateFor(y2026, 'RETENCION', '2026-06', '800111221')!.dueDate).toBe('2026-07-09');
    expect(dueDateFor(y2026, 'IVA_CUATRIMESTRAL', '2026-C3', '800111222')!.dueDate).toBe('2027-01-14');
    expect(dueDateFor(null, 'RETENCION', '2026-06', '1')).toBeNull();
  });
  it('la fecha de un gran contribuyente usa su tabla si existe', () => {
    const cfg = { calendar: [...y2026.calendar, { obligation: 'RETENCION' as const, period: '06', taxpayerClass: 'GRAN_CONTRIBUYENTE' as const, digits: 1 as const, dueDates: Object.fromEntries('0123456789'.split('').map((d) => [d, '2026-07-01'])), verified: false }] };
    expect(dueDateFor(cfg, 'RETENCION', '2026-06', '8001', true)!.dueDate).toBe('2026-07-01');
    expect(dueDateFor(cfg, 'RETENCION', '2026-06', '8001', false)!.dueDate).toBe('2026-07-09');
  });
  it('umbral de aviso: 10, 5 y 1 días', () => {
    const t = [10, 5, 1];
    expect(alertThresholdFor(11, t)).toBeNull();
    expect(alertThresholdFor(10, t)).toBe(10);
    expect(alertThresholdFor(6, t)).toBe(10);
    expect(alertThresholdFor(5, t)).toBe(5);
    expect(alertThresholdFor(2, t)).toBe(5);
    expect(alertThresholdFor(1, t)).toBe(1);
    expect(alertThresholdFor(0, t)).toBe(1);
    expect(alertThresholdFor(-1, t)).toBeNull();
  });
});

describe('liquidación del IVA', () => {
  it('saldo a pagar y a favor', () => {
    const r = computeIvaTotals({ generated: 1_000_000, purchaseReturns: 10_000, deductible: 600_000, salesReturns: 50_000, reteIvaSuffered: 30_000, previousBalance: 100_000 });
    expect(r).toMatchObject({ totalGenerated: 1_010_000, totalDeductible: 650_000, periodNet: 360_000, toPay: 230_000, saldoAFavor: 0 });
    const f = computeIvaTotals({ generated: 100_000, purchaseReturns: 0, deductible: 380_000, salesReturns: 0, reteIvaSuffered: 0, previousBalance: 0 });
    expect(f).toMatchObject({ toPay: 0, saldoAFavor: 280_000 });
  });
  it('soporte válido: NIT + número/CUFE, documento soporte o caja menor con foto', () => {
    expect(ivaSupportStatus({ source: 'PURCHASE', supplierDocType: 'NIT', supplierDocNumber: '900123456', invoiceNumber: 'FE-1' }).valid).toBe(true);
    expect(ivaSupportStatus({ source: 'PURCHASE', supplierDocType: 'NIT', supplierDocNumber: '900123456', cufe: 'abc' }).valid).toBe(true);
    expect(ivaSupportStatus({ source: 'PURCHASE', supplierDocType: 'NIT', supplierDocNumber: '900123456' })).toMatchObject({ valid: false, reason: expect.stringMatching(/número de factura/) });
    expect(ivaSupportStatus({ source: 'PURCHASE', supplierDocType: 'CC', supplierDocNumber: '222222222222', invoiceNumber: '1' })).toMatchObject({ valid: false, reason: expect.stringMatching(/terceros varios/) });
    expect(ivaSupportStatus({ source: 'PURCHASE', supplierDocType: 'CC', supplierDocNumber: '1020304050', invoiceNumber: '1' }).valid).toBe(false);
    expect(ivaSupportStatus({ source: 'PURCHASE', supplierDocType: 'CC', supplierDocNumber: '1020304050', supportDocumentAccepted: true }).valid).toBe(true);
    expect(ivaSupportStatus({ source: 'PETTY_CASH', supplierDocType: 'NIT', supplierDocNumber: '900123456', attachments: 1 }).valid).toBe(true);
    expect(ivaSupportStatus({ source: 'PETTY_CASH', supplierDocType: 'NIT', supplierDocNumber: '900123456', attachments: 0 }).valid).toBe(false);
  });
  it('tarifa inferida y reparto exacto con signo', () => {
    expect(inferIvaRate(10_000, 1_900)).toBe(19);
    expect(inferIvaRate(200_000, 10_000)).toBe(5);
    expect(inferIvaRate(0, 0)).toBeNull();
    expect(distributeExact(101, [1, 1])).toEqual([51, 50]);
    expect(distributeExact(-101, [1, 1])).toEqual([-51, -50]);
    expect(distributeExact(10, [0, 0])).toEqual([10, 0]);
  });
});

describe('formularios como datos', () => {
  it('semillas válidas; versión vigente por periodo', () => {
    for (const { form: _f, version: _v, ...f } of TAX_FORM_DEFAULTS) expect(taxFormDefinitionSchema.safeParse(f).success).toBe(true);
    expect(formForPeriod(TAX_FORM_DEFAULTS, '350', '2026-11')!.version).toBe('2024');
    expect(formForPeriod(TAX_FORM_DEFAULTS, '350', '2024-07')).toBeNull();
    expect(formForPeriod(TAX_FORM_DEFAULTS, '300', '2026-11')!.version).toBe('2020');
  });
  it('formulario 300: redondeo a miles y fórmulas de saldo', () => {
    const f300 = TAX_FORM_DEFAULTS.find((f) => f.form === '300')!;
    const v = fillForm(f300, {
      'ingresos.gravados.19': 1_010_000,
      'ingresos.gravados.5': 200_000,
      'ingresos.devoluciones': 100_000,
      'iva.generado.19': 191_900,
      'iva.generado.5': 10_000,
      'iva.descontable.bienes.19': 76_000,
      'iva.devolucionesVentas': 19_000,
      'iva.retencionesSufridas': 28_500,
      'iva.saldoFavorAnterior': 10_000,
    });
    const c = (n: number) => v.find((x) => x.number === n)!.value;
    expect(c(28)).toBe(1_010_000);
    expect(c(41)).toBe(1_210_000);
    expect(c(43)).toBe(1_110_000);
    expect(c(59)).toBe(192_000);
    expect(c(67)).toBe(202_000);
    expect(c(81)).toBe(95_000);
    expect(c(82)).toBe(107_000);
    expect(c(85)).toBe(29_000);
    expect(c(88)).toBe(68_000);
    expect(c(89)).toBe(0);
    expect(c(93)).toBe(0);
  });
  it('formulario 350: retención por concepto y ReteIVA', () => {
    const f350 = TAX_FORM_DEFAULTS.find((f) => f.form === '350')!;
    const v = fillForm(f350, { 'rf.COMPRAS.base': 2_500_000, 'rf.COMPRAS.valor': 62_500, 'rf.SERVICIOS.base': 400_000, 'rf.SERVICIOS.valor': 16_000, 'rf.RESTAURANTES.valor': 3_500, 'reteiva.responsables.valor': 57_000, 'rf.anuladas': 2_400 });
    const c = (n: number) => v.find((x) => x.number === n)!.value;
    expect(c(36)).toBe(2_500_000);
    expect(c(61)).toBe(63_000);
    expect(c(56)).toBe(20_000);
    expect(c(77)).toBe(2_000);
    expect(c(78)).toBe(81_000);
    expect(c(82)).toBe(57_000);
    expect(c(87)).toBe(138_000);
  });
  it('rechaza referencias circulares y casillas inexistentes', () => {
    const bad = { validFrom: '2026-01', name: 'X', source: 'x', verified: false, rounding: 1, casillas: [{ number: 1, label: 'a', section: 's', value: { sum: [2] } }, { number: 2, label: 'b', section: 's', value: { sum: [1] } }] };
    expect(taxFormDefinitionSchema.safeParse(bad).success).toBe(false);
    expect(taxFormDefinitionSchema.safeParse({ ...bad, casillas: [{ number: 1, label: 'a', section: 's', value: { sum: [9] } }] }).success).toBe(false);
    expect(roundToMultiple(1_500, 1000)).toBe(2_000);
    expect(roundToMultiple(-1_500, 1000)).toBe(-2_000);
    expect(roundToMultiple(1_499, 1000)).toBe(1_000);
  });
  it('periodo de los certificados', () => {
    expect(certificateRange('2026')).toMatchObject({ from: '2026-01-01', toExclusive: '2027-01-01' });
    expect(certificateRange('2026-B6')).toMatchObject({ from: '2026-11-01', toExclusive: '2027-01-01' });
    expect(certificateRange('2026-C1')).toBeNull();
  });
});
