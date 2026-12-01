import { z } from 'zod';
import { storeDesignSchema, type StoreDesign } from './theme';

/**
 * Protocolo de vista previa del editor visual.
 *
 * El panel incrusta el catálogo real en un iframe (`/t/{slug}?vy_preview=1`) y le envía el BORRADOR
 * por postMessage; el catálogo lo valida con el mismo esquema Zod del backend antes de dibujarlo y
 * nunca lo persiste. Al hacer clic sobre un elemento, el catálogo responde qué se seleccionó.
 * Ambos lados verifican `event.origin` contra una lista blanca y el `source` del mensaje.
 */

export const PREVIEW_QUERY = 'vy_preview';
export const PANEL_SOURCE = 'vendeya-panel';
export const STORE_SOURCE = 'vendeya-store';

/** Elemento seleccionable: una sección (o '@header' / '@footer'), opcionalmente un campo y un ítem. */
export const previewSelectionSchema = z
  .object({
    sectionId: z.string().regex(/^(@header|@footer|[a-z0-9-]{1,40})$/),
    field: z.string().regex(/^[a-zA-Z][a-zA-Z0-9.]{0,40}$/).optional(),
    item: z.number().int().min(0).max(11).optional(),
  })
  .strict();
export type PreviewSelection = z.infer<typeof previewSelectionSchema>;

export const PREVIEW_DEVICES = ['mobile', 'tablet', 'desktop'] as const;
export type PreviewDevice = (typeof PREVIEW_DEVICES)[number];

/** URLs firmadas que acompañan al borrador solo para dibujar (http/https o ruta propia). */
const mediaUrl = z
  .string()
  .max(2000)
  .refine((v) => /^https?:\/\//i.test(v) || v.startsWith('/'), 'URL de imagen inválida')
  .nullable()
  .optional();
const previewMediaSchema = z
  .object({
    logoUrl: mediaUrl,
    sections: z
      .record(
        z.string().regex(/^[a-z0-9-]{1,40}$/),
        z
          .object({
            mediaUrl,
            /** Imagen móvil del hero y fondo de la sección. */
            mediaUrlMobile: mediaUrl,
            bgMediaUrl: mediaUrl,
            items: z.array(mediaUrl).max(12).optional(),
            /** Banners de imagen (escritorio y móvil), por índice. */
            slides: z.array(mediaUrl).max(8).optional(),
            slidesMobile: z.array(mediaUrl).max(8).optional(),
          })
          .strict(),
      )
      .optional(),
  })
  .strict();
export type PreviewMedia = z.infer<typeof previewMediaSchema>;

/** Mensajes panel → catálogo. */
export const panelMessageSchema = z.discriminatedUnion('type', [
  z.object({ source: z.literal(PANEL_SOURCE), type: z.literal('design'), design: z.unknown(), media: previewMediaSchema.optional() }).strict(),
  z.object({ source: z.literal(PANEL_SOURCE), type: z.literal('select'), selected: previewSelectionSchema.nullable() }).strict(),
  z.object({ source: z.literal(PANEL_SOURCE), type: z.literal('scrollTo'), sectionId: z.string().regex(/^(@header|@footer|[a-z0-9-]{1,40})$/) }).strict(),
]);
export type PanelMessage = z.infer<typeof panelMessageSchema>;

/** Mensajes catálogo → panel. */
export const storeMessageSchema = z.discriminatedUnion('type', [
  z.object({ source: z.literal(STORE_SOURCE), type: z.literal('ready') }).strict(),
  z.object({ source: z.literal(STORE_SOURCE), type: z.literal('select'), selected: previewSelectionSchema }).strict(),
  z.object({ source: z.literal(STORE_SOURCE), type: z.literal('invalid'), message: z.string().max(300) }).strict(),
]);
export type StoreMessage = z.infer<typeof storeMessageSchema>;

/**
 * Valida un mensaje recibido. Devuelve null si el origen no está permitido o el contenido no
 * cumple el esquema (en ese caso se ignora en silencio).
 */
export function readPreviewMessage<T>(schema: z.ZodType<T>, event: { origin: string; data: unknown }, allowedOrigins: readonly string[]): T | null {
  if (!allowedOrigins.includes(event.origin)) return null;
  const r = schema.safeParse(event.data);
  return r.success ? r.data : null;
}

/** Valida el borrador recibido por la vista previa con el MISMO esquema del backend. */
export function parsePreviewDesign(raw: unknown): { ok: true; design: StoreDesign } | { ok: false; message: string } {
  const r = storeDesignSchema.safeParse(raw);
  if (r.success) return { ok: true, design: r.data };
  const first = r.error.issues[0];
  return { ok: false, message: first ? `${first.path.join('.')}: ${first.message}`.slice(0, 300) : 'Diseño inválido' };
}
