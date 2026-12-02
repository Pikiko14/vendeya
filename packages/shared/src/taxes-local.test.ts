import { describe, expect, it } from 'vitest';
import {
  computeIca,
  computeSimpleAnnual,
  computeSimpleAnticipo,
  icaRateFor,
  incResponsibility,
  municipalDueDate,
  municipalTaxConfigSchema,
  normalizeCity,
  plasticBagTax,
  reteIcaRuleCheck,
  simpleAnticipoExempt,
  simpleRateFor,
  suggestIcaRegime,
  taxNationalConfigSchema,
} from './taxes-local';
import { MUNICIPAL_TAX_DEFAULTS, TAX_FORM_DEFAULTS_B, TAX_NATIONAL_DEFAULTS } from './tax-defaults-b';
import { fillForm, parseTaxPeriod, previousTaxPeriod, taxCalendarEntrySchema, taxFormDefinitionSchema, taxPeriodFor, taxPeriodsOfYear } from './taxes';

const city = (code: string, year: number) => MUNICIPAL_TAX_DEFAULTS.find((c) => c.cityCode === code && c.year === year)!;
const nat = (year: number) => TAX_NATIONAL_DEFAULTS.find((n) => n.year === year)!;

describe('Impuestos parte B — periodos', () => {
  it('periodo anual AAAA', () => {
    expect(parseTaxPeriod('2026')).toMatchObject({ kind: 'YEAR', code: 'A', from: '2026-01-01', to: '2026-12-31', toExclusive: '2027-01-01', label: 'año 2026' });
    expect(previousTaxPeriod('2026')).toBe('2025');
    expect(taxPeriodFor('SIMPLE_ANUAL', '2026-07-10')).toBe('2026');
    expect(taxPeriodFor('INC', '2026-07-10')).toBe('2026-B4');
    expect(taxPeriodFor('ICA', '2026-07-10', 'ANUAL')).toBe('2026');
    expect(taxPeriodsOfYear('RETEICA', 2026, 'MENSUAL')).toHaveLength(12);
    expect(taxPeriodsOfYear('SIMPLE_ANTICIPO', 2026)).toEqual(['2026-B1', '2026-B2', '2026-B3', '2026-B4', '2026-B5', '2026-B6']);
  });
});

describe('ICA', () => {
  const bog = city('11001', 2026);
  it('Bogotá: transición del Acuerdo 1084 por vigencia y periodicidad; código CIIU más largo primero; residual', () => {
    expect(icaRateFor(bog.ica, '4771', '2026-09', 'BIMESTRAL')).toMatchObject({ perMil: 11.04, residual: false });
    expect(icaRateFor(bog.ica, '4771', '2026-11', 'BIMESTRAL')).toMatchObject({ perMil: 11 });
    expect(icaRateFor(bog.ica, '4771', '2026-01', 'ANUAL')).toMatchObject({ perMil: 11.04 });
    expect(icaRateFor(bog.ica, '47111', '2026-11', 'BIMESTRAL')).toMatchObject({ perMil: 4, code: '47111' });
    expect(icaRateFor(bog.ica, '5611', '2026-11', 'BIMESTRAL')).toMatchObject({ perMil: 12 });
    expect(icaRateFor(bog.ica, '9999', '2026-11', 'BIMESTRAL')).toMatchObject({ residual: true, perMil: 10 });
    expect(icaRateFor(city('11001', 2027).ica, '4771', '2027-01', 'ANUAL')).toMatchObject({ perMil: 11 });
    expect(icaRateFor(city('08001', 2026).ica, '4771', '2026-01', 'ANUAL')).toBeNull();
  });

  it('liquidación con avisos y tableros, bomberil, retenciones y saldo a favor', () => {
    const r = computeIca({ lines: [{ base: 1_099_854, perMil: 11, avisos: true }], avisosPct: 15, bomberilPct: 1, retenciones: 4_140, previousBalance: 0 });
    expect(r).toEqual({ base: 1_099_854, ica: 12_098, avisos: 1_815, bomberil: 121, totalCargo: 14_034, retenciones: 4_140, previousBalance: 0, toPay: 9_894, saldoAFavor: 0 });
    const f = computeIca({ lines: [{ base: 100_000, perMil: 10, avisos: false }], avisosPct: 15, bomberilPct: null, retenciones: 2_000, previousBalance: 500 });
    expect(f).toMatchObject({ ica: 1_000, avisos: 0, toPay: 0, saldoAFavor: 1_500 });
    const casillas = fillForm(bog.forms.ica, { 'ica.ingresosBrutos': 1_099_854, 'ica.base': 1_099_854, 'ica.impuesto': 12_098, 'ica.avisos': 1_815, 'ica.bomberil': 121, 'ica.retenciones': 4_140 });
    expect(casillas.find((x) => x.number === 23)!.value).toBe(14_000);
    expect(casillas.find((x) => x.number === 40)!.value).toBe(10_000);
  });

  it('régimen y periodicidad sugeridos (Bogotá 391 UVT; Medellín simplificado; Bucaramanga cuota fija)', () => {
    expect(suggestIcaRegime(bog.ica, { personType: 'JURIDICA', establishmentsInCity: 1, prevYearIncome: 3_000_000_000, prevYearTax: 33_000_000, uvt: 49_799 })).toMatchObject({ regime: 'COMUN', periodicity: 'BIMESTRAL' });
    expect(suggestIcaRegime(bog.ica, { personType: 'JURIDICA', establishmentsInCity: 1, prevYearIncome: 100_000_000, prevYearTax: 1_104_000, uvt: 49_799 })).toMatchObject({ periodicity: 'ANUAL' });
    expect(suggestIcaRegime(city('05001', 2026).ica, { personType: 'NATURAL', establishmentsInCity: 1, prevYearIncome: 100_000_000, prevYearTax: null, uvt: 49_799 })).toMatchObject({ regime: 'SIMPLIFICADO', files: false });
    expect(suggestIcaRegime(city('05001', 2026).ica, { personType: 'JURIDICA', establishmentsInCity: 1, prevYearIncome: 100_000_000, prevYearTax: null, uvt: 49_799 })).toMatchObject({ regime: 'COMUN', periodicity: 'ANUAL', files: true });
    expect(suggestIcaRegime(city('68001', 2026).ica, { personType: 'NATURAL', establishmentsInCity: 1, prevYearIncome: 20_000_000, prevYearTax: null, uvt: 50_000 })).toMatchObject({ regime: 'PREFERENCIAL', fixedAnnual: 400_000 });
  });

  it('ReteICA: Medellín 1,8 ‰ fija; Bogotá tarifa de la actividad', () => {
    expect(reteIcaRuleCheck(city('05001', 2026).reteIca, 9.66, 'Medellín')).toMatchObject({ ok: false, suggestedPerMil: 1.8 });
    expect(reteIcaRuleCheck(city('05001', 2026).reteIca, 1.8, 'Medellín')).toMatchObject({ ok: true });
    expect(reteIcaRuleCheck(bog.reteIca, 9.66, 'Bogotá D.C.')).toMatchObject({ ok: true, suggestedPerMil: null });
  });

  it('calendario municipal: fecha única, por dígito y por rango de ingresos (Cali)', () => {
    expect(municipalDueDate(bog.calendar, 'ICA', 'B6', '900123457', { periodicity: 'BIMESTRAL' })).toMatchObject({ dueDate: '2027-02-12', verified: true });
    expect(municipalDueDate(bog.calendar, 'ICA', 'A', '900123457', { periodicity: 'ANUAL' })!.dueDate).toBe('2027-02-26');
    expect(municipalDueDate(city('05001', 2025).calendar, 'ICA', 'A', '900123457', { periodicity: 'ANUAL' })!.dueDate).toBe('2026-04-22');
    const cali = city('76001', 2025).calendar;
    expect(municipalDueDate(cali, 'ICA', 'A', '900123451', { periodicity: 'ANUAL', incomeUvt: 200_000 })!.dueDate).toBe('2026-03-02');
    expect(municipalDueDate(cali, 'ICA', 'A', '900123451', { periodicity: 'ANUAL', incomeUvt: 50_000 })!.dueDate).toBe('2026-04-06');
    expect(municipalDueDate(cali, 'ICA', 'A', '900123451', { periodicity: 'ANUAL', incomeUvt: 100 })!.dueDate).toBe('2026-05-04');
    expect(municipalDueDate(city('08001', 2026).calendar, 'ICA', 'A', '900123451')).toBeNull();
  });

  it('nombres de ciudad normalizados', () => {
    expect(normalizeCity('Bogotá D.C.')).toBe('bogota');
    expect(normalizeCity('  MEDELLÍN ')).toBe('medellin');
  });
});

describe('Impuesto al consumo y bolsas', () => {
  const uvt2025 = 49_799;
  it('umbral de 3.500 UVT para personas naturales con un local; jurídicas y franquicias', () => {
    const t = Math.round(3_500 * uvt2025);
    expect(incResponsibility({ personType: 'NATURAL', prevYearIncome: t - 1, uvtPrevYear: uvt2025, thresholdUvt: 3_500, establishments: 1, franchise: false })).toMatchObject({ responsible: false, thresholdPesos: 174_296_500 });
    expect(incResponsibility({ personType: 'NATURAL', prevYearIncome: t, uvtPrevYear: uvt2025, thresholdUvt: 3_500, establishments: 1, franchise: false }).responsible).toBe(true);
    expect(incResponsibility({ personType: 'NATURAL', prevYearIncome: 1, uvtPrevYear: uvt2025, thresholdUvt: 3_500, establishments: 2, franchise: false }).responsible).toBe(true);
    expect(incResponsibility({ personType: 'JURIDICA', prevYearIncome: 1, uvtPrevYear: uvt2025, thresholdUvt: 3_500, establishments: 1, franchise: false }).responsible).toBe(true);
    expect(incResponsibility({ personType: 'JURIDICA', prevYearIncome: 1, uvtPrevYear: uvt2025, thresholdUvt: 3_500, establishments: 1, franchise: true }).responsible).toBe(false);
  });

  it('bolsas: cantidad × tarifa del año × nivel', () => {
    expect(nat(2026).plasticBag).toMatchObject({ rate: 73, verified: true });
    expect(nat(2025).plasticBag).toMatchObject({ rate: 70, verified: false });
    expect(plasticBagTax(20, 73)).toBe(1_460);
    expect(plasticBagTax(10, 73, 50)).toBe(365);
    expect(plasticBagTax(-3, 73)).toBe(0);
  });

  it('formulario 310: cantidades de bolsas sin redondeo y saldo a pagar sin sumarlas', () => {
    const f310 = TAX_FORM_DEFAULTS_B.find((f) => f.form === '310')!;
    const c = fillForm(f310, { 'inc.base.8': 20_000, 'inc.impuesto.8': 1_600, 'bolsas.cantidad.plena': 20, 'bolsas.impuesto.plena': 1_460 });
    const v = (n: number) => c.find((x) => x.number === n)!.value;
    expect([v(27), v(34), v(40), v(45), v(50), v(52)]).toEqual([20_000, 2_000, 20, 1_000, 3_000, 3_000]);
  });
});

describe('Régimen SIMPLE', () => {
  const s = nat(2026).simple;
  it('tarifas por grupo y rango (anticipo bimestral y anual)', () => {
    expect(simpleRateFor(s.anticipo, '3', 19)).toMatchObject({ ratePct: 3.1 });
    expect(simpleRateFor(s.anticipo, '3', 1_000)).toMatchObject({ ratePct: 3.4 });
    expect(simpleRateFor(s.anticipo, '1', 4_999.99)).toMatchObject({ ratePct: 4.4 });
    expect(simpleRateFor(s.anticipo, '3P', 10)).toMatchObject({ ratePct: 5.9, verified: false });
    expect(simpleRateFor(s.annual, '2', 30_000)).toMatchObject({ ratePct: 4.5 });
    expect(simpleRateFor(s.annual, '2', 100_000)).toBeNull();
  });

  it('anticipo con INC (8 %) e ICA consolidado integrado', () => {
    const r = computeSimpleAnticipo({ income: 1_000_000, uvt: 52_374, group: '3', table: s.anticipo, inc: 8_000, icaByCity: [{ cityCode: '11001', name: 'Bogotá D.C.', income: 1_000_000, perMil: 12 }] });
    expect(r).toMatchObject({ simple: 31_000, icaTotal: 12_000, national: 19_000, inc: 8_000, total: 39_000 });
    const sinIca = computeSimpleAnticipo({ income: 1_000_000, uvt: 52_374, group: '3', table: s.anticipo, inc: 0, icaByCity: [{ cityCode: '05001', name: 'Medellín', income: 1_000_000, perMil: null }] });
    expect(sinIca.warnings.join(' ')).toMatch(/ICA consolidado/);
    expect(computeSimpleAnnual({ income: 1_000_000, uvt: 52_374, group: '3', table: s.annual, inc: 8_000, anticipos: 50_000 })).toMatchObject({ total: 39_000, toPay: 0, saldoAFavor: 11_000 });
  });

  it('exoneración de anticipos hasta 3.500 UVT (personas naturales)', () => {
    expect(simpleAnticipoExempt({ personType: 'NATURAL', prevYearIncome: 174_296_500, uvtPrevYear: 49_799, exemptUpToUvt: 3_500 })).toBe(true);
    expect(simpleAnticipoExempt({ personType: 'NATURAL', prevYearIncome: 174_296_501, uvtPrevYear: 49_799, exemptUpToUvt: 3_500 })).toBe(false);
    expect(simpleAnticipoExempt({ personType: 'JURIDICA', prevYearIncome: 1, uvtPrevYear: 49_799, exemptUpToUvt: 3_500 })).toBe(false);
  });
});

describe('Semillas de la parte B', () => {
  it('cada ciudad y año pasa el esquema de la plataforma; Barranquilla sin investigar', () => {
    for (const c of MUNICIPAL_TAX_DEFAULTS) {
      const { cityCode: _c, year: _y, ...body } = c;
      expect(() => municipalTaxConfigSchema.parse(body)).not.toThrow();
    }
    expect(city('08001', 2026)).toMatchObject({ researched: false, verified: false, calendar: [], reteIca: null });
    expect(city('08001', 2026).ica.activities).toEqual([]);
  });

  it('parámetros nacionales y formularios válidos', () => {
    for (const n of TAX_NATIONAL_DEFAULTS) {
      const { year: _y, ...body } = n;
      expect(() => taxNationalConfigSchema.parse(body)).not.toThrow();
      for (const e of n.calendar) expect(() => taxCalendarEntrySchema.parse(e)).not.toThrow();
    }
    for (const f of TAX_FORM_DEFAULTS_B) {
      const { form: _f, version: _v, ...def } = f;
      expect(() => taxFormDefinitionSchema.parse(def)).not.toThrow();
    }
  });
});
