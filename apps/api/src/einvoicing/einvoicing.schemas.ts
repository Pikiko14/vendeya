import { CREDIT_NOTE_REASONS, DEBIT_NOTE_REASONS, ENABLEMENT_STEPS, fiscalPartySchema, ID_TYPE_KEYS, nitCheckDigit, RADIAN_CLAIM_REASON_KEYS, RADIAN_EVENT_CODES, RECEIVED_STATUSES, SUPPORT_ADJUSTMENT_REASONS, TAX_CODE_KEYS } from '@vendeya/shared';
import { z } from 'zod';

/** Esquemas de entrada de la API de facturación electrónica (montos en CENTAVOS enteros). */

const text = (max: number) => z.string().trim().min(1).max(max).refine((v) => !/[<>]/.test(v), 'Texto inválido');
const cents = z.number().int().min(0).max(100_000_000_000);

export const retentionDefaultsSchema = z
  .object({
    retefuenteBp: z.number().int().min(0).max(2000).default(0),
    reteivaBp: z.number().int().min(0).max(10000).default(0),
    reteicaPerMilThousandths: z.number().int().min(0).max(30000).default(0),
  })
  .strict();

export const settingsSchema = z
  .object({
    /** Opcional: sin `party` solo se guardan la conservación y las retenciones (los datos fiscales no se tocan). */
    party: fiscalPartySchema.optional(),
    retentionYears: z.number().int().min(5).max(20).optional(),
    retentionDefaults: retentionDefaultsSchema.optional(),
  })
  .strict();

export const providerSchema = z
  .object({
    mode: z.enum(['simulated', 'live']),
    environment: z.enum(['HABILITACION', 'PRODUCCION']),
    name: text(80).optional(),
    apiKey: z.string().trim().min(8).max(500).optional(),
    apiSecret: z.string().trim().min(8).max(500).optional(),
    softwareId: z.string().trim().regex(/^[A-Za-z0-9-]{8,64}$/, 'Identificador de software inválido').optional(),
    softwarePin: z.string().trim().regex(/^[A-Za-z0-9]{4,20}$/, 'PIN del software inválido').optional(),
    testSetId: z.string().trim().regex(/^[A-Za-z0-9-]{8,64}$/, 'TestSetId inválido').optional(),
  })
  .strict();

export const enablementSchema = z.object({ status: z.enum(['PENDING', 'IN_PROGRESS', 'DONE']), notes: z.string().trim().max(1000).optional() }).strict();
export const enablementStepSchema = z.enum(ENABLEMENT_STEPS);

export const invoiceLineSchema = z
  .object({
    description: text(300),
    quantity: z.number().int().min(1).max(1_000_000),
    unitPriceGross: cents,
    discountGross: cents.optional(),
    taxCode: z.enum(TAX_CODE_KEYS),
    sku: z.string().trim().max(60).optional(),
  })
  .strict();

export const invoiceRequestSchema = z
  .object({
    orderIds: z.array(z.string().uuid()).max(50).optional(),
    customerId: z.string().uuid().optional(),
    finalConsumer: z.boolean().optional(),
    lines: z.array(invoiceLineSchema).max(500).optional(),
    retentions: z
      .object({ retefuenteBp: z.number().int().min(0).max(2000).optional(), reteivaBp: z.number().int().min(0).max(10000).optional(), reteicaPerMilThousandths: z.number().int().min(0).max(30000).optional() })
      .strict()
      .optional(),
    paymentMeans: z.enum(['CASH', 'TRANSFER', 'CARD', 'CREDIT']),
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    notes: z.string().trim().max(500).refine((v) => !/[<>]/.test(v), 'Texto inválido').optional(),
  })
  .strict()
  .superRefine((b, ctx) => {
    if (!b.orderIds?.length && !b.lines?.length) ctx.addIssue({ code: 'custom', path: ['lines'], message: 'Indica pedidos o líneas para facturar' });
    if (b.paymentMeans === 'CREDIT' && !b.dueDate) ctx.addIssue({ code: 'custom', path: ['dueDate'], message: 'La venta a crédito requiere fecha de vencimiento' });
  });
export type InvoiceRequest = z.infer<typeof invoiceRequestSchema>;

export const creditNoteSchema = z
  .object({
    reason: z.enum(Object.keys(CREDIT_NOTE_REASONS) as [keyof typeof CREDIT_NOTE_REASONS]),
    description: text(500),
    full: z.boolean().optional(),
    lines: z.array(z.object({ lineNumber: z.number().int().min(1), quantity: z.number().int().min(1) }).strict()).max(500).optional(),
  })
  .strict()
  .superRefine((b, ctx) => {
    if (!b.full && !b.lines?.length) ctx.addIssue({ code: 'custom', path: ['lines'], message: 'Indica las líneas a acreditar o marca la nota como total' });
  });

export const debitNoteSchema = z
  .object({
    reason: z.enum(Object.keys(DEBIT_NOTE_REASONS) as [keyof typeof DEBIT_NOTE_REASONS]),
    description: text(500),
    lines: z.array(invoiceLineSchema.omit({ discountGross: true, sku: true })).min(1).max(100),
  })
  .strict();

export const sendSchema = z.object({ email: z.string().trim().email().max(200).optional(), chat: z.boolean().optional() }).strict();

export const listQuerySchema = z.object({
  type: z.enum(['INVOICE', 'CREDIT_NOTE', 'DEBIT_NOTE', 'POS', 'SUPPORT_DOCUMENT', 'SUPPORT_ADJUSTMENT_NOTE']).optional(),
  status: z.enum(['DRAFT', 'QUEUED', 'SENT', 'ACCEPTED', 'REJECTED', 'VOIDED']).optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  customerId: z.string().uuid().optional(),
  q: z.string().trim().max(60).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const IDEMPOTENCY_KEY = /^[A-Za-z0-9-]{16,64}$/;

// ───────────── Recepción de facturas de proveedores y eventos RADIAN ─────────────

export const receivedListQuerySchema = z.object({
  status: z.enum(RECEIVED_STATUSES).optional(),
  /** NIT o nombre del proveedor (contiene). */
  supplier: z.string().trim().max(80).optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  /** true = ya registrada en Compras; false = pendiente de registrar. */
  linked: z.enum(['true', 'false']).optional(),
  /** Clase de documento: factura, nota crédito o nota débito del proveedor. */
  kind: z.enum(['INVOICE', 'CREDIT_NOTE', 'DEBIT_NOTE']).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const radianEventSchema = z
  .object({
    code: z.enum(RADIAN_EVENT_CODES),
    /** Concepto del reclamo: obligatorio solo para 031. */
    reason: z.enum(RADIAN_CLAIM_REASON_KEYS).optional(),
    note: z.string().trim().max(500).refine((v) => !/[<>]/.test(v), 'Texto inválido').optional(),
    /** Persona que recibió la mercancía o el servicio (032). Si no se indica, se usa el comercio. */
    receivedBy: z
      .object({ idType: z.enum(ID_TYPE_KEYS), idNumber: z.string().trim().regex(/^[0-9A-Za-z-]{3,20}$/), name: text(120) })
      .strict()
      .optional(),
  })
  .strict();

// ───────────── Documento soporte y nota de ajuste ─────────────

export const supportSupplierSchema = z
  .object({
    personType: z.enum(['NATURAL', 'JURIDICA']).default('NATURAL'),
    idType: z.enum(ID_TYPE_KEYS),
    idNumber: z.string().trim().regex(/^[0-9A-Za-z-]{3,20}$/, 'Número de documento inválido'),
    dv: z.number().int().min(0).max(9).optional(),
    name: text(200),
    address: text(200).optional(),
    cityCode: z.string().regex(/^\d{5}$/, 'Código DANE inválido (5 dígitos)').optional(),
    email: z.string().trim().email().max(200).optional(),
    phone: z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/).optional(),
    residency: z.enum(['RESIDENT', 'NON_RESIDENT']).default('RESIDENT'),
  })
  .strict()
  .superRefine((p, ctx) => {
    if (p.idType === 'NIT') {
      if (!/^\d{5,15}$/.test(p.idNumber)) ctx.addIssue({ code: 'custom', path: ['idNumber'], message: 'El NIT debe tener solo dígitos (sin DV)' });
      else if (p.dv !== undefined && p.dv !== nitCheckDigit(p.idNumber)) ctx.addIssue({ code: 'custom', path: ['dv'], message: 'El dígito de verificación no coincide con el NIT' });
    }
  });

export const supportLineSchema = z
  .object({
    description: text(300),
    quantity: z.number().int().min(1).max(1_000_000),
    /** Precio unitario en CENTAVOS (impuesto incluido si la línea lo tiene; lo normal es EXCLUIDO). */
    unitPrice: cents,
    discount: cents.optional(),
    taxCode: z.enum(TAX_CODE_KEYS).default('EXCLUIDO'),
    sku: z.string().trim().max(60).optional(),
  })
  .strict();

export const supportDocumentSchema = z
  .object({
    /** Proveedor registrado en terceros (contabilidad). Alternativa: `supplier` con los datos. */
    thirdPartyId: z.string().uuid().optional(),
    supplier: supportSupplierSchema.optional(),
    lines: z.array(supportLineSchema).min(1).max(500),
    /** Fecha de la compra (YYYY-MM-DD, hoy o anterior; por defecto hoy). El documento se emite hoy. */
    purchaseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    paymentMeans: z.enum(['CASH', 'TRANSFER', 'CARD', 'CREDIT']).default('CASH'),
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    retentions: z
      .object({ retefuenteBp: z.number().int().min(0).max(2000).optional(), reteivaBp: z.number().int().min(0).max(10000).optional(), reteicaPerMilThousandths: z.number().int().min(0).max(30000).optional() })
      .strict()
      .optional(),
    notes: z.string().trim().max(500).refine((v) => !/[<>]/.test(v), 'Texto inválido').optional(),
    /** Compra (módulo Compras) que respalda este documento soporte. */
    purchaseInvoiceId: z.string().uuid().optional(),
  })
  .strict()
  .superRefine((b, ctx) => {
    if (!b.thirdPartyId && !b.supplier) ctx.addIssue({ code: 'custom', path: ['supplier'], message: 'Indica el proveedor (tercero registrado o sus datos)' });
    if (b.thirdPartyId && b.supplier) ctx.addIssue({ code: 'custom', path: ['supplier'], message: 'Indica el tercero registrado o los datos del proveedor, no ambos' });
    if (b.paymentMeans === 'CREDIT' && !b.dueDate) ctx.addIssue({ code: 'custom', path: ['dueDate'], message: 'La compra a crédito requiere fecha de vencimiento' });
  });
export type SupportDocumentRequest = z.infer<typeof supportDocumentSchema>;

export const supportAdjustmentSchema = z
  .object({
    reason: z.enum(Object.keys(SUPPORT_ADJUSTMENT_REASONS) as [keyof typeof SUPPORT_ADJUSTMENT_REASONS]),
    description: text(500),
    /** true = ajusta todo lo que queda (anulación); si no, indica las líneas y cantidades. */
    full: z.boolean().optional(),
    lines: z.array(z.object({ lineNumber: z.number().int().min(1), quantity: z.number().int().min(1) }).strict()).max(500).optional(),
  })
  .strict()
  .superRefine((b, ctx) => {
    // El concepto 2 (anulación) siempre es total.
    if (!b.full && b.reason !== '2' && !b.lines?.length) ctx.addIssue({ code: 'custom', path: ['lines'], message: 'Indica las líneas a ajustar o marca la nota como total' });
  });

export const supportListQuerySchema = z.object({
  type: z.enum(['SUPPORT_DOCUMENT', 'SUPPORT_ADJUSTMENT_NOTE']).optional(),
  status: z.enum(['QUEUED', 'SENT', 'ACCEPTED', 'REJECTED', 'VOIDED']).optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  purchaseInvoiceId: z.string().uuid().optional(),
  q: z.string().trim().max(60).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
