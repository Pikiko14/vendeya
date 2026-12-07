import {
  applyTemplate,
  contrastRatio,
  findTemplate,
  GLOBAL_TEXTS,
  isSampleTestimonial,
  readableOn,
  safeUrlSchema,
  SECTION_TEXTS,
  storeDesignSchema,
  type BannerSlide,
  type GlobalTextKey,
  type Role,
  type PreviewMedia,
  type SectionButton,
  type SectionType,
  type StoreDesign,
  type ThemeTokens,
  HERO_MIN_TEXT_OVERLAY as SHARED_HERO_MIN_TEXT_OVERLAY,
} from '@vendeya/shared';
import { cleanStyle, itemHasContent, MAX_ITEMS, newSection, SECTION_LABELS, sectionIdPrefix, toDesignPayload, type CustomCss, type EditableStyle, type EditableItem, type EditableSection, type EditableSlide } from './api';

/** Elementos fijos de la tienda (no son secciones). */
export const HEADER_ID = '@header';
export const FOOTER_ID = '@footer';
export type FixedLayer = typeof HEADER_ID | typeof FOOTER_ID;
export const isFixedLayer = (id: string | null | undefined): id is FixedLayer => id === HEADER_ID || id === FOOTER_ID;

/** Qué muestra el panel derecho: estilos globales, plantillas o una capa (sección/cabecera/pie). */
export type EditorView = { kind: 'global' } | { kind: 'css' } | { kind: 'layer'; id: string; field?: string; item?: number };

export const MAX_BUTTONS = 3;
export type InspectorTab = 'content' | 'style' | 'advanced';

// ───────────────────────── Validación (mismo esquema del API) ─────────────────────────

export interface DesignValidation {
  ok: boolean;
  /** Errores por campo. Claves: `{sectionId}.{ruta}` (p. ej. `hero.style.text`), `@tokens.{ruta}`, `@copy.{clave}`. */
  errors: Record<string, string>;
  /** Primer error (para mensajes generales). */
  first: { key: string; message: string } | null;
}

/**
 * Valida el diseño en el navegador con `storeDesignSchema` (el mismo del backend) para mostrar
 * los errores junto a cada campo y bloquear el guardado/publicación de diseños inválidos.
 */
export function validateDesign(
  tokens: ThemeTokens,
  sections: EditableSection[],
  copy: Record<string, string | undefined>,
  customCss?: CustomCss | null,
): DesignValidation {
  const payload = toDesignPayload(tokens, sections, copy, { keepEmptyItems: true, customCss });
  const r = storeDesignSchema.safeParse(payload);
  // Reglas del editor más estrictas que el esquema: enlaces externos de banners solo con https.
  const extra: Record<string, string> = {};
  for (const s of sections) {
    // Testimonios de ejemplo (de la IA): no se publican visibles hasta poner opiniones reales.
    if (s.type === 'testimonials' && s.enabled !== false) {
      const i = (s.items ?? []).findIndex((it) => isSampleTestimonial(it));
      if (i >= 0) extra[`${s.id}.items.${i}.title`] = 'Reemplaza este texto de ejemplo por la opinión real de un cliente (o oculta la sección)';
    }
    if (s.type !== 'imageBanner') continue;
    (s.slides ?? []).forEach((b, i) => {
      if (b.linkAction !== 'url') return;
      const e = slideUrlError(b.url);
      if (e) extra[`${s.id}.slides.${i}.url`] = e;
    });
  }
  if (r.success) {
    // Los elementos vacíos no se envían, pero el límite aplica a los que tienen contenido.
    const errors: Record<string, string> = { ...extra };
    for (const s of sections) if ((s.items ?? []).filter(itemHasContent).length > MAX_ITEMS) errors[`${s.id}.items`] = `Máximo ${MAX_ITEMS} elementos`;
    const keys = Object.keys(errors);
    return { ok: !keys.length, errors, first: keys.length ? { key: keys[0]!, message: errors[keys[0]!]! } : null };
  }
  const errors: Record<string, string> = { ...extra };
  for (const issue of r.error.issues) {
    const [root, idx, ...rest] = issue.path;
    let key: string;
    if (root === 'sections' && typeof idx === 'number' && sections[idx]) key = [sections[idx].id, ...rest].join('.');
    else if (root === 'sections') key = '@sections';
    else if (root === 'tokens' || root === 'copy') key = [`@${root}`, ...(idx !== undefined ? [idx] : []), ...rest].join('.');
    else if (root === 'customCss') key = '@customCss';
    else key = '@design';
    if (!errors[key]) errors[key] = issue.message === 'Required' ? 'Obligatorio' : issue.message;
  }
  const first = Object.entries(errors)[0];
  return { ok: false, errors, first: first ? { key: first[0], message: first[1] } : null };
}

/** Errores que pertenecen a una capa (sección, `@header` / `@footer` → textos globales y tokens). */
export function errorsFor(errors: Record<string, string>, layerId: string): Record<string, string> {
  const out: Record<string, string> = {};
  const prefix = isFixedLayer(layerId) ? '@copy.' : `${layerId}.`;
  for (const [k, v] of Object.entries(errors)) {
    if (k === layerId) out[''] = v;
    else if (k.startsWith(prefix)) out[k.slice(prefix.length)] = v;
    // El navbar vive en los tokens pero se edita en la cabecera.
    else if (layerId === '@header' && k.startsWith('@tokens.header.')) out[k.slice('@tokens.'.length)] = v;
  }
  return out;
}

export function errorCount(errors: Record<string, string>, layerId: string): number {
  return Object.keys(errorsFor(errors, layerId)).length;
}

/** Nombre legible de un error para el resumen. */
export function describeErrorKey(key: string, sections: EditableSection[]): string {
  if (key.startsWith('@customCss')) return 'CSS personalizado';
  if (key.startsWith('@tokens.header')) return 'Cabecera (navbar)';
  if (key.startsWith('@tokens')) return 'Estilos globales';
  if (key.startsWith('@copy')) return 'Textos de la tienda';
  if (key.startsWith('@')) return 'Diseño';
  const id = key.split('.')[0];
  const s = sections.find((x) => x.id === id);
  return s ? layerLabel(s) : 'Sección';
}

// ───────────────────────── Vista previa ─────────────────────────

/**
 * URLs firmadas para dibujar el borrador en la vista previa. Los índices de `items` coinciden
 * con los elementos que se envían (sin los vacíos).
 */
export function buildPreviewMedia(sections: EditableSection[], logoUrl: string | null | undefined): PreviewMedia {
  const okUrl = (u: string | null | undefined) => (u && (/^https?:\/\//i.test(u) || u.startsWith('/')) && u.length <= 2000 ? u : null);
  const out: NonNullable<PreviewMedia['sections']> = {};
  for (const s of sections) {
    const items = (s.items ?? []).filter(itemHasContent).slice(0, MAX_ITEMS).map((i) => okUrl(i.mediaUrl));
    const mediaUrl = okUrl(s.mediaUrl);
    const x = s as EditableSection & { mediaUrlMobile?: string | null; hero?: { mediaUrlMobile?: string | null }; style?: { bgMediaUrl?: string | null }; bgMediaUrl?: string | null; slides?: Array<{ mediaUrl?: string | null; mediaUrlMobile?: string | null }> };
    const mediaUrlMobile = okUrl(x.mediaUrlMobile ?? x.hero?.mediaUrlMobile);
    const bgMediaUrl = okUrl(x.bgMediaUrl ?? x.style?.bgMediaUrl);
    const slides = (x.slides ?? []).slice(0, 8).map((b) => okUrl(b.mediaUrl));
    const slidesMobile = (x.slides ?? []).slice(0, 8).map((b) => okUrl(b.mediaUrlMobile));
    if (mediaUrl || mediaUrlMobile || bgMediaUrl || items.some(Boolean) || slides.some(Boolean)) {
      out[s.id] = {
        mediaUrl,
        ...(mediaUrlMobile ? { mediaUrlMobile } : {}),
        ...(bgMediaUrl ? { bgMediaUrl } : {}),
        ...(items.length ? { items } : {}),
        ...(slides.length ? { slides, slidesMobile } : {}),
      };
    }
  }
  return { logoUrl: okUrl(logoUrl), sections: out };
}

// ───────────────────────── Capas y secciones ─────────────────────────

export function layerLabel(s: Pick<EditableSection, 'type' | 'title'>): string {
  return s.title?.trim() || SECTION_LABELS[s.type].split(' (')[0]!;
}

/** Siguiente identificador libre `{prefix}-{n}` (formato permitido por el esquema). */
export function nextId(prefix: string, taken: Iterable<string | undefined>): string {
  const set = new Set(taken);
  let n = 1;
  while (set.has(`${prefix}-${n}`)) n++;
  return `${prefix}-${n}`.slice(0, 40);
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** Copia una sección con un id nuevo (y elementos con ids nuevos). */
export function duplicateSection(s: EditableSection, existing: { id: string }[]): EditableSection {
  const copy = clone(s);
  copy.id = nextId(sectionIdPrefix(s.type), existing.map((x) => x.id));
  if (copy.items) copy.items = copy.items.map((it, i) => ({ ...it, id: `item-${i + 1}` }));
  return copy;
}

/**
 * Restablece una sección a la versión de la plantilla actual (mismo tipo), o a los valores
 * iniciales si la plantilla no la incluye. Conserva el id y la visibilidad.
 */
export function resetSection(s: EditableSection, tokens: Pick<ThemeTokens, 'preset'>): EditableSection {
  const tpl = tokens.preset ? findTemplate(tokens.preset) : undefined;
  const base = (tpl?.sections.find((x) => x.type === s.type) as EditableSection | undefined) ?? newSection(s.type, []);
  return { ...clone(base), id: s.id, enabled: s.enabled };
}

/** ¿Hay una versión de plantilla para restablecer esta sección? */
export function templateHasSection(type: SectionType, tokens: Pick<ThemeTokens, 'preset'>): boolean {
  return !!(tokens.preset && findTemplate(tokens.preset)?.sections.some((x) => x.type === type));
}

/** Vuelve a aplicar la plantilla de la que partió la tienda (sin conservar contenido ni colores). */
export function resetToTemplate(tokens: ThemeTokens, sections: EditableSection[]): { tokens: ThemeTokens; sections: EditableSection[] } | null {
  const tpl = tokens.preset ? findTemplate(tokens.preset) : undefined;
  if (!tpl) return null;
  return applyTemplate(tpl, { tokens: clone(tokens), sections: clone(sections) }, { keepColors: false, keepContent: false });
}

/** Convierte el botón antiguo (`ctaLabel`) en un botón editable. */
export function convertCtaToButtons(s: EditableSection): void {
  const label = s.ctaLabel?.trim();
  if (!label) return;
  const btn: SectionButton = { id: 'btn-1', label: label.slice(0, 30), action: s.type === 'whatsapp' ? 'whatsapp' : 'products', variant: 'primary' };
  if (s.type === 'whatsapp') btn.icon = 'message-circle';
  s.buttons = [btn, ...(s.buttons ?? [])].slice(0, MAX_BUTTONS);
  delete s.ctaLabel;
}

export function newButton(existing: SectionButton[] | undefined): SectionButton {
  return { id: nextId('btn', (existing ?? []).map((b) => b.id)), label: 'Ver más', action: 'products', variant: existing?.length ? 'outline' : 'primary' };
}

export function newItem(existing: EditableItem[] | undefined, base: Partial<EditableItem> = {}): EditableItem {
  return { id: nextId('item', (existing ?? []).map((i) => i.id)), title: '', ...base };
}

/** Mueve un elemento de una lista (devuelve una lista nueva). */
export function moveInList<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
  const next = [...list];
  const [m] = next.splice(from, 1);
  next.splice(to, 0, m!);
  return next;
}

// ───────────────────────── Estilo de sección ─────────────────────────

/**
 * Cambia una clave del estilo propio de una sección (vacío = quitar). Conserva la URL firmada de
 * la imagen de fondo solo para la vista previa (`cleanSections` la quita antes de guardar).
 */
export function setSectionStyle<K extends keyof EditableStyle>(s: EditableSection, k: K, v: EditableStyle[K] | undefined): void {
  const next: EditableStyle = { ...(s.style ?? {}) };
  if (v === undefined) delete next[k];
  else next[k] = v;
  const url = next.bgMediaUrl;
  const clean: EditableStyle | undefined = cleanStyle(next);
  if (clean && url && clean.bgMediaKey) clean.bgMediaUrl = url;
  if (clean) s.style = clean;
  else delete s.style;
}

/** Espacio de un lado: el propio, o el vertical común heredado (`paddingY`). */
export const paddingOf = (st: EditableStyle | undefined, side: 'top' | 'bottom') => (side === 'top' ? st?.paddingTop : st?.paddingBottom) ?? st?.paddingY;

/** Fija el espacio de un lado; convierte el `paddingY` común en arriba/abajo independientes. */
export function setPadding(s: EditableSection, side: 'top' | 'bottom', v: EditableStyle['paddingTop']): void {
  const st = s.style ?? {};
  if (st.paddingY) {
    const y = st.paddingY;
    if (!st.paddingTop) setSectionStyle(s, 'paddingTop', y);
    if (!st.paddingBottom) setSectionStyle(s, 'paddingBottom', y);
    setSectionStyle(s, 'paddingY', undefined);
  }
  setSectionStyle(s, side === 'top' ? 'paddingTop' : 'paddingBottom', v);
}

// ───────────────────────── Banner de imagen ─────────────────────────

export const MAX_SLIDES = 8;

/** Banner nuevo a partir de una imagen recién subida (el texto alternativo lo escribe el comercio). */
export function newSlide(existing: { id: string }[] | undefined, media: { key: string; url?: string | null }): EditableSlide {
  return {
    id: nextId('slide', (existing ?? []).map((b) => b.id)),
    mediaKey: media.key,
    mediaUrl: media.url ?? null,
    alt: '',
    fit: 'natural',
    focalX: 50,
    focalY: 50,
    linkAction: 'none',
  };
}

/** Copia un banner con un id nuevo (se inserta justo después). */
export function duplicateSlide(list: EditableSlide[], i: number): EditableSlide[] {
  const b = list[i];
  if (!b || list.length >= MAX_SLIDES) return list;
  const next = [...list];
  next.splice(i + 1, 0, { ...clone(b), id: nextId('slide', list.map((x) => x.id)) });
  return next;
}

/** Punto focal (0-100 %, enteros) a partir de un clic sobre la miniatura. */
export function focalFromPoint(clientX: number, clientY: number, rect: { left: number; top: number; width: number; height: number }): { focalX: number; focalY: number } {
  const pct = (v: number, size: number) => Math.max(0, Math.min(100, Math.round((v / (size || 1)) * 100)));
  return { focalX: pct(clientX - rect.left, rect.width), focalY: pct(clientY - rect.top, rect.height) };
}

/** Enlace externo de un banner: https obligatorio y sin trucos (mismo esquema del API). Devuelve el error o null. */
export function slideUrlError(url: string | undefined): string | null {
  const v = (url ?? '').trim();
  if (!v) return 'Escribe el enlace';
  if (!/^https:\/\//i.test(v)) return 'El enlace debe empezar por https://';
  const r = safeUrlSchema.safeParse(v);
  return r.success ? null : (r.error.issues[0]?.message ?? 'Enlace inválido');
}

/** Errores de un banner (texto alternativo, imagen y enlace) para mostrarlos junto a cada campo. */
export function slideIssues(b: Partial<BannerSlide>): Record<string, string> {
  const out: Record<string, string> = {};
  if (!b.mediaKey) out.mediaKey = 'Sube la imagen de escritorio';
  const alt = (b.alt ?? '').trim();
  if (alt.length < 3) out.alt = 'Describe la imagen en pocas palabras (mínimo 3 caracteres)';
  else if (alt.length > 160) out.alt = 'Máximo 160 caracteres';
  if (b.linkAction === 'url') {
    const e = slideUrlError(b.url);
    if (e) out.url = e;
  }
  if (b.linkAction === 'category' && !b.category) out.category = 'Elige la categoría';
  if (b.linkAction === 'product' && !b.product) out.product = 'Elige el producto';
  return out;
}

/** ¿La imagen es ancha (proporción de banner)? Sirve para sugerir «mostrar solo la imagen». */
export const isWideImage = (w: number, h: number) => w > 0 && h > 0 && w / h >= 2.2;

// ───────────────────────── Hero: capa y contraste ─────────────────────────

/**
 * Opacidad mínima (%) de la capa cuando hay texto visible sobre una imagen. Debe coincidir con la que
 * aplica el catálogo; el panel solo la anuncia.
 */
/** Mínimo de opacidad con texto sobre imagen: mismo valor que aplica el catálogo (shared). */
export const HERO_MIN_TEXT_OVERLAY = SHARED_HERO_MIN_TEXT_OVERLAY;

/** Mezcla `top` sobre `bottom` con opacidad `alpha` (0-1). */
export function blendHex(top: string, bottom: string, alpha: number): string {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const a = p(top);
  const b = p(bottom);
  return `#${a.map((v, i) => Math.round(v * alpha + b[i]! * (1 - alpha)).toString(16).padStart(2, '0')).join('')}`;
}

/**
 * Contraste del texto del hero sobre la capa de color + imagen. Como la imagen puede tener zonas
 * blancas o negras, se toma el peor caso de ambos extremos. Con texto visible se usa al menos la
 * opacidad mínima que aplica el catálogo.
 */
export function heroOverlayContrast(overlay: string, opacity: number, opts: { hasImage: boolean; textVisible: boolean }) {
  const effective = opts.hasImage && opts.textVisible ? Math.max(opacity, HERO_MIN_TEXT_OVERLAY) : opacity;
  const a = Math.max(0, Math.min(90, effective)) / 100;
  const text = readableOn(overlay);
  const bgs = opts.hasImage ? [blendHex(overlay, '#000000', a), blendHex(overlay, '#ffffff', a)] : [overlay];
  const info = contrastInfo(text, bgs, 4.5);
  return { ...info, text, effective, raised: effective > opacity };
}

// ───────────────────────── CSS personalizado ─────────────────────────

export type CssAccess = 'ok' | 'plan' | 'role';
/** Quién puede editar el CSS: dueño o administrador y plan Pro / Distribuidor. */
export function customCssAccess(can: (f: 'customCss') => boolean, role: Role | null): CssAccess {
  if (role !== 'OWNER' && role !== 'ADMIN') return 'role';
  return can('customCss') ? 'ok' : 'plan';
}

// ───────────────────────── Textos internos ─────────────────────────

/** Textos internos editables de un tipo (sin los que ya son campos propios de la sección). */
export function sectionTextKeys(type: SectionType): { key: string; def: string }[] {
  return Object.entries(SECTION_TEXTS[type] as Record<string, string>)
    .filter(([k]) => k !== 'eyebrow')
    .map(([key, def]) => ({ key, def }));
}

/** Escribe un texto interno; vacío = restablecer (se borra la clave). */
export function setSectionText(s: EditableSection, key: string, value: string): void {
  const texts = { ...(s.texts ?? {}) };
  if (value === '') delete texts[key];
  else texts[key] = value;
  if (Object.keys(texts).length) s.texts = texts;
  else delete s.texts;
}

export function setGlobalText(copy: Record<string, string>, key: GlobalTextKey, value: string): void {
  if (value === '') delete copy[key];
  else copy[key] = value;
}

export const HEADER_TEXT_KEYS: GlobalTextKey[] = ['searchPlaceholder', 'cartTitle', 'emptyCart', 'checkoutCta', 'addToCart', 'soldOut', 'whatsappFab'];
export const FOOTER_TEXT_KEYS: GlobalTextKey[] = ['footerAbout', 'footerNote'];
export const globalDefault = (k: GlobalTextKey) => GLOBAL_TEXTS[k];

export const TEXT_LABELS: Record<string, string> = {
  openNow: 'Etiqueta «abierto»',
  closedNow: 'Etiqueta «cerrado»',
  deliveryFrom: 'Domicilios desde',
  eta: 'Tiempo de entrega',
  viewAll: 'Enlace «ver todo»',
  empty: 'Mensaje sin productos',
  endsIn: 'Cuenta regresiva',
  ended: 'Oferta terminada',
  viewProducts: 'Enlace «ver productos»',
  hoursTitle: 'Título de horario',
  zonesTitle: 'Título de domicilios',
  paymentsTitle: 'Título de medios de pago',
  contactTitle: 'Título de contacto',
  locationsTitle: 'Título de sedes',
  closed: 'Día cerrado',
  today: 'Etiqueta «hoy»',
  free: 'Domicilio gratis',
  searchPlaceholder: 'Texto del buscador',
  allFilter: 'Filtro «todo»',
  loadMore: 'Botón «ver más»',
  cartTitle: 'Título del carrito',
  emptyCart: 'Carrito vacío',
  checkoutCta: 'Botón de finalizar pedido',
  addToCart: 'Botón de agregar',
  soldOut: 'Producto agotado',
  whatsappFab: 'Botón flotante de WhatsApp',
  footerAbout: 'Texto «sobre nosotros»',
  footerNote: 'Nota final',
};

// ───────────────────────── Contraste ─────────────────────────

/** Contraste mínimo de `fg` contra todos los fondos (p. ej. ambos extremos de un degradado). */
export function contrastInfo(fg: string, backgrounds: string[], min: number): { ratio: number; pass: boolean } {
  const ratio = backgrounds.length ? Math.min(...backgrounds.map((b) => contrastRatio(fg, b))) : 21;
  return { ratio: Math.round(ratio * 100) / 100, pass: ratio >= min };
}

/** Color de texto efectivo de un estilo propio (el elegido o blanco/negro automático). */
export const effectiveText = (st: { bg?: string; text?: string }) => st.text ?? (st.bg ? readableOn(st.bg) : undefined);

// ───────────────────────── Selección desde la vista previa ─────────────────────────

/** Pestaña del inspector que corresponde a un campo seleccionado en la vista previa. */
export function tabForField(field: string | undefined): InspectorTab {
  if (!field) return 'content';
  if (/^(style|variant|background)\b/.test(field)) return 'style';
  return 'content';
}

/** Selector CSS candidato(s) para enfocar el campo pedido en el inspector. */
export function fieldSelectors(field: string | undefined, item: number | undefined): string[] {
  const sel: string[] = [];
  const esc = (v: string) => v.replace(/["\\]/g, '');
  if (field && item !== undefined) sel.push(`[data-field="items.${item}.${esc(field)}"]`, `[data-field="${esc(field)}.${item}"]`);
  if (field) sel.push(`[data-field="${esc(field)}"]`, `[data-field^="${esc(field)}."]`, `[data-field^="${esc(field.split('.')[0]!)}"]`);
  if (item !== undefined) sel.push(`[data-item="${item}"]`);
  return sel;
}

export type { StoreDesign };
