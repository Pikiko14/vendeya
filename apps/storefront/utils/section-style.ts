import { contrastRatio, ensureContrast, readableOn, relativeLuminance, shade, type SectionStyle } from '@vendeya/shared';
import { componentCss, paletteVars, type Palette } from './theme';

/**
 * Estilo propio de cada sección (section.style) → CSS con ámbito por clase.
 *
 * Cada sección lleva `vy-s-{id}` (forma, espaciado, ancho, columnas, componentes) y `vy-sc-{id}`
 * (colores; en las variantes "tarjeta" va en la caja interior). Las reglas se generan aquí a partir
 * de valores YA validados por Zod (hex, enteros acotados, enums), pero se vuelven a validar: nunca
 * se interpola texto libre del comercio. El id de sección se valida con /^[a-z0-9-]{1,40}$/.
 */

const HEX = /^#[0-9a-fA-F]{6}$/;
const SECTION_ID = /^[a-z0-9-]{1,40}$/;
const hex = (v: unknown): string | null => (typeof v === 'string' && HEX.test(v) ? v.toLowerCase() : null);
const int = (v: unknown, min: number, max: number): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, Math.round(v))) : null;

export const PADDING_VALUES = {
  none: '0px',
  sm: 'calc(var(--space) * 1.25)',
  md: 'calc(var(--space) * 2)',
  lg: 'calc(var(--space) * 3)',
  xl: 'calc(var(--space) * 4.5)',
} as const;
export const WIDTH_VALUES = { narrow: '48rem', normal: '72rem', wide: '88rem', full: 'none' } as const;

export const sectionClass = (id: string) => (SECTION_ID.test(id) ? `vy-s-${id}` : '');
export const sectionColorClass = (id: string) => (SECTION_ID.test(id) ? `vy-sc-${id}` : '');

/** Ajusta `color` para que cumpla `min` contra TODOS los extremos del fondo (degradado). */
function contrastAll(color: string, ends: string[], min: number, fallback: string): string {
  let c = color;
  for (const end of ends) c = ensureContrast(c, end, min);
  return ends.every((e) => contrastRatio(c, e) >= min) ? c : fallback;
}

/**
 * Paleta AA de una sección con colores propios. Texto: el elegido (validado AA por el esquema) o
 * blanco/casi negro; secundario, bordes y botones se derivan con los helpers de contraste de
 * @vendeya/shared y se comprueban contra ambos extremos del degradado.
 */
export function sectionStylePalette(main: Palette, st: SectionStyle | null | undefined): Palette | null {
  const bg = hex(st?.bg);
  if (!st || !bg) return null;
  const to = hex(st.gradientTo);
  const ends = to ? [bg, to] : [bg];
  const auto = readableOn(bg);
  let text = hex(st.text) ?? auto;
  if (!ends.every((e) => contrastRatio(text, e) >= 4.5)) {
    text = ['#ffffff', '#111827'].find((t) => ends.every((e) => contrastRatio(t, e) >= 4.5)) ?? auto;
  }
  const light = relativeLuminance(bg) > 0.4;
  // Texto secundario: el fondo mezclado hacia el color del texto, con respaldo AA.
  let muted = shade(bg, relativeLuminance(text) > 0.4 ? 0.72 : -0.62);
  if (!ends.every((e) => contrastRatio(muted, e) >= 4.5)) muted = text;
  const brand = hex(st.accent) ?? main.primary;
  const primary = contrastAll(brand, ends, 3, text);
  const onPrimary = readableOn(primary);
  const primaryText = contrastAll(brand, ends, 4.5, text);
  const accent = hex(st.accent) ?? main.accent;
  return {
    background: bg,
    surface: shade(bg, light ? -0.05 : 0.08),
    text,
    muted,
    primary,
    onPrimary,
    primaryText,
    primarySoft: shade(bg, light ? -0.08 : 0.12),
    accent,
    onAccent: readableOn(accent),
    border: shade(bg, light ? -0.14 : 0.18),
  };
}

const block = (vars: Record<string, string>) =>
  Object.entries(vars)
    .map(([k, v]) => `${k}:${v}`)
    .join(';');

/** Columnas efectivas por punto de quiebre (móvil < 640 px, tableta 640–1023, escritorio ≥ 1024). */
export function sectionColumns(st: SectionStyle | null | undefined): { m: number; t: number; d: number } | null {
  const d = int(st?.colsDesktop, 1, 6);
  const m = int(st?.colsMobile, 1, 3);
  if (d === null && m === null) return null;
  const desk = d ?? 4;
  const mob = m ?? Math.min(2, desk);
  return { m: mob, t: Math.max(mob, Math.min(desk, 3)), d: desk };
}

export interface SectionLike {
  id: string;
  style?: SectionStyle | null;
}

/** CSS de UNA sección (vacío si no tiene estilo propio). */
export function sectionStyleCss(section: SectionLike, main: Palette): string {
  const st = section.style;
  const s = sectionClass(section.id);
  const sc = sectionColorClass(section.id);
  if (!st || typeof st !== 'object' || !s) return '';
  // Clase repetida: gana a .vy-bg-* y a las utilidades de Tailwind sin usar !important.
  const S = `.${s}.${s}`;
  const SS = `.${s}.${s}.${s}`;
  let css = '';

  const p = sectionStylePalette(main, st);
  if (p) {
    const bg = p.background;
    const to = hex(st.gradientTo);
    const angle = int(st.gradientAngle, 0, 360) ?? 135;
    const image = to ? `;background-image:linear-gradient(${angle}deg,${bg},${to})` : ';background-image:none';
    css += `.${sc}.${sc}{${block(paletteVars(p))};background-color:${bg}${image};color:rgb(var(--c-text))}`;
  }

  // Espaciado: paddingTop / paddingBottom (independientes) mandan sobre paddingY.
  const padOf = (v: unknown) => (typeof v === 'string' && v in PADDING_VALUES ? PADDING_VALUES[v as keyof typeof PADDING_VALUES] : null);
  const pad = padOf(st.paddingY);
  const top = padOf(st.paddingTop) ?? pad;
  const bottom = padOf(st.paddingBottom) ?? pad;
  const padDecl = [top && `padding-top:${top}`, bottom && `padding-bottom:${bottom}`].filter(Boolean).join(';');
  if (padDecl) css += `${S}{${padDecl}}`;

  const width = typeof st.width === 'string' && st.width in WIDTH_VALUES ? WIDTH_VALUES[st.width as keyof typeof WIDTH_VALUES] : null;
  if (width) css += `${S} .wrap{max-width:${width}}`;

  const cols = sectionColumns(st);
  if (cols) {
    const g = (n: number) => `grid-template-columns:repeat(${n},minmax(0,1fr))`;
    css += `${S} .vy-cols{${g(cols.m)}}${S} .vy-cols-masonry{column-count:${cols.m}}`;
    css += `@media (min-width:640px){${S} .vy-cols{${g(cols.t)}}${S} .vy-cols-masonry{column-count:${cols.t}}}`;
    css += `@media (min-width:1024px){${S} .vy-cols{${g(cols.d)}}${S} .vy-cols-masonry{column-count:${cols.d}}}`;
  }

  css += componentCss(SS, { section: st.container, card: st.card, button: st.button }, 'section');
  return css;
}

/** CSS de todas las secciones de la página. */
export function sectionsCss(sections: readonly SectionLike[] | null | undefined, main: Palette): string {
  return (sections ?? []).map((s) => sectionStyleCss(s, main)).join('');
}

/** Clases responsive para ocultar una sección (literales completas para que Tailwind las genere). */
export function sectionVisibilityClass(st: SectionStyle | null | undefined): string {
  if (st?.hideOnMobile && !st?.hideOnDesktop) return 'max-md:!hidden';
  if (st?.hideOnDesktop && !st?.hideOnMobile) return 'md:!hidden';
  return '';
}
