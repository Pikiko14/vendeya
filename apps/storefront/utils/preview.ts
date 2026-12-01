import {
  STORE_SOURCE,
  panelMessageSchema,
  parsePreviewDesign,
  previewSelectionSchema,
  readPreviewMessage,
  type PanelMessage,
  type PreviewMedia,
  type PreviewSelection,
  type StoreDesign,
  type StoreMessage,
} from '@vendeya/shared';
import type { StoreInfo, StoreSection } from '~/types/api';
import { safeMediaUrl } from './banner';

/**
 * Vista previa del editor visual (lado catálogo). Funciones puras: el plugin
 * plugins/preview.client.ts las conecta con window/postMessage.
 */

/** Lista blanca de orígenes del panel: NUXT_PUBLIC_PANEL_ORIGINS (coma) o, si está vacía, el propio origen. */
export function parseOrigins(raw: string | null | undefined, ownOrigin: string): string[] {
  const out = new Set<string>();
  for (const part of String(raw ?? '').split(',')) {
    const v = part.trim();
    if (!v) continue;
    try {
      const u = new URL(v);
      if ((u.protocol === 'https:' || u.protocol === 'http:') && u.origin === v.replace(/\/$/, '')) out.add(u.origin);
    } catch {
      /* origen inválido: se ignora */
    }
  }
  // El panel servido desde el mismo origen que el catálogo siempre es de confianza (frame-ancestors
  // ya incluye 'self'); así funciona igual con localhost, 127.0.0.1 o el dominio de Railway.
  if (/^https?:\/\//.test(ownOrigin)) out.add(ownOrigin);
  return [...out];
}

export type PreviewAction =
  | { kind: 'design'; design: StoreDesign; media: PreviewMedia | null }
  | { kind: 'invalid'; message: string }
  | { kind: 'select'; selected: PreviewSelection | null }
  | { kind: 'scrollTo'; sectionId: string }
  | null;

/** Traduce un evento `message` en una acción; null = ignorar (origen no permitido o mensaje inválido). */
export function handlePanelMessage(event: { origin: string; data: unknown }, allowed: readonly string[]): PreviewAction {
  const msg: PanelMessage | null = readPreviewMessage(panelMessageSchema, event, allowed);
  if (!msg) return null;
  if (msg.type === 'design') {
    const r = parsePreviewDesign(msg.design);
    return r.ok ? { kind: 'design', design: r.design, media: msg.media ?? null } : { kind: 'invalid', message: r.message };
  }
  if (msg.type === 'select') return { kind: 'select', selected: msg.selected };
  return { kind: 'scrollTo', sectionId: msg.sectionId };
}

/** Mensaje catálogo → panel sin el campo `source` (distributivo sobre la unión). */
export type StoreMessageBody = StoreMessage extends infer M ? (M extends StoreMessage ? Omit<M, 'source'> : never) : never;
export const storeMessage = (m: StoreMessageBody): StoreMessage => ({ source: STORE_SOURCE, ...m }) as StoreMessage;

/**
 * Aplica el borrador sobre la info pública: tokens, secciones y textos vienen del panel; productos,
 * categorías, zonas, sedes y demás siguen siendo los del API. Las imágenes salen de `media`
 * (URLs firmadas que envía el panel); si falta, se reutiliza la publicada con la misma clave.
 */
export function applyPreviewDesign(store: StoreInfo, design: StoreDesign, media: PreviewMedia | null | undefined): StoreInfo {
  const published = new Map(store.sections.map((s) => [s.id, s]));
  const sections: StoreSection[] = design.sections.map((s) => {
    const m = media?.sections?.[s.id];
    const pub = published.get(s.id);
    const mediaUrl = m && m.mediaUrl !== undefined ? m.mediaUrl : s.mediaKey && pub?.mediaKey === s.mediaKey ? (pub.mediaUrl ?? null) : null;
    const items = s.items?.map((it, i) => {
      const fromMedia = m?.items?.[i];
      const pubItem = pub?.items?.find((p) => p.mediaKey && p.mediaKey === it.mediaKey);
      return { ...it, mediaUrl: fromMedia !== undefined ? fromMedia : it.mediaKey ? (pubItem?.mediaUrl ?? null) : null };
    });
    // Banners (escritorio/móvil por índice), imagen móvil del hero y fondo de la sección: URLs firmadas
    // que envía el panel en `media`. Si faltan (undefined), se reutiliza lo publicado SOLO si la clave
    // coincide (el API público omite las claves, así que normalmente decide `media`); null = sin imagen.
    const pick = (fromMedia: string | null | undefined, fallback: () => string | null | undefined): string | null =>
      fromMedia !== undefined ? safeMediaUrl(fromMedia) : (safeMediaUrl(fallback()) ?? null);
    const slides = s.slides?.map((sl, i) => {
      const pubSlide = pub?.slides?.find((p) => p.mediaKey && p.mediaKey === sl.mediaKey);
      const pubMobile = sl.mediaKeyMobile ? pub?.slides?.find((p) => p.mediaKeyMobile && p.mediaKeyMobile === sl.mediaKeyMobile) : undefined;
      return {
        ...sl,
        mediaUrl: pick(m?.slides?.[i], () => pubSlide?.mediaUrl),
        mediaUrlMobile: sl.mediaKeyMobile ? pick(m?.slidesMobile?.[i], () => pubMobile?.mediaUrlMobile) : null,
        ...(pubSlide?.mediaWidth && pubSlide.mediaHeight ? { mediaWidth: pubSlide.mediaWidth, mediaHeight: pubSlide.mediaHeight } : {}),
      };
    });
    const mobileKey = s.hero?.mediaKeyMobile;
    const mediaUrlMobile = mobileKey ? pick(m?.mediaUrlMobile, () => (pub?.hero?.mediaKeyMobile === mobileKey ? pub.mediaUrlMobile : null)) : null;
    const bgKey = s.style?.bgMediaKey;
    const bgMediaUrl = bgKey ? pick(m?.bgMediaUrl, () => (pub?.style?.bgMediaKey === bgKey ? pub.bgMediaUrl : null)) : null;
    return { ...s, mediaUrl, mediaUrlMobile, bgMediaUrl, ...(items ? { items } : {}), ...(slides ? { slides } : {}) };
  });
  return {
    ...store,
    logoUrl: media && media.logoUrl !== undefined ? media.logoUrl : store.logoUrl,
    theme: { ...store.theme, tokens: design.tokens as unknown as Record<string, unknown> },
    sections,
    copy: design.copy ?? {},
  };
}

/** Selección a partir del elemento clicado (atributos data-vy-* que solo existen en vista previa). */
export function selectionFromElement(el: Element | null): PreviewSelection | null {
  const sec = el?.closest('[data-vy-section]');
  if (!sec) return null;
  const fieldEl = el!.closest('[data-vy-field]');
  const itemEl = el!.closest('[data-vy-item]');
  const raw: Record<string, unknown> = { sectionId: sec.getAttribute('data-vy-section') };
  if (fieldEl && sec.contains(fieldEl)) raw.field = fieldEl.getAttribute('data-vy-field');
  if (itemEl && sec.contains(itemEl)) raw.item = Number(itemEl.getAttribute('data-vy-item'));
  const r = previewSelectionSchema.safeParse(raw);
  return r.success ? r.data : null;
}

/** Selector CSS de un elemento seleccionado (valores ya validados por el esquema; se escapan igual). */
export function selectionSelector(sel: PreviewSelection, esc: (s: string) => string = (s) => s.replace(/["\\]/g, '')): string {
  let q = `[data-vy-section="${esc(sel.sectionId)}"]`;
  if (sel.item !== undefined) q += ` [data-vy-item="${sel.item}"]`;
  if (sel.field) q += ` [data-vy-field="${esc(sel.field)}"]`;
  return q;
}

/** Fuente del CSS personalizado en un borrador de la vista previa (solo si está activado). */
export function previewCssSource(design: Pick<StoreDesign, 'customCss'> | null | undefined): string {
  const c = design?.customCss;
  return c && c.enabled && typeof c.source === 'string' ? c.source : '';
}
