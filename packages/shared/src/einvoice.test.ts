import { describe, expect, it } from 'vitest';
import { computeInvoice, fiscalPartySchema, nitCheckDigit, numberingResolutionSchema, taxCodeFromRate } from './index';

describe('NIT: dígito de verificación (módulo 11 DIAN)', () => {
  it('coincide con NIT públicos conocidos', () => {
    expect(nitCheckDigit('800197268')).toBe(4); // DIAN
    expect(nitCheckDigit('899999068')).toBe(1); // Ecopetrol
    expect(nitCheckDigit('860034313')).toBe(7); // Davivienda
  });
  it('ignora separadores y rechaza basura', () => {
    expect(nitCheckDigit('800.197.268')).toBe(4);
    expect(() => nitCheckDigit('')).toThrow();
  });
  it('la validación del tercero exige que el DV coincida', () => {
    const base = { personType: 'JURIDICA', idType: 'NIT', idNumber: '800197268', name: 'DIAN', email: 'a@b.co' } as const;
    expect(fiscalPartySchema.safeParse({ ...base, dv: 4 }).success).toBe(true);
    expect(fiscalPartySchema.safeParse({ ...base, dv: 5 }).success).toBe(false);
    expect(fiscalPartySchema.safeParse({ ...base, idNumber: '800197268-4' }).success).toBe(false);
    expect(fiscalPartySchema.safeParse({ ...base, name: '<script>x</script>' }).success).toBe(false);
  });
});

describe('cálculo de impuestos (precios con impuesto incluido, centavos enteros)', () => {
  it('IVA 19 %: base + IVA = bruto exacto', () => {
    const r = computeInvoice([{ description: 'Camiseta', quantity: 1, unitPriceGross: 11_900_000, taxCode: 'IVA_19' }]);
    expect(r.lines[0]).toMatchObject({ base: 10_000_000, tax: 1_900_000, gross: 11_900_000 });
    expect(r.ivaTotal).toBe(1_900_000);
    expect(r.payable).toBe(11_900_000);
  });
  it('INC 8 % (restaurantes) va separado del IVA', () => {
    const r = computeInvoice([{ description: 'Bandeja paisa', quantity: 2, unitPriceGross: 3_240_000, taxCode: 'INC_8' }]);
    expect(r.incTotal).toBe(480_000);
    expect(r.ivaTotal).toBe(0);
    expect(r.taxSubtotals).toEqual([{ scheme: 'INC', schemeCode: '04', rate: 8, base: 6_000_000, tax: 480_000 }]);
  });
  it('redondeo mitad hacia arriba por línea y totales = suma de líneas', () => {
    const r = computeInvoice([
      { description: 'A', quantity: 3, unitPriceGross: 1_000, taxCode: 'IVA_19' }, // 3000 → base 2521,0084 → 2521
      { description: 'B', quantity: 1, unitPriceGross: 1_050, taxCode: 'IVA_5' }, // 1050 → 1000
      { description: 'C', quantity: 7, unitPriceGross: 333, taxCode: 'EXCLUIDO' },
      { description: 'D', quantity: 1, unitPriceGross: 999, taxCode: 'IVA_0' },
    ]);
    expect(r.lines.map((l) => [l.base, l.tax])).toEqual([[2521, 479], [1000, 50], [2331, 0], [999, 0]]);
    expect(r.payable).toBe(3000 + 1050 + 2331 + 999);
    expect(r.lineExtension + r.taxTotal).toBe(r.payable);
    // Excluido no genera línea de IVA; exento sí (tarifa 0).
    expect(r.taxSubtotals.map((t) => `${t.scheme}${t.rate}`)).toEqual(['IVA19', 'IVA5', 'IVA0']);
    expect(r.taxExclusive).toBe(2521 + 1000 + 999);
  });
  it('descuentos por línea y validaciones', () => {
    const r = computeInvoice([{ description: 'X', quantity: 2, unitPriceGross: 11_900, discountGross: 1_900, taxCode: 'IVA_19' }]);
    expect(r.lines[0]).toMatchObject({ gross: 21_900, base: 18_403, tax: 3_497 });
    expect(() => computeInvoice([])).toThrow();
    expect(() => computeInvoice([{ description: 'X', quantity: 0, unitPriceGross: 1, taxCode: 'IVA_19' }])).toThrow();
    expect(() => computeInvoice([{ description: 'X', quantity: 1, unitPriceGross: 1.5, taxCode: 'IVA_19' }])).toThrow();
    expect(() => computeInvoice([{ description: 'X', quantity: 1, unitPriceGross: 100, discountGross: 200, taxCode: 'IVA_19' }])).toThrow();
  });
  it('es determinístico: mismo resultado en cualquier orden de ejecución', () => {
    const input = [{ description: 'A', quantity: 13, unitPriceGross: 12_345, taxCode: 'IVA_19' as const }];
    expect(JSON.stringify(computeInvoice(input))).toBe(JSON.stringify(computeInvoice(input)));
  });
});

describe('retenciones (informativas, con base mínima en UVT del año)', () => {
  const params = { uvt: 50_000, retefuenteBaseUvt: 27, reteivaBaseUvt: 27 };
  it('aplican sobre la base cuando superan el mínimo', () => {
    // 27 UVT = 1.350.000 pesos; venta de 2.380.000 con IVA → base 2.000.000.
    const r = computeInvoice([{ description: 'Mercancía', quantity: 1, unitPriceGross: 238_000_000, taxCode: 'IVA_19' }], {
      params,
      retentions: { retefuenteBp: 250, reteivaBp: 1500, reteicaPerMilThousandths: 9660 },
    });
    expect(r.withholdings.map((w) => [w.scheme, w.amount])).toEqual([
      ['RETEFUENTE', 5_000_000], // 2,5 % de 2.000.000
      ['RETEIVA', 5_700_000], // 15 % de 380.000
      ['RETEICA', 1_932_000], // 9,66 ‰ de 2.000.000
    ]);
    expect(r.payable).toBe(238_000_000);
    expect(r.netAfterWithholdings).toBe(238_000_000 - 12_632_000);
  });
  it('no aplican por debajo de la base mínima', () => {
    const r = computeInvoice([{ description: 'Poco', quantity: 1, unitPriceGross: 11_900_000, taxCode: 'IVA_19' }], { params, retentions: { retefuenteBp: 250, reteivaBp: 1500 } });
    expect(r.withholdings).toEqual([]);
  });
});

describe('resoluciones y tarifas', () => {
  it('valida rango, vigencia y clave técnica', () => {
    const ok = { documentType: 'INVOICE', resolutionNumber: '18760000001', prefix: 'SETP', rangeFrom: 990000000, rangeTo: 995000000, validFrom: '2026-01-01', validTo: '2027-01-01', technicalKey: 'fc8eac422eba16e22ffd8c6f94b3f40a6e38162c' } as const;
    expect(numberingResolutionSchema.safeParse(ok).success).toBe(true);
    expect(numberingResolutionSchema.safeParse({ ...ok, rangeTo: 1 }).success).toBe(false);
    expect(numberingResolutionSchema.safeParse({ ...ok, technicalKey: undefined }).success).toBe(false);
    expect(numberingResolutionSchema.safeParse({ ...ok, prefix: 'fe-1' }).success).toBe(false);
  });
  it('tarifa histórica del producto → código tributario', () => {
    expect(taxCodeFromRate(19)).toBe('IVA_19');
    expect(taxCodeFromRate(5)).toBe('IVA_5');
    expect(taxCodeFromRate(0)).toBe('EXCLUIDO');
    expect(taxCodeFromRate(8, true)).toBe('INC_8');
    expect(taxCodeFromRate(8)).toBe('INC_8');
  });
});
