import {
  applyTemplate,
  contrastRatio,
  findTemplate,
  GLOBAL_TEXTS,
  readableOn,
  SECTION_TEXTS,
  storeDesignSchema,
  type GlobalTextKey,
  type PreviewMedia,
  type SectionButton,
  type SectionType,
  type StoreDesign,
  type ThemeTokens,
} from '@vendeya/shared';
import { itemHasContent, MAX_ITEMS, newSection, SECTION_LABELS, toDesignPayload, type EditableItem, type EditableSection } from './api';

/** Elementos fijos de la tienda (no son secciones). */
export const HEADER_ID = '@header';
export const FOOTER_ID = '@footer';
export type FixedLayer = typeof HEADER_ID | typeof FOOTER_ID;
export const isFixedLayer = (id: string | null | undefined): id is FixedLayer => id === HEADER_ID || id === FOOTER_ID;

/** Qué muestra el panel derecho: estilos globales, plantillas o una capa (sección/cabecera/pie). */
export type EditorView = { kind: 'global' } | { kind: 'layer'; id: string; field?: string; item?: number };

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
export function validateDesign(tokens: ThemeTokens, sections: EditableSection[], copy: Record<string, string | undefined>): DesignValidation {
  const payload = toDesignPayload(tokens, sections, copy, { keepEmptyItems: true });
  const r = storeDesignSchema.safeParse(payload);
  if (r.success) {
    // Los elementos vacíos no se envían, pero el límite aplica a los que tienen contenido.
    const errors: Record<string, string> = {};
    for (const s of sections) if ((s.items ?? []).filter(itemHasContent).length > MAX_ITEMS) errors[`${s.id}.items`] = `Máximo ${MAX_ITEMS} elementos`;
    const keys = Object.keys(errors);
    return { ok: !keys.length, errors, first: keys.length ? { key: keys[0]!, message: errors[keys[0]!]! } : null };
  }
  const errors: Record<string, string> = {};
  for (const issue of r.error.issues) {
    const [root, idx, ...rest] = issue.path;
    let key: string;
    if (root === 'sections' && typeof idx === 'number' && sections[idx]) key = [sections[idx].id, ...rest].join('.');
    else if (root === 'sections') key = '@sections';
    else if (root === 'tokens' || root === 'copy') key = [`@${root}`, ...(idx !== undefined ? [idx] : []), ...rest].join('.');
    else key = '@design';
    if (!errors[key]) errors[key] = issue.message;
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
    if (mediaUrl || items.some(Boolean)) out[s.id] = { mediaUrl, ...(items.length ? { items } : {}) };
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
  copy.id = nextId(s.type, existing.map((x) => x.id));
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
