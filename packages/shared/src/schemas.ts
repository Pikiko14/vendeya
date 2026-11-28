import { z } from 'zod';

export const LIMITS = {
  maxItemsPerOrder: 60,
  maxQtyPerItem: 9999,
  maxOrderTotalCOP: 200_000_000,
  maxPendingOrdersPerPhone: 3,
  maxImageBytes: 5 * 1024 * 1024,
  maxImportRows: 5000,
  maxCampaignRecipientsPerSend: 10_000,
  maxMessageLength: 4096,
  reservationMinutesDefault: 30,
} as const;

export const phoneSchema = z
  .string()
  .trim()
  .regex(/^\+?[0-9 ()-]{7,20}$/, 'Celular inválido');

export const publicOrderItemSchema = z
  .object({
    variantId: z.string().uuid(),
    saleUnitId: z.string().uuid().optional(),
    quantity: z.number().int().min(1).max(LIMITS.maxQtyPerItem),
  })
  .strict();

/** Pedido desde el catálogo público: el cliente NUNCA envía precios ni totales. */
export const publicOrderSchema = z
  .object({
    items: z.array(publicOrderItemSchema).min(1).max(LIMITS.maxItemsPerOrder),
    customer: z
      .object({
        name: z.string().trim().min(2).max(80),
        phone: phoneSchema,
      })
      .strict(),
    delivery: z
      .object({
        type: z.enum(['DELIVERY', 'PICKUP']),
        zoneId: z.string().uuid().optional(),
        address: z.string().trim().max(200).optional(),
        neighborhood: z.string().trim().max(80).optional(),
        locationId: z.string().uuid().optional(),
        scheduledFor: z.string().datetime().optional(),
      })
      .strict(),
    paymentMethod: z.enum(['BRE_B', 'NEQUI', 'DAVIPLATA', 'TRANSFER', 'CASH_ON_DELIVERY', 'ONLINE']),
    notes: z.string().trim().max(300).optional(),
    consents: z
      .object({
        dataPolicy: z.literal(true, { errorMap: () => ({ message: 'Debes aceptar la política de datos' }) }),
        marketing: z.boolean().default(false),
      })
      .strict(),
    captchaToken: z.string().max(4096).optional(),
  })
  .strict();

export type PublicOrderInput = z.infer<typeof publicOrderSchema>;
