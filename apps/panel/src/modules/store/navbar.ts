import {
  contrastRatio,
  findTemplate,
  readableOn,
  type HEADER_CTAS,
  type HEADER_HEIGHTS,
  type HEADER_LAYOUTS,
  type HEADER_SEARCH,
  type HEADER_SURFACES,
  type HeaderOptions,
  type LOGO_SIZES,
  type NAV_STYLES,
  type Palette,
  type ThemeTokens,
} from '@vendeya/shared';

type HeaderLayout = (typeof HEADER_LAYOUTS)[number];
type HeaderSurface = (typeof HEADER_SURFACES)[number];
type HeaderHeight = (typeof HEADER_HEIGHTS)[number];
type LogoSize = (typeof LOGO_SIZES)[number];
type NavStyle = (typeof NAV_STYLES)[number];
type HeaderSearch = (typeof HEADER_SEARCH)[number];
type HeaderCta = (typeof HEADER_CTAS)[number];

// ─────────── Etiquetas (Record por enum: el typecheck exige una por valor) ───────────

export const HEADER_LAYOUT_LABELS: Record<HeaderLayout, string> = { inline: 'En línea', centered: 'Logo al centro', stacked: 'Dos filas', split: 'Dividido', search: 'Buscador' };
export const HEADER_LAYOUT_DESCRIPTIONS: Record<HeaderLayout, string> = {
  inline: 'Logo a la izquierda, menú y acciones en la misma fila',
  centered: 'Logo al centro con el menú a un lado',
  stacked: 'Logo arriba y el menú en una segunda fila',
  split: 'Menú a la izquierda, logo al centro y acciones a la derecha',
  search: 'Barra de búsqueda grande en el centro, ideal para catálogos extensos',
};
export const HEADER_SURFACE_LABELS: Record<HeaderSurface, string> = {
  auto: 'Según el estilo',
  solid: 'Fondo de la tienda',
  surface: 'Superficie',
  primary: 'Color principal',
  accent: 'Acento',
  dark: 'Oscuro',
  glass: 'Vidrio',
};
export const HEADER_HEIGHT_LABELS: Record<HeaderHeight, string> = { compact: 'Compacta', normal: 'Normal', tall: 'Alta' };
export const LOGO_SIZE_LABELS: Record<LogoSize, string> = { sm: 'Pequeño', md: 'Mediano', lg: 'Grande' };
export const NAV_STYLE_LABELS: Record<NavStyle, string> = { plain: 'Texto', pill: 'Píldoras', underline: 'Subrayado', none: 'Sin menú' };
export const HEADER_SEARCH_LABELS: Record<HeaderSearch, string> = { icon: 'Ícono', bar: 'Barra', none: 'Sin buscador' };
export const HEADER_CTA_LABELS: Record<HeaderCta, string> = { none: 'Sin botón', whatsapp: 'WhatsApp', products: 'Ver productos' };
/** Texto del botón cuando el comercio no escribe uno. */
export const HEADER_CTA_DEFAULTS: Record<Exclude<HeaderCta, 'none'>, string> = { whatsapp: 'Escríbenos', products: 'Comprar' };

// ─────────── Valores efectivos ───────────

export type ResolvedHeader = Required<Omit<HeaderOptions, 'ctaLabel'>> & { ctaLabel: string };

/**
 * Navbar efectivo: lo que el comercio eligió y, en lo demás, lo que sugiere el estilo de cabecera
 * (`headerStyle`). Es una aproximación para el editor y las miniaturas; la tienda tiene la suya.
 */
export function resolveHeader(t: Pick<ThemeTokens, 'headerStyle'> & { header?: HeaderOptions }): ResolvedHeader {
  const hs = t.headerStyle;
  const h = t.header ?? {};
  const cta = h.cta ?? 'none';
  return {
    layout: h.layout ?? (hs === 'centered' ? 'centered' : hs === 'split' ? 'split' : 'inline'),
    surface: h.surface ?? 'auto',
    height: h.height ?? (hs === 'bold' ? 'tall' : hs === 'minimal' ? 'compact' : 'normal'),
    logoSize: h.logoSize ?? 'md',
    showName: h.showName ?? true,
    navStyle: h.navStyle ?? (hs === 'split' || hs === 'floating' || hs === 'transparent' ? 'plain' : 'none'),
    navUppercase: h.navUppercase ?? false,
    search: h.search ?? 'icon',
    cta,
    ctaLabel: h.ctaLabel ?? (cta === 'none' ? '' : HEADER_CTA_DEFAULTS[cta]),
    sticky: h.sticky ?? true,
    divider: h.divider ?? !(hs === 'minimal' || hs === 'bold' || hs === 'floating' || hs === 'transparent'),
  };
}

/** Fondo y texto de una superficie elegida; null = 'auto' (decide el estilo de cabecera). */
export function surfaceCss(surface: HeaderSurface, p: Palette, dark = false): Record<string, string> | null {
  switch (surface) {
    case 'solid':
      return { background: p.background, color: p.text };
    case 'surface':
      return { background: p.surface, color: p.text };
    case 'primary':
      return { background: p.primary, color: p.onPrimary };
    case 'accent':
      return { background: p.accent, color: p.onAccent };
    case 'dark':
      return { background: '#111827', color: '#ffffff' };
    case 'glass':
      return dark
        ? { background: 'rgb(24 24 27 / .62)', color: '#ffffff', backdropFilter: 'blur(10px)' }
        : { background: 'rgb(255 255 255 / .72)', color: '#111827', backdropFilter: 'blur(10px)' };
    default:
      return null;
  }
}

/** Color de fondo sólido de una superficie (para medir contraste); null si es translúcida o automática. */
export function surfaceColor(surface: HeaderSurface, p: Palette): string | null {
  if (surface === 'primary') return p.primary;
  if (surface === 'accent') return p.accent;
  if (surface === 'dark') return '#111827';
  if (surface === 'solid') return p.background;
  if (surface === 'surface') return p.surface;
  return null;
}

/** Contraste del texto (blanco o casi negro) sobre la superficie; null si no aplica. */
export function surfaceContrast(surface: HeaderSurface, p: Palette): { ratio: number; ok: boolean } | null {
  const bg = surfaceColor(surface, p);
  if (!bg) return null;
  const ratio = contrastRatio(readableOn(bg), bg);
  return { ratio: Math.round(ratio * 10) / 10, ok: ratio >= 4.5 };
}

// ─────────── Edición y restablecer ───────────

type HeaderKey = keyof HeaderOptions;

/** Navbar de la plantilla de la que partió el diseño (o vacío). */
export function templateHeader(t: Pick<ThemeTokens, 'preset'>): HeaderOptions {
  const tpl = t.preset ? findTemplate(t.preset) : undefined;
  return { ...((tpl?.tokens as { header?: HeaderOptions } | undefined)?.header ?? {}) };
}

/** Cambia un campo del navbar (undefined o '' = quitarlo). Reemplaza el objeto para que Vue lo note. */
export function setHeaderField<K extends HeaderKey>(t: ThemeTokens, k: K, v: HeaderOptions[K] | undefined) {
  const next: HeaderOptions = { ...(t.header ?? {}) };
  if (v === undefined || v === '') delete next[k];
  else next[k] = v;
  t.header = next;
}

/** ¿El campo difiere del de la plantilla? */
export function headerFieldChanged(t: ThemeTokens, k: HeaderKey): boolean {
  return (t.header ?? {})[k] !== templateHeader(t)[k];
}

/** Devuelve un campo al valor de la plantilla. */
export function resetHeaderField(t: ThemeTokens, k: HeaderKey) {
  setHeaderField(t, k, templateHeader(t)[k]);
}

/** Devuelve todo el navbar al de la plantilla. */
export function resetHeader(t: ThemeTokens) {
  t.header = templateHeader(t);
}

/** ¿Hay algún cambio respecto a la plantilla? */
export function headerCustomized(t: ThemeTokens): boolean {
  const a = t.header ?? {};
  const b = templateHeader(t);
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<HeaderKey>;
  return [...keys].some((k) => a[k] !== b[k]);
}
