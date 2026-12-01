import { CREDIT_NOTE_REASONS, DEBIT_NOTE_REASONS, ENABLEMENT_STEPS, fiscalPartySchema, TAX_CODE_KEYS } from '@vendeya/shared';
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
    party: fiscalPartySchema,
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
  type: z.enum(['INVOICE', 'CREDIT_NOTE', 'DEBIT_NOTE', 'POS']).optional(),
  status: z.enum(['DRAFT', 'QUEUED', 'SENT', 'ACCEPTED', 'REJECTED', 'VOIDED']).optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  customerId: z.string().uuid().optional(),
  q: z.string().trim().max(60).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const IDEMPOTENCY_KEY = /^[A-Za-z0-9-]{16,64}$/;
