import type { ParsedDiscrepancy, ParsedLine } from './reception-parser';

/**
 * Notas crédito y débito recibidas de proveedores: borradores para registrarlas en Compras SIN cambiar
 * su API (código puro, sin base de datos).
 *  - Nota crédito → `POST /api/purchases/credit-notes` sobre la compra que registró la factura original
 *    (`invoiceId` + líneas de esa compra con `quantity` (devolución) o `amount` (valor sin IVA)).
 *  - Nota débito → `POST /api/purchases/invoices` como una compra nueva del mismo proveedor (número y CUDE
 *    de la nota, `receivedDocumentId` = la nota) con una nota que la relaciona con la factura original.
 */

/** Centavos → pesos enteros (mitad hacia arriba), como trabaja Compras. */
const pesos = (cents: number) => (cents >= 0 ? Math.floor((cents + 50) / 100) : -Math.floor((-cents + 50) / 100));

/** Línea de la compra (Compras) que se puede acreditar. Montos en pesos. */
export type PurchaseLineLite = {
  id: string;
  lineNo: number;
  variantId: string | null;
  description: string;
  /** Cantidad en la UNIDAD DE COMPRA de la línea (la que espera POST /purchases/credit-notes). */
  quantity: number;
  base: number;
  /** Devuelto, también en la unidad de compra. */
  returnedQty: number;
  /** Unidades de inventario por unidad de compra (1 si no tiene unidad). */
  unitFactor?: number;
  creditedBase: number;
  supplierCode: string | null;
  barcode: string | null;
};
export type PurchaseLite = { id: string; status: string; supplierInvoiceNumber: string | null; lines: PurchaseLineLite[] };

export type CreditDraftLine = {
  lineNumber: number;
  description: string;
  quantity: number;
  /** Valor de la línea de la nota sin impuestos (pesos). */
  amount: number;
  invoiceLineId: string | null;
  invoiceLineDescription: string | null;
  /** QUANTITY = devuelve unidades (sale del inventario); AMOUNT = descuenta valor sin IVA. */
  mode: 'QUANTITY' | 'AMOUNT' | null;
  matchedBy: 'SUPPLIER_CODE' | 'BARCODE' | 'DESCRIPTION' | 'ONLY_LINE' | null;
  /** Lo que aún se puede acreditar en la línea de la compra (pesos, sin IVA). */
  available: number | null;
  problem: string | null;
};

export type CreditNoteDraft = {
  ready: boolean;
  /** Por qué todavía no se puede registrar (texto para el usuario). */
  blockers: string[];
  warnings: string[];
  invoiceId: string | null;
  returnStock: boolean;
  lines: CreditDraftLine[];
  /** Cuerpo listo para `POST /api/purchases/credit-notes` (null si no está listo). */
  body: {
    invoiceId: string;
    supplierNoteNumber: string;
    issueDate: string;
    reason: string;
    cufe: string;
    returnStock: boolean;
    lines: Array<{ invoiceLineId: string; quantity?: number; amount?: number }>;
  } | null;
};

export type DebitNoteDraft = {
  ready: boolean;
  blockers: string[];
  /** Compra que registró la factura original (si existe): solo informativa. */
  originalPurchaseInvoiceId: string | null;
  supplierInvoiceNumber: string;
  cufe: string;
  receivedDocumentId: string;
  issueDate: string;
  /** Texto para `notes` de la compra nueva (≤ 500, sin < >). */
  notes: string;
};

const clean = (s: string, max: number) => s.replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const norm = (s: string | null | undefined) =>
  (s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
const safeNumber = (s: string) => s.replace(/[^0-9A-Za-z\-/ .]/g, '').slice(0, 40) || 'NC';

export function noteReason(kind: 'CREDIT_NOTE' | 'DEBIT_NOTE', d: ParsedDiscrepancy | null) {
  const base = d?.label ?? (kind === 'CREDIT_NOTE' ? 'Nota crédito del proveedor' : 'Nota débito del proveedor');
  return clean(d?.description && norm(d.description) !== norm(base) ? `${base}: ${d.description}` : base, 300);
}

/** Empareja cada línea de la nota con una línea de la compra (cada línea de la compra se usa una vez). */
function matchLines(noteLines: ParsedLine[], purchase: PurchaseLite) {
  const used = new Set<string>();
  const open = purchase.lines.filter((l) => l.base - l.creditedBase > 0);
  const pick = (pred: (p: PurchaseLineLite) => boolean) => {
    const hits = open.filter((p) => !used.has(p.id) && pred(p));
    return hits.length === 1 ? hits[0]! : null;
  };
  return noteLines.map((l) => {
    let hit: PurchaseLineLite | null = null;
    let by: CreditDraftLine['matchedBy'] = null;
    if (l.supplierCode && (hit = pick((p) => !!p.supplierCode && p.supplierCode === l.supplierCode))) by = 'SUPPLIER_CODE';
    else if (l.barcode && (hit = pick((p) => !!p.barcode && p.barcode === l.barcode))) by = 'BARCODE';
    else if (norm(l.description) && (hit = pick((p) => norm(p.description) === norm(l.description)))) by = 'DESCRIPTION';
    else if (noteLines.length === 1 && open.length === 1 && !used.has(open[0]!.id)) {
      hit = open[0]!;
      by = 'ONLY_LINE';
    }
    if (hit) used.add(hit.id);
    return { line: l, hit, by };
  });
}

/**
 * Borrador de la nota crédito para Compras. `purchase` es la compra que registró la factura original.
 * Concepto 1 (devolución) o 2 (anulación) → devuelve mercancía (`quantity`); los demás → valor (`amount`).
 */
export function buildCreditNoteDraft(input: {
  number: string;
  issueDate: string;
  cude: string;
  discrepancy: ParsedDiscrepancy | null;
  lines: ParsedLine[];
  referenceNumber: string | null;
  referenceFound: boolean;
  purchase: PurchaseLite | null;
  alreadyRegistered: boolean;
}): CreditNoteDraft {
  const blockers: string[] = [];
  const warnings: string[] = [];
  const ref = input.referenceNumber ? `la factura ${input.referenceNumber}` : 'la factura que corrige';
  const wantsReturn = ['1', '2'].includes(input.discrepancy?.code ?? '');
  const empty = (): CreditDraftLine[] =>
    input.lines.map((l) => ({ lineNumber: l.lineNumber, description: l.description, quantity: l.quantity, amount: pesos(l.base), invoiceLineId: null, invoiceLineDescription: null, mode: null, matchedBy: null, available: null, problem: null }));
  if (input.alreadyRegistered) blockers.push('Ya registraste esta nota crédito en Compras.');
  else if (!input.referenceFound) blockers.push(`No encontramos ${ref} entre tus facturas recibidas. Cárgala primero y regístrala como compra; después registras esta nota.`);
  else if (!input.purchase) blockers.push(`Primero registra ${ref} como compra; después registras esta nota crédito sobre esa compra.`);
  else if (input.purchase.status === 'VOIDED') blockers.push(`La compra de ${ref} está anulada: no se le puede registrar una nota crédito.`);
  else if (input.purchase.status === 'PENDING_RECEPTION') blockers.push(`La mercancía de ${ref} aún no se ha recibido. Confirma la recepción en la compra y vuelve a esta nota.`);
  if (blockers.length || !input.purchase) return { ready: false, blockers, warnings, invoiceId: input.purchase?.id ?? null, returnStock: wantsReturn, lines: empty(), body: null };

  const lines: CreditDraftLine[] = matchLines(input.lines, input.purchase).map(({ line: l, hit, by }) => {
    const out: CreditDraftLine = { lineNumber: l.lineNumber, description: l.description, quantity: l.quantity, amount: pesos(l.base), invoiceLineId: null, invoiceLineDescription: null, mode: null, matchedBy: null, available: null, problem: null };
    if (!hit) return { ...out, problem: 'No la encontramos en la compra: elígela tú.' };
    const available = hit.base - hit.creditedBase;
    const left = hit.quantity - hit.returnedQty;
    Object.assign(out, { invoiceLineId: hit.id, invoiceLineDescription: hit.description, matchedBy: by, available });
    // La devolución se expresa en la unidad de compra (puede ser decimal, p. ej. 2,5 kg) pero debe dar
    // unidades de inventario enteras: cantidad × factor.
    const factor = hit.unitFactor ?? 1;
    const wholeInventory = Math.abs(Math.round(l.quantity * factor * 1000) / 1000 - Math.round(l.quantity * factor)) < 1e-9;
    if (wantsReturn && hit.variantId && l.quantity > 0 && wholeInventory && l.quantity <= left + 1e-9) return { ...out, mode: 'QUANTITY' as const };
    const amount = Math.min(out.amount, available);
    if (amount <= 0) return { ...out, invoiceLineId: null, mode: null, problem: 'Esa línea de la compra ya no tiene saldo para acreditar.' };
    if (amount < out.amount) warnings.push(`Línea ${l.lineNumber}: la nota trae ${out.amount} pero en la compra solo quedan ${available} por acreditar; usamos ${available}.`);
    if (wantsReturn && hit.variantId) warnings.push(`Línea ${l.lineNumber}: la cantidad no se puede devolver en unidades enteras; se registra por valor (no sale del inventario).`);
    return { ...out, amount, mode: 'AMOUNT' as const };
  });
  const matched = lines.filter((l) => l.invoiceLineId && l.mode);
  const unmatched = lines.length - matched.length;
  if (!matched.length) blockers.push('No pudimos relacionar ninguna línea de la nota con la compra: elige las líneas a mano.');
  else if (unmatched) warnings.push(`${unmatched === 1 ? 'Una línea' : `${unmatched} líneas`} de la nota no se relacionaron con la compra: revísalas antes de registrar.`);
  const returnStock = wantsReturn && matched.some((l) => l.mode === 'QUANTITY');
  const body = matched.length
    ? {
        invoiceId: input.purchase.id,
        supplierNoteNumber: safeNumber(input.number),
        issueDate: input.issueDate,
        reason: noteReason('CREDIT_NOTE', input.discrepancy),
        cufe: input.cude,
        returnStock,
        lines: matched.map((l) => (l.mode === 'QUANTITY' ? { invoiceLineId: l.invoiceLineId!, quantity: l.quantity } : { invoiceLineId: l.invoiceLineId!, amount: l.amount })),
      }
    : null;
  return { ready: !blockers.length, blockers, warnings, invoiceId: input.purchase.id, returnStock, lines, body };
}

/** Borrador de la nota débito: se registra como compra nueva relacionada con la factura original. */
export function buildDebitNoteDraft(input: {
  id: string;
  number: string;
  issueDate: string;
  cude: string;
  discrepancy: ParsedDiscrepancy | null;
  referenceNumber: string | null;
  referenceCufe: string | null;
  originalPurchaseInvoiceId: string | null;
  alreadyRegistered: boolean;
}): DebitNoteDraft {
  const ref = input.referenceNumber ? ` sobre la factura ${input.referenceNumber}` : '';
  const cufe = input.referenceCufe ? ` (CUFE ${input.referenceCufe.slice(0, 16)}…)` : '';
  return {
    ready: !input.alreadyRegistered,
    blockers: input.alreadyRegistered ? ['Ya registraste esta nota débito en Compras.'] : [],
    originalPurchaseInvoiceId: input.originalPurchaseInvoiceId,
    supplierInvoiceNumber: safeNumber(input.number),
    cufe: input.cude,
    receivedDocumentId: input.id,
    issueDate: input.issueDate,
    notes: clean(`Nota débito ${input.number}${ref}${cufe}. ${noteReason('DEBIT_NOTE', input.discrepancy)}.`, 500),
  };
}
