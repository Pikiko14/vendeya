import { describe, expect, it } from 'vitest';
import {
  ACCOUNTING_EVENTS,
  ACCOUNTING_EVENT_KEYS,
  PUC_SEED,
  accountLevel,
  agingBucket,
  computePurchaseLine,
  EXPENSE_CATEGORIES,
  proportional,
  purchaseInvoiceSchema,
  purchaseTotals,
  reteIcaAmount,
  retefuenteConceptsFor,
  suggestSupportDocument,
  suggestWithholdings,
  WITHHOLDING_CONCEPTS,
  withholdingAmount,
} from './index';

const params = { uvt: 49_799, reteivaRate: 15, concepts: retefuenteConceptsFor(2025) };
const agent = { withholdingAgent: true, reteIvaAgent: true, reteIcaPerMil: 0 };

describe('compras: retenciones con enteros', () => {
  it('retención = base × tarifa con redondeo al peso (mitad hacia arriba)', () => {
    expect(withholdingAmount(1_000_000, 2.5)).toBe(25_000);
    expect(withholdingAmount(1_234_567, 2.5)).toBe(30_864); // 30.864,175
    expect(withholdingAmount(100, 2.5)).toBe(3); // 2,5 → 3
    expect(withholdingAmount(190_000, 15)).toBe(28_500);
    expect(withholdingAmount(0, 2.5)).toBe(0);
    expect(withholdingAmount(1_000, 0)).toBe(0);
    expect(reteIcaAmount(1_000_000, 9.66)).toBe(9_660);
    expect(reteIcaAmount(1_234_567, 4.14)).toBe(5_111); // 5.111,107
  });

  it('proporcional exacto en los extremos', () => {
    expect(proportional(25_000, 500_000, 1_000_000)).toBe(12_500);
    expect(proportional(10, 1, 3)).toBe(3);
    expect(proportional(10, 3, 3)).toBe(10);
    expect(proportional(10, 0, 3)).toBe(0);
  });

  it('línea: base, IVA descontable o al costo, INC nunca descontable', () => {
    expect(computePurchaseLine({ quantity: 10, unitCost: 10_000, discount: 5_000, taxCode: 'IVA_19' }, true)).toEqual({ base: 95_000, tax: 18_050, deductibleIva: 18_050, nonDeductibleTax: 0, total: 113_050 });
    expect(computePurchaseLine({ quantity: 1, unitCost: 100_000, taxCode: 'IVA_19' }, false)).toMatchObject({ deductibleIva: 0, nonDeductibleTax: 19_000 });
    expect(computePurchaseLine({ quantity: 1, unitCost: 50_000, taxCode: 'INC_8' }, true)).toMatchObject({ tax: 4_000, deductibleIva: 0, nonDeductibleTax: 4_000 });
    expect(computePurchaseLine({ quantity: 3, unitCost: 333, taxCode: 'IVA_5' }, true).tax).toBe(50); // 49,95
    expect(computePurchaseLine({ quantity: 1, unitCost: 100_000, taxCode: 'IVA_19', taxOverride: 18_000 }, true).tax).toBe(18_000);
    expect(() => computePurchaseLine({ quantity: 1, unitCost: 100, discount: 200, taxCode: 'EXCLUIDO' }, true)).toThrow();
    expect(() => computePurchaseLine({ quantity: 1.5, unitCost: 100, taxCode: 'EXCLUIDO' }, true)).toThrow();
  });

  it('sugiere retefuente por concepto (base mínima en UVT), ReteIVA y ReteICA', () => {
    const lines = [{ concept: 'COMPRAS' as const, base: 2_000_000, iva: 380_000 }];
    const w = suggestWithholdings(lines, { personType: 'JURIDICA', regime: 'RESPONSABLE_IVA', responsibilities: [] }, { ...agent, reteIcaPerMil: 9.66 }, params);
    expect(w).toEqual([
      expect.objectContaining({ kind: 'RETEFUENTE', concept: 'COMPRAS', base: 2_000_000, rate: 2.5, amount: 50_000 }),
      expect.objectContaining({ kind: 'RETEIVA', base: 380_000, amount: 57_000 }),
      expect.objectContaining({ kind: 'RETEICA', base: 2_000_000, amount: 19_320 }),
    ]);
    // Debajo de la base de compras (27 UVT 2025 = 1.344.573): sin retención ni ReteIVA.
    expect(suggestWithholdings([{ concept: 'COMPRAS', base: 1_000_000, iva: 190_000 }], { personType: 'JURIDICA', regime: 'RESPONSABLE_IVA' }, agent, params)).toEqual([]);
    // Honorarios: sin base mínima; persona natural 10 %.
    expect(suggestWithholdings([{ concept: 'HONORARIOS', base: 300_000, iva: 0 }], { personType: 'NATURAL', regime: 'NO_RESPONSABLE_IVA' }, agent, params)).toEqual([expect.objectContaining({ kind: 'RETEFUENTE', rate: 10, amount: 30_000 })]);
  });

  it('no retiene a autorretenedores, Régimen Simple ni si el comercio no es agente', () => {
    const lines = [{ concept: 'COMPRAS' as const, base: 5_000_000, iva: 950_000 }];
    expect(suggestWithholdings(lines, { personType: 'JURIDICA', regime: 'RESPONSABLE_IVA', responsibilities: ['O-15'] }, agent, params).map((w) => w.kind)).toEqual(['RETEIVA']);
    expect(suggestWithholdings(lines, { personType: 'NATURAL', regime: 'SIMPLE' }, agent, params)).toEqual([]);
    expect(suggestWithholdings(lines, { personType: 'JURIDICA', regime: 'RESPONSABLE_IVA' }, { withholdingAgent: false, reteIvaAgent: false, reteIcaPerMil: 0 }, params)).toEqual([]);
    expect(suggestWithholdings([{ concept: 'NINGUNO', base: 5_000_000, iva: 0 }], { personType: 'JURIDICA' }, agent, params)).toEqual([]);
  });

  it('totales: lo que debes = total − retenciones', () => {
    const l = computePurchaseLine({ quantity: 100, unitCost: 20_000, taxCode: 'IVA_19' }, true);
    const t = purchaseTotals([l], [{ amount: 50_000 }, { amount: 57_000 }]);
    expect(t).toMatchObject({ subtotal: 2_000_000, tax: 380_000, total: 2_380_000, withholding: 107_000, payable: 2_273_000 });
  });

  it('conceptos por año: semilla del año o del más cercano anterior; los guardados mandan', () => {
    expect(retefuenteConceptsFor(2026).find((c) => c.concept === 'COMPRAS')?.baseUvt).toBe(10);
    expect(retefuenteConceptsFor(2030)).toEqual(retefuenteConceptsFor(2026));
    expect(retefuenteConceptsFor(2020)).toEqual(retefuenteConceptsFor(2025));
    expect(retefuenteConceptsFor(2026, [{ concept: 'COMPRAS', baseUvt: 27, rate: 2.5, verified: true }])).toHaveLength(1);
    expect(retefuenteConceptsFor(2026, 'basura').length).toBeGreaterThan(1);
  });
});

describe('compras: antigüedad, documento soporte y esquemas', () => {
  it('tramos de antigüedad por días de vencida', () => {
    expect(agingBucket('2026-12-10', '2026-12-01')).toBe('notDue');
    expect(agingBucket('2026-12-01', '2026-12-01')).toBe('d0_30');
    expect(agingBucket('2026-10-02', '2026-12-01')).toBe('d31_60');
    expect(agingBucket('2026-09-15', '2026-12-01')).toBe('d61_90');
    expect(agingBucket('2026-01-01', '2026-12-01')).toBe('d90plus');
  });

  it('documento soporte: persona natural no responsable de IVA y sin CUFE', () => {
    expect(suggestSupportDocument({ personType: 'NATURAL', regime: 'NO_RESPONSABLE_IVA' })).toBe(true);
    expect(suggestSupportDocument({ personType: 'NATURAL', regime: 'NO_RESPONSABLE_IVA' }, 'abc'.repeat(20))).toBe(false);
    expect(suggestSupportDocument({ personType: 'JURIDICA', regime: 'NO_RESPONSABLE_IVA' })).toBe(false);
    expect(suggestSupportDocument({ personType: 'NATURAL', regime: 'SIMPLE' })).toBe(false);
  });

  it('esquema de factura: proveedor, líneas libres con categoría y descuento válido', () => {
    const base = { supplierInvoiceNumber: 'FE-1', issueDate: '2026-12-01', locationId: '00000000-0000-4000-8000-000000000001' };
    expect(purchaseInvoiceSchema.safeParse({ ...base, lines: [{ description: 'x', quantity: 1, unitCost: 1 }] }).success).toBe(false);
    expect(purchaseInvoiceSchema.safeParse({ ...base, thirdPartyId: '00000000-0000-4000-8000-000000000002', lines: [{ description: 'Arriendo', expenseCategory: 'RENT', quantity: 1, unitCost: 1_000 }] }).success).toBe(true);
    expect(purchaseInvoiceSchema.safeParse({ ...base, thirdPartyId: '00000000-0000-4000-8000-000000000002', lines: [{ description: 'x', expenseCategory: 'RENT', quantity: 1, unitCost: 100, discount: 200 }] }).success).toBe(false);
    expect(purchaseInvoiceSchema.safeParse({ ...base, thirdPartyId: '00000000-0000-4000-8000-000000000002', dueDate: '2026-11-01', lines: [{ description: 'x', expenseCategory: 'RENT', quantity: 1, unitCost: 1 }] }).success).toBe(false);
  });

  it('cuentas por defecto de compras, gastos y retenciones existen en la semilla como auxiliares', () => {
    const codes = new Set(PUC_SEED.map((a) => a.code));
    for (const ev of ['PURCHASE', 'EXPENSE', 'WITHHOLDING_PRACTICED', 'PETTY_CASH'] as const) {
      expect(ACCOUNTING_EVENT_KEYS).toContain(ev);
      for (const r of Object.values(ACCOUNTING_EVENTS[ev].roles)) {
        expect(codes.has(r.default)).toBe(true);
        expect(accountLevel(r.default)).toBe(5);
      }
    }
    for (const c of Object.values(EXPENSE_CATEGORIES)) {
      expect((ACCOUNTING_EVENTS.EXPENSE.roles as Record<string, { default: string }>)[c.role]?.default).toBe(c.account);
    }
    for (const c of Object.values(WITHHOLDING_CONCEPTS)) if (c.role) expect(c.role in ACCOUNTING_EVENTS.WITHHOLDING_PRACTICED.roles).toBe(true);
    expect(PUC_SEED.find((a) => a.code === '22050501')?.name).toBe('Proveedores nacionales');
  });
});
