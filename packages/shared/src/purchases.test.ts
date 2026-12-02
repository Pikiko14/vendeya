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
  baseQuantity,
  computeSuggestedWithholdings,
  creditNoteSchema,
  effectiveReteIvaAgentType,
  fractionalQuantityMessage,
  reteIvaDecision,
  RETEIVA_RULES,
  supplierIvaClass,
  withholdingPeriodFor,
  withholdingPeriodsSchema,
  type ConceptParams,
  type WithholdingConcept,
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
    expect(() => computePurchaseLine({ quantity: 1.2345, unitCost: 100, taxCode: 'EXCLUIDO' }, true)).toThrow();
    // Cantidades decimales (kg, litros): base = cantidad × costo redondeada una sola vez.
    expect(computePurchaseLine({ quantity: 12.5, unitCost: 8_999, taxCode: 'IVA_19' }, true)).toEqual({ base: 112_488, tax: 21_373, deductibleIva: 21_373, nonDeductibleTax: 0, total: 133_861 });
    expect(computePurchaseLine({ quantity: 0.333, unitCost: 1_000_000_000, taxCode: 'EXCLUIDO' }, true).base).toBe(333_000_000);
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
    // Régimen Simple: sin retefuente, pero sí ReteIVA (Art. 437-2 num. 9).
    expect(suggestWithholdings(lines, { personType: 'NATURAL', regime: 'SIMPLE' }, agent, params).map((w) => w.kind)).toEqual(['RETEIVA']);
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

describe('compras: cantidades decimales y unidades de compra', () => {
  it('unidades de inventario = cantidad × factor, enteras', () => {
    expect(baseQuantity(12.5, 1000)).toBe(12_500);
    expect(baseQuantity(3, 12)).toBe(36);
    expect(baseQuantity(12.5, 1)).toBeNull();
    expect(baseQuantity(0.333, 3)).toBeNull();
    expect(baseQuantity(1.2345, 1000)).toBeNull();
    expect(baseQuantity(0, 1)).toBeNull();
    expect(fractionalQuantityMessage(12.5, 'unidades', 1)).toMatch(/12,5 unidades no es una cantidad entera/);
    expect(fractionalQuantityMessage(1.5, 'Caja x 3', 3)).toBe('1,5 Caja x 3 da 4,5 unidades de inventario y deben ser enteras: usa una unidad que cuadre');
  });

  it('esquemas: producto con decimales y unidad; gastos enteros; devoluciones con decimales', () => {
    const base = { supplierInvoiceNumber: 'FE-1', issueDate: '2026-12-01', locationId: '00000000-0000-4000-8000-000000000001', thirdPartyId: '00000000-0000-4000-8000-000000000002' };
    const v = '00000000-0000-4000-8000-000000000003';
    const u = '00000000-0000-4000-8000-000000000004';
    expect(purchaseInvoiceSchema.safeParse({ ...base, lines: [{ variantId: v, saleUnitId: u, quantity: 12.5, unitCost: 9_000 }] }).success).toBe(true);
    expect(purchaseInvoiceSchema.safeParse({ ...base, lines: [{ variantId: v, quantity: 12.5555, unitCost: 9_000 }] }).success).toBe(false);
    expect(purchaseInvoiceSchema.safeParse({ ...base, lines: [{ description: 'Gasolina', expenseCategory: 'TRANSPORT', quantity: 2.5, unitCost: 15_000 }] }).success).toBe(false);
    expect(purchaseInvoiceSchema.safeParse({ ...base, lines: [{ description: 'Aseo', expenseCategory: 'CLEANING', saleUnitId: u, quantity: 1, unitCost: 15_000 }] }).success).toBe(false);
    expect(creditNoteSchema.safeParse({ invoiceId: v, supplierNoteNumber: 'NC-1', issueDate: '2026-12-01', reason: 'Devolución', lines: [{ invoiceLineId: u, quantity: 2.25 }] }).success).toBe(true);
  });
});

const W = (day: string, stored?: unknown) => withholdingPeriodFor(day, stored);
const baseOf = (day: string, c: WithholdingConcept, stored?: unknown) => W(day, stored).concepts.find((x) => x.concept === c)?.baseUvt;

describe('retenciones: bases por fecha (Decreto 0572 de 2025, suspensión y reactivación)', () => {
  it('cortes de 2025: 31 may con 27/4 UVT, 1 jun con 10/2 UVT; agrícolas 92 → 70', () => {
    expect([baseOf('2025-05-31', 'COMPRAS'), baseOf('2025-05-31', 'SERVICIOS'), baseOf('2025-05-31', 'AGRICOLAS')]).toEqual([27, 4, 92]);
    expect([baseOf('2025-06-01', 'COMPRAS'), baseOf('2025-06-01', 'SERVICIOS'), baseOf('2025-06-01', 'AGRICOLAS')]).toEqual([10, 2, 70]);
    expect(baseOf('2025-06-01', 'ARRENDAMIENTOS')).toBe(10);
    expect(baseOf('2025-06-01', 'RESTAURANTES')).toBe(2);
  });

  it('2026: 7 may con 10/2; suspensión 8 may–30 jun con 27/4; desde 1 jul otra vez 10/2 (fecha por validar)', () => {
    expect([baseOf('2026-05-07', 'COMPRAS'), baseOf('2026-05-07', 'SERVICIOS')]).toEqual([10, 2]);
    expect([baseOf('2026-05-08', 'COMPRAS'), baseOf('2026-05-08', 'SERVICIOS'), baseOf('2026-05-08', 'AGRICOLAS')]).toEqual([27, 4, 92]);
    expect([baseOf('2026-06-30', 'COMPRAS'), baseOf('2026-06-30', 'SERVICIOS')]).toEqual([27, 4]);
    expect([baseOf('2026-07-01', 'COMPRAS'), baseOf('2026-07-01', 'SERVICIOS'), baseOf('2026-07-01', 'AGRICOLAS')]).toEqual([10, 2, 70]);
    expect(W('2026-07-01').verified).toBe(false);
    expect(W('2026-05-08').verified).toBe(true);
    expect(baseOf('2030-01-01', 'COMPRAS')).toBe(10);
    expect(baseOf('2020-01-01', 'COMPRAS')).toBe(27);
  });

  it('la plataforma reemplaza los periodos de un año desde su primera fecha', () => {
    const concepts: ConceptParams[] = [{ concept: 'COMPRAS', baseUvt: 15, rate: 2.5, verified: true }];
    const stored = { periods: [{ from: '2026-09-01', label: 'Nueva norma', source: 'Decreto X', verified: true, concepts }] };
    expect(withholdingPeriodsSchema.safeParse(stored).success).toBe(true);
    expect(baseOf('2026-08-31', 'COMPRAS', stored)).toBe(10);
    expect(baseOf('2026-09-01', 'COMPRAS', stored)).toBe(15);
    expect(baseOf('2026-03-01', 'COMPRAS', concepts)).toBe(15); // formato anterior: todo el año
    expect(withholdingPeriodsSchema.safeParse({ periods: [{ ...stored.periods[0], from: '2025-01-01' }, stored.periods[0]] }).success).toBe(false);
  });
});

describe('retenciones: declarantes, honorarios, AIU, ReteICA', () => {
  const p26 = { uvt: 52_374, reteivaRate: 15, concepts: W('2026-12-01').concepts };
  const only = { withholdingAgent: true, reteIvaAgent: false, reteIcaPerMil: 0 };
  type Lines = Parameters<typeof computeSuggestedWithholdings>[0];
  type Sup = Parameters<typeof computeSuggestedWithholdings>[1];
  const rf = (l: Lines, s: Sup, ctx = {}) => computeSuggestedWithholdings(l, s, only, p26, ctx);

  it('compras 2,5 % declarantes / 3,5 % no declarantes; servicios 4 % / 6 % (no depende de ser persona natural)', () => {
    const goods: Lines = [{ concept: 'COMPRAS', base: 1_000_000, iva: 0 }];
    const serv: Lines = [{ concept: 'SERVICIOS', base: 1_000_000, iva: 0 }];
    expect(rf(goods, { personType: 'JURIDICA', regime: 'RESPONSABLE_IVA', declarant: true }).withholdings[0]).toMatchObject({ rate: 2.5, amount: 25_000 });
    expect(rf(goods, { personType: 'NATURAL', regime: 'RESPONSABLE_IVA', declarant: false }).withholdings[0]).toMatchObject({ rate: 3.5, amount: 35_000 });
    expect(rf(serv, { personType: 'NATURAL', regime: 'RESPONSABLE_IVA', declarant: true }).withholdings[0]).toMatchObject({ rate: 4 });
    expect(rf(serv, { personType: 'NATURAL', regime: 'RESPONSABLE_IVA', declarant: false }).withholdings[0]).toMatchObject({ rate: 6, amount: 60_000 });
    const unknown = rf(serv, { personType: 'NATURAL', regime: 'RESPONSABLE_IVA' });
    expect(unknown.withholdings[0]).toMatchObject({ rate: 4 });
    expect(unknown.notes.join(' ')).toMatch(/declara renta/);
  });

  it('honorarios: jurídica 11 %, natural 10 %, natural 11 % cuando el año supera 3.300 UVT; aviso del art. 383', () => {
    const fees: Lines = [{ concept: 'HONORARIOS', base: 2_000_000, iva: 0 }];
    expect(rf(fees, { personType: 'JURIDICA', regime: 'RESPONSABLE_IVA' }).withholdings[0]).toMatchObject({ rate: 11 });
    const nat = rf(fees, { personType: 'NATURAL', regime: 'NO_RESPONSABLE_IVA' });
    expect(nat.withholdings[0]).toMatchObject({ rate: 10, amount: 200_000 });
    expect(nat.notes.join(' ')).toMatch(/383/);
    const limit = 3300 * 52_374;
    expect(rf(fees, { personType: 'NATURAL', regime: 'NO_RESPONSABLE_IVA' }, { yearToDate: { HONORARIOS: limit - 2_000_000 } }).withholdings[0]).toMatchObject({ rate: 10 });
    expect(rf(fees, { personType: 'NATURAL', regime: 'NO_RESPONSABLE_IVA' }, { yearToDate: { HONORARIOS: limit - 1_999_999 } }).withholdings[0]).toMatchObject({ rate: 11 });
  });

  it('conceptos nuevos: muebles 4 % sin base, agrícolas 1,5 % desde 70 UVT, AIU solo con su valor', () => {
    const s = { personType: 'JURIDICA', regime: 'RESPONSABLE_IVA', declarant: true };
    expect(rf([{ concept: 'ARRENDAMIENTO_MUEBLES', base: 50_000, iva: 0 }], s).withholdings[0]).toMatchObject({ rate: 4, amount: 2_000 });
    expect(rf([{ concept: 'AGRICOLAS', base: 70 * 52_374 - 1, iva: 0 }], s).withholdings).toEqual([]);
    expect(rf([{ concept: 'AGRICOLAS', base: 70 * 52_374, iva: 0 }], s).withholdings[0]).toMatchObject({ rate: 1.5 });
    const noAiu = rf([{ concept: 'VIGILANCIA_ASEO', base: 5_000_000, iva: 95_000 }], s);
    expect(noAiu.withholdings).toEqual([]);
    expect(noAiu.notes.join(' ')).toMatch(/AIU/);
    expect(rf([{ concept: 'VIGILANCIA_ASEO', base: 5_000_000, iva: 95_000, aiuBase: 500_000 }], s).withholdings[0]).toMatchObject({ base: 500_000, rate: 2, amount: 10_000 });
    expect(rf([{ concept: 'TEMPORALES', base: 5_000_000, iva: 0, aiuBase: 600_000 }], s).withholdings[0]).toMatchObject({ rate: 1, amount: 6_000 });
    expect(rf([{ concept: 'TRANSPORTE_AEREO_MARITIMO', base: 200_000, iva: 0 }], s).withholdings[0]).toMatchObject({ rate: 1 });
  });

  it('ReteICA con bases mínimas municipales por bienes y servicios', () => {
    const m = { withholdingAgent: false, reteIvaAgent: false, reteIcaPerMil: 9.66, reteIcaMinGoodsUvt: 27, reteIcaMinServicesUvt: 4 };
    const s = { personType: 'JURIDICA', regime: 'RESPONSABLE_IVA' };
    expect(computeSuggestedWithholdings([{ concept: 'COMPRAS', base: 1_000_000, iva: 0 }], s, m, p26).withholdings).toEqual([]); // 27 UVT 2026 = 1.414.098
    const mix = computeSuggestedWithholdings([{ concept: 'COMPRAS', base: 1_000_000, iva: 0 }, { concept: 'SERVICIOS', base: 300_000, iva: 0 }], s, m, p26);
    expect(mix.withholdings).toEqual([expect.objectContaining({ kind: 'RETEICA', base: 300_000, amount: 2_898 })]);
  });
});

describe('ReteIVA: reglas (Art. 437-2 E.T.)', () => {
  type Sup = Parameters<typeof reteIvaDecision>[1];
  const R = (agentType: 'GRAN_CONTRIBUYENTE' | 'DESIGNATED' | 'STATE' | null, supplier: Sup, ivaResponsible = true) => reteIvaDecision({ agentType, ivaResponsible }, supplier);
  const resp: Sup = { regime: 'RESPONSABLE_IVA' };
  const gc: Sup = { regime: 'RESPONSABLE_IVA', responsibilities: ['O-13'] };
  const o23: Sup = { regime: 'RESPONSABLE_IVA', responsibilities: ['O-23'] };
  const simple: Sup = { regime: 'SIMPLE', responsibilities: ['O-47'] };

  it('clase del proveedor', () => {
    expect([resp, gc, o23, simple, { regime: 'NO_RESPONSABLE_IVA' }, {}, { docType: 'NIT_EXT', regime: 'RESPONSABLE_IVA' }].map((x) => supplierIvaClass(x))).toEqual(['RESPONSABLE', 'GRAN_CONTRIBUYENTE', 'AGENTE_RETENEDOR_IVA', 'SIMPLE', 'NO_RESPONSABLE', 'DESCONOCIDO', 'EXTERIOR']);
  });

  it('gran contribuyente o agente designado: retiene a responsables; no a O-13 ni O-23', () => {
    for (const a of ['GRAN_CONTRIBUYENTE', 'DESIGNATED'] as const) {
      expect(R(a, resp).retains).toBe(true);
      expect(R(a, gc)).toMatchObject({ retains: false, ruleId: 'ENTRE_AGENTES' });
      expect(R(a, o23)).toMatchObject({ retains: false, ruleId: 'ENTRE_AGENTES' });
      expect(R(a, { regime: 'NO_RESPONSABLE_IVA' }).retains).toBe(false);
    }
  });

  it('Régimen Simple: cualquier responsable de IVA le retiene (num. 9), aunque no sea agente', () => {
    expect(R(null, simple)).toMatchObject({ retains: true, ruleId: 'SIMPLE' });
    expect(R('GRAN_CONTRIBUYENTE', simple).retains).toBe(true);
    expect(R(null, simple, false)).toMatchObject({ retains: false, ruleId: 'NOT_AGENT' });
    expect(R(null, resp)).toMatchObject({ retains: false, ruleId: 'NOT_AGENT' });
  });

  it('entidad del Estado retiene a todos los responsables; exterior y régimen desconocido no se sugieren', () => {
    expect(R('STATE', gc).retains).toBe(true);
    expect(R('STATE', { docType: 'NIT_EXT', regime: 'RESPONSABLE_IVA' })).toMatchObject({ retains: false, ruleId: 'EXTERIOR' });
    expect(R('DESIGNATED', {})).toMatchObject({ retains: false, ruleId: 'DESCONOCIDO' });
    expect(RETEIVA_RULES.every((r) => r.reason.length > 10)).toBe(true);
  });

  it('agente efectivo: el configurado o el del RUT (O-13 → gran contribuyente)', () => {
    expect(effectiveReteIvaAgentType({ reteIvaAgent: false }, ['O-13'])).toBeNull();
    expect(effectiveReteIvaAgentType({ reteIvaAgent: true }, ['O-13'])).toBe('GRAN_CONTRIBUYENTE');
    expect(effectiveReteIvaAgentType({ reteIvaAgent: true }, [])).toBe('DESIGNATED');
    expect(effectiveReteIvaAgentType({ reteIvaAgent: true, reteIvaAgentType: 'STATE' }, ['O-13'])).toBe('STATE');
  });

  it('en la sugerencia: ReteIVA al Simple sin ser agente y nada al gran contribuyente', () => {
    const p26 = { uvt: 52_374, reteivaRate: 15, concepts: W('2026-12-01').concepts };
    const lines = [{ concept: 'COMPRAS' as const, base: 1_000_000, iva: 190_000 }];
    const notAgent = { withholdingAgent: false, reteIvaAgent: false, reteIcaPerMil: 0, ivaResponsible: true };
    expect(computeSuggestedWithholdings(lines, { personType: 'NATURAL', regime: 'SIMPLE' }, notAgent, p26).withholdings).toEqual([expect.objectContaining({ kind: 'RETEIVA', base: 190_000, amount: 28_500 })]);
    const gcBuyer = { withholdingAgent: true, reteIvaAgent: true, reteIvaAgentType: 'GRAN_CONTRIBUYENTE' as const, reteIcaPerMil: 0 };
    const r = computeSuggestedWithholdings(lines, { personType: 'JURIDICA', ...gc }, gcBuyer, p26);
    expect(r.withholdings.map((w) => w.kind)).toEqual(['RETEFUENTE']);
    expect(r.reteIva.reason).toMatch(/agente de retención de IVA/);
    // Bajo la base de compras (10 UVT 2026 = 523.740) no hay ReteIVA.
    expect(computeSuggestedWithholdings([{ concept: 'COMPRAS', base: 500_000, iva: 95_000 }], { regime: 'SIMPLE' }, notAgent, p26).withholdings).toEqual([]);
  });
});
