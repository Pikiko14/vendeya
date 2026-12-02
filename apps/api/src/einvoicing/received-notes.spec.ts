import { buildCreditNoteDraft, buildDebitNoteDraft, type PurchaseLite } from './received-notes';
import type { ParsedLine } from './reception-parser';

const line = (o: Partial<ParsedLine>): ParsedLine => ({
  lineNumber: 1,
  description: 'x',
  quantity: 1,
  unitCode: '94',
  unitPrice: 0,
  discount: 0,
  charge: 0,
  base: 0,
  taxCode: 'EXCLUIDO',
  ivaRate: null,
  incRate: null,
  ivaAmount: 0,
  incAmount: 0,
  otherTaxAmount: 0,
  supplierCode: null,
  barcode: null,
  standardCode: null,
  ...o,
});

const purchase: PurchaseLite = {
  id: 'p1',
  status: 'REGISTERED',
  supplierInvoiceNumber: 'FEP1234',
  lines: [
    { id: 'l1', lineNo: 1, variantId: 'v1', description: 'Arroz blanco 500 g', quantity: 10, base: 20000, returnedQty: 0, creditedBase: 0, supplierCode: 'ARZ-500', barcode: '7701234567890' },
    { id: 'l2', lineNo: 2, variantId: null, description: 'Servicio de flete', quantity: 2, base: 29000, returnedQty: 0, creditedBase: 0, supplierCode: 'FLETE', barcode: null },
    { id: 'l3', lineNo: 3, variantId: 'v2', description: 'Aceite vegetal 1 L', quantity: 4, base: 40000, returnedQty: 0, creditedBase: 0, supplierCode: null, barcode: null },
  ],
};

const base = {
  number: 'NCP45',
  issueDate: '2026-11-25',
  cude: 'c'.repeat(96),
  discrepancy: { referenceId: 'FEP1234', code: '1', label: 'Devolución de parte de los bienes o no aceptación de parte del servicio', description: 'Devolución <de> 2 paquetes' },
  referenceNumber: 'FEP1234',
  referenceFound: true,
  alreadyRegistered: false,
};

describe('Borradores de notas recibidas para Compras', () => {
  it('nota crédito por devolución: unidades en mercancía, valor en gastos y descripción como respaldo', () => {
    const d = buildCreditNoteDraft({
      ...base,
      purchase,
      lines: [
        line({ lineNumber: 1, description: 'Arroz', quantity: 2, base: 400000, supplierCode: 'ARZ-500' }),
        line({ lineNumber: 2, description: 'Flete', quantity: 1, base: 500000, supplierCode: 'FLETE' }),
        line({ lineNumber: 3, description: 'ACEITE vegetal 1 l', quantity: 1, base: 1000000 }),
      ],
    });
    expect(d.ready).toBe(true);
    expect(d.body).toEqual({
      invoiceId: 'p1',
      supplierNoteNumber: 'NCP45',
      issueDate: '2026-11-25',
      reason: 'Devolución de parte de los bienes o no aceptación de parte del servicio: Devolución de 2 paquetes',
      cufe: 'c'.repeat(96),
      returnStock: true,
      lines: [
        { invoiceLineId: 'l1', quantity: 2 },
        { invoiceLineId: 'l2', amount: 5000 },
        { invoiceLineId: 'l3', quantity: 1 },
      ],
    });
    expect(d.lines.map((l) => l.matchedBy)).toEqual(['SUPPLIER_CODE', 'SUPPLIER_CODE', 'DESCRIPTION']);
  });

  it('descuento o ajuste de precio: todo por valor y sin devolver mercancía; tope en lo que queda', () => {
    const d = buildCreditNoteDraft({ ...base, discrepancy: { ...base.discrepancy, code: '3', label: 'Rebaja', description: null }, purchase, lines: [line({ quantity: 2, base: 9_000_000, barcode: '7701234567890' })] });
    expect(d.body).toMatchObject({ returnStock: false, reason: 'Rebaja', lines: [{ invoiceLineId: 'l1', amount: 20000 }] });
    expect(d.lines[0]).toMatchObject({ matchedBy: 'BARCODE', mode: 'AMOUNT', available: 20000 });
    expect(d.warnings.join(' ')).toMatch(/solo quedan 20000/);
  });

  it('bloqueos: sin factura, sin compra, compra anulada, ya registrada, nada relacionado', () => {
    const lines = [line({ base: 100000, supplierCode: 'NADA' })];
    expect(buildCreditNoteDraft({ ...base, referenceFound: false, purchase: null, lines }).blockers[0]).toMatch(/No encontramos la factura FEP1234/);
    expect(buildCreditNoteDraft({ ...base, purchase: null, lines }).blockers[0]).toMatch(/Primero registra la factura FEP1234 como compra/);
    expect(buildCreditNoteDraft({ ...base, purchase: { ...purchase, status: 'VOIDED' }, lines }).blockers[0]).toMatch(/anulada/);
    expect(buildCreditNoteDraft({ ...base, alreadyRegistered: true, purchase, lines }).blockers[0]).toMatch(/Ya registraste/);
    const none = buildCreditNoteDraft({ ...base, purchase, lines: [line({ description: 'Otra cosa', base: 100000, supplierCode: 'NADA' }), line({ lineNumber: 2, description: 'Otra más', base: 1 })] });
    expect(none).toMatchObject({ ready: false, body: null });
    expect(none.lines[0]!.problem).toMatch(/elígela tú/);
  });

  it('nota débito: compra nueva relacionada con la factura original', () => {
    const d = buildDebitNoteDraft({ id: 'n1', number: 'NDP7', issueDate: '2026-11-26', cude: 'd'.repeat(96), discrepancy: { referenceId: null, code: '2', label: 'Gastos por cobrar', description: 'Flete <urgente>' }, referenceNumber: 'FEP1234', referenceCufe: 'a'.repeat(96), originalPurchaseInvoiceId: 'p1', alreadyRegistered: false });
    expect(d).toMatchObject({ ready: true, supplierInvoiceNumber: 'NDP7', cufe: 'd'.repeat(96), receivedDocumentId: 'n1', originalPurchaseInvoiceId: 'p1' });
    expect(d.notes).toBe(`Nota débito NDP7 sobre la factura FEP1234 (CUFE ${'a'.repeat(16)}…). Gastos por cobrar: Flete urgente.`);
    expect(buildDebitNoteDraft({ ...d, id: 'n1', number: 'NDP7', cude: 'd', discrepancy: null, referenceNumber: null, referenceCufe: null, alreadyRegistered: true }).ready).toBe(false);
  });
});
