import { contrastRatio, ensureContrast, shade, type Palette, type SectionBackground, type ThemeTokens } from '@vendeya/shared';

/**
 * Lenguaje visual "de vanguardia": helpers PUROS (sin DOM) para fondos de malla/aurora, cabeceras
 * flotante/transparente, cuadrículas bento, marquesinas y movimiento. Todo parte de valores ya
 * validados (enums, hex, enteros): nunca se interpola texto del comercio en CSS.
 */

// ─────────── Fondos de malla / aurora (contraste AA garantizado) ───────────

/** Patrones que se dibujan como fondo completo (no como trama SVG). */
export const MODERN_PATTERNS = ['mesh', 'aurora', 'noise'] as const;
export type ModernPattern = (typeof MODERN_PATTERNS)[number];
export const isModernPattern = (p: string | null | undefined): p is ModernPattern => (MODERN_PATTERNS as readonly string[]).includes(p ?? '');

/**
 * Tres colores para la malla/aurora de un fondo. Cada uno se ajusta (ensureContrast) hasta que el
 * texto Y el texto secundario de esa paleta cumplan AA sobre él: como el fondo también cumple, el
 * texto se lee en cualquier punto del degradado y bajo el vidrio esmerilado (mezcla de ambos).
 */
export function meshStops(p: Palette): [string, string, string] {
  const darkBg = p.text === '#ffffff';
  const textLike = (c: string) => contrastRatio(c, p.text) < 2;
  const candidates = [
    textLike(p.accent) ? shade(p.background, darkBg ? 0.22 : -0.16) : p.accent,
    textLike(p.primary) ? shade(p.background, darkBg ? -0.35 : -0.08) : p.primary,
    shade(p.background, darkBg ? 0.14 : -0.05),
  ];
  return candidates.map((c) => {
    let x = ensureContrast(c, p.text, 4.5);
    x = ensureContrast(x, p.muted, 4.5);
    return contrastRatio(x, p.text) >= 4.5 && contrastRatio(x, p.muted) >= 4.5 ? x : p.background;
  }) as [string, string, string];
}

// ─────────── Movimiento ───────────

export type Motion = ThemeTokens['motion'];
const MOTION_SET = new Set<string>(['none', 'subtle', 'expressive']);
export const safeMotion = (m: unknown): Motion => (typeof m === 'string' && MOTION_SET.has(m) ? (m as Motion) : 'subtle');

/** ¿Se anima? Nunca con motion 'none' ni con prefers-reduced-motion. */
export const motionEnabled = (motion: unknown, reducedMotion: boolean): boolean => !reducedMotion && safeMotion(motion) !== 'none';

/**
 * Elementos que aparecen al hacer scroll (debe coincidir con assets/css/main.css). La portada nunca
 * se anima (LCP) y sin JS todo es visible: el estado oculto del respaldo IntersectionObserver solo
 * existe con html.vy-io, que agrega el plugin del cliente.
 */
export const REVEAL_SELECTOR = [
  '.vy-shell:not([data-section="hero"]) .vy-head:not(.vy-head .vy-head)',
  '.vy-shell:not([data-section="hero"]) .vy-reveal',
  '.vy-shell:not([data-section="hero"]) :is(.vy-cols, .vy-bento) > li',
].join(',');

/** Duración (s) de una marquesina según cuántos elementos tiene: velocidad lineal constante. */
export function marqueeDuration(count: number, speed: 'slow' | 'normal' | 'fast' = 'normal'): number {
  const n = Number.isFinite(count) ? Math.max(1, Math.min(40, Math.round(count))) : 1;
  const perItem = speed === 'slow' ? 7 : speed === 'fast' ? 3 : 4.5;
  return Math.max(18, Math.min(120, Math.round(n * perItem)));
}

/** Progreso (0–1) de un carrusel horizontal. */
export function scrollProgress(scrollLeft: number, scrollWidth: number, clientWidth: number): number {
  const max = scrollWidth - clientWidth;
  if (!Number.isFinite(max) || max <= 1) return 1;
  return Math.max(0, Math.min(1, scrollLeft / max));
}

// ─────────── Bento ───────────

/**
 * Tamaños de una cuadrícula bento (2 columnas en móvil, 4 desde md). Una celda protagonista 2×2 y
 * el resto combinadas para que NINGUNA fila quede con huecos, en móvil ni en escritorio.
 * Clases literales para que Tailwind las genere.
 */
const BIG = 'col-span-2 row-span-2';
const WIDE = 'col-span-2';
const FULL = 'col-span-2 md:col-span-4';
const BENTO_LAYOUTS: Record<number, string[]> = {
  1: [`${FULL} row-span-2`],
  2: [BIG, BIG],
  3: [BIG, WIDE, WIDE],
  4: [BIG, '', '', WIDE],
  5: [BIG, '', '', '', ''],
  6: [BIG, '', '', '', '', FULL],
  7: [BIG, '', '', '', '', WIDE, WIDE],
  8: [BIG, '', '', '', '', WIDE, '', ''],
  9: [BIG, '', '', '', '', '', '', WIDE, FULL],
  10: [BIG, '', '', '', '', WIDE, '', '', WIDE, WIDE],
};
export const BENTO_MAX = 10;
export function bentoSpan(index: number, count: number): string {
  const n = Math.max(1, Math.min(BENTO_MAX, Math.round(count)));
  return BENTO_LAYOUTS[n]?.[index] ?? '';
}
/** ¿Es la celda protagonista (2×2)? */
export const bentoIsLarge = (index: number, count: number): boolean => bentoSpan(index, count).includes('row-span-2');

// ─────────── Portada y cabecera transparente ───────────

interface HeroLike {
  id?: string;
  type: string;
  variant?: string;
  background?: SectionBackground;
  mediaUrl?: string | null;
  enabled?: boolean;
  style?: { bg?: string; hideOnDesktop?: boolean; hideOnMobile?: boolean } | null;
  hero?: { hideText?: boolean; headerMode?: string } | null;
}

const COLOR_HEROES = new Set(['gradient', 'centered', 'mesh']);
/** Fondo efectivo de la portada (las variantes de color usan el principal; la foto, oscuro). */
export function heroBackground(variant: string, s: Pick<HeroLike, 'background' | 'mediaUrl'>): SectionBackground {
  if (variant === 'image') return s.mediaUrl ? 'dark' : (s.background ?? 'dark');
  if (COLOR_HEROES.has(variant)) return s.background ?? 'primary';
  if (variant === 'marquee') return s.background ?? 'default';
  return s.background ?? 'default';
}

export interface HeaderOverlay {
  /** La cabecera se superpone a la portada (solo arriba del todo). */
  overlay: boolean;
  /** Fondo de la portada (para heredar su paleta AA mientras está superpuesta). */
  bg: SectionBackground;
  /** Sección con colores propios: id para la clase vy-sc-{id}. */
  customId: string | null;
  /** Foto de fondo: texto blanco con velo. */
  photo: boolean;
}

const NO_OVERLAY: HeaderOverlay = { overlay: false, bg: 'default', customId: null, photo: false };

/**
 * ¿La cabecera se superpone a la portada? SOLO en el inicio cuando la primera sección visible es una
 * portada (en otras páginas o sin portada se comporta como la clásica). La portada manda con
 * `hero.headerMode`:
 *  - 'below': cabecera sólida encima de la portada (nunca superpuesta).
 *  - 'over': transparente sobre la portada con cualquier piel (salvo la flotante, que ya es una píldora).
 *  - 'auto' (por defecto): solo con la piel 'transparent' y NUNCA si la portada es solo imagen
 *    (hideText): esas imágenes suelen traer su propio texto y la cabecera lo taparía.
 */
export function headerOverlay(
  headerStyle: string,
  isHome: boolean,
  sections: readonly HeroLike[] | null | undefined,
  variantOf: (s: HeroLike) => string,
): HeaderOverlay {
  if (!isHome || headerStyle === 'floating') return NO_OVERLAY;
  const first = (sections ?? []).find((s) => s.enabled !== false && s.type !== 'announcement');
  if (!first || first.type !== 'hero' || first.style?.hideOnMobile || first.style?.hideOnDesktop) return NO_OVERLAY;
  const mode = first.hero?.headerMode === 'over' || first.hero?.headerMode === 'below' ? first.hero.headerMode : 'auto';
  const imageOnly = !!first.hero?.hideText;
  if (mode === 'below') return NO_OVERLAY;
  if (mode === 'auto' && (headerStyle !== 'transparent' || imageOnly)) return NO_OVERLAY;
  const variant = variantOf(first);
  const photo = !!first.mediaUrl && (variant === 'image' || imageOnly);
  const bg = photo ? 'dark' : heroBackground(variant, first);
  return {
    overlay: true,
    bg,
    customId: first.style?.bg && first.id && /^[a-z0-9-]{1,40}$/.test(first.id) ? first.id : null,
    photo,
  };
}
