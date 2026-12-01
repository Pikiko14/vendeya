import { HERO_HEADER_MODES, HERO_MIN_TEXT_OVERLAY, HERO_HEIGHTS, TEXT_POSITIONS, TITLE_SIZES, contrastRatio, heroOptionsSchema, readableOn, shade, type HeroOptions } from '@vendeya/shared';

/**
 * Opciones del hero (portada) y capa de contraste sobre imágenes. Funciones PURAS: devuelven clases
 * literales de Tailwind (las ve el escáner: utils/ está en `content`) y colores hex validados.
 */

export type TextPosition = (typeof TEXT_POSITIONS)[number];
export type HeroHeight = (typeof HERO_HEIGHTS)[number];
export type TitleSize = (typeof TITLE_SIZES)[number];
export type HeroHeaderMode = (typeof HERO_HEADER_MODES)[number];

/** Re-valida las opciones (campo por campo: una inválida no tumba el resto). */
export function heroOptions(raw: unknown): HeroOptions {
  const full = heroOptionsSchema.safeParse(raw ?? {});
  if (full.success) return full.data;
  const input = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const out: Record<string, unknown> = {};
  const shape = heroOptionsSchema.shape;
  for (const key of Object.keys(shape) as Array<keyof typeof shape>) {
    const r = shape[key].safeParse(input[key]);
    if (r.success && r.data !== undefined) out[key] = r.data;
  }
  return out as HeroOptions;
}

/** Alto mínimo de la portada (con texto encima de la imagen o del color). */
export const HERO_HEIGHT_CLASS: Record<HeroHeight, string> = {
  sm: 'min-h-[280px] sm:min-h-[340px]',
  md: 'min-h-[380px] sm:min-h-[460px]',
  lg: 'min-h-[60svh] sm:min-h-[66svh]',
  xl: 'min-h-[74svh] sm:min-h-[82svh]',
  screen: 'min-h-[100svh]',
};
/** Alto fijo (imagen sola recortada con punto focal). */
export const HERO_FIXED_HEIGHT_CLASS: Record<HeroHeight, string> = {
  sm: 'h-[240px] sm:h-[340px]',
  md: 'h-[340px] sm:h-[460px]',
  lg: 'h-[56svh] sm:h-[66svh]',
  xl: 'h-[72svh] sm:h-[82svh]',
  screen: 'h-[100svh]',
};

/** Tamaño del titular (clases de assets/css/main.css). */
export const TITLE_SIZE_CLASS: Record<TitleSize, string> = {
  sm: 'vy-title-sm',
  md: 'vy-title-md',
  lg: 'vy-title-lg',
  xl: 'vy-title-xl',
};

/** Posición del bloque de texto en una caja flex en columna (vertical = justify, horizontal = items). */
export function textPositionClass(p: TextPosition | undefined): string {
  if (!p) return '';
  const [v, h] = p === 'center' ? ['center', 'center'] : (p.split('-') as [string, string]);
  const vertical = v === 'top' ? 'justify-start' : v === 'center' ? 'justify-center' : 'justify-end';
  const horizontal = h === 'left' ? 'items-start text-left' : h === 'right' ? 'items-end text-right' : 'items-center text-center';
  return `${vertical} ${horizontal}`;
}
/** Alineación de la fila de botones según la posición. */
export function buttonsAlignClass(p: TextPosition | undefined): string {
  if (!p) return '';
  if (p.endsWith('right')) return 'justify-end';
  if (p === 'center' || p.endsWith('center')) return 'justify-center';
  return '';
}

// ─────────── Capa de contraste sobre imagen ───────────

/** Opacidad mínima (%) de la capa cuando hay texto sobre la imagen (la misma constante usa el panel). */
export const MIN_TEXT_OVERLAY = HERO_MIN_TEXT_OVERLAY;
export const MAX_OVERLAY = 90;
const HEX = /^#[0-9a-fA-F]{6}$/;

/** Mezcla (en sRGB, como compone el navegador) `top` con opacidad `alpha` sobre `bottom`. */
export function blend(top: string, bottom: string, alpha: number): string {
  const a = Math.max(0, Math.min(1, alpha));
  const ch = (h: string, i: number) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  const out = [0, 1, 2].map((i) => Math.round(ch(top, i) * a + ch(bottom, i) * (1 - a)));
  return `#${out.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * Opacidad mínima (0–1) de la capa `overlay` para que `text` cumpla `min` en el PEOR píxel posible
 * de la foto (blanco si el texto es claro, negro si es oscuro). null si ni con el 90 % alcanza.
 */
export function minOverlayAlpha(overlay: string, text: string, min = 4.5): number | null {
  const worst = text === '#ffffff' || contrastRatio(text, '#ffffff') < contrastRatio(text, '#000000') ? '#ffffff' : '#000000';
  for (let p = 0; p <= MAX_OVERLAY; p++) {
    if (contrastRatio(text, blend(overlay, worst, p / 100)) >= min) return p / 100;
  }
  return null;
}

export interface HeroOverlay {
  /** Color de la capa (hex). */
  color: string;
  /** Opacidad 0–0.9. */
  opacity: number;
  /** Color del texto sobre la capa (AA garantizado en el peor caso cuando hay texto). */
  text: string;
}

/**
 * Capa sobre la imagen del hero (o del fondo de una sección).
 *  - Sin texto encima: el color y la opacidad del comercio tal cual (0 = sin capa).
 *  - Con texto: opacidad ≥ 45 % y, además, la necesaria para que el texto (blanco o casi negro, el
 *    más legible sobre el color de la capa) cumpla AA 4.5:1 sobre cualquier píxel de la foto. Si el
 *    color elegido no lo permite ni al 90 % (grises medios), se oscurece/aclara hasta lograrlo.
 */
export function heroOverlay(opts: { overlayColor?: string | null; overlayOpacity?: number | null }, hasText: boolean, fallbackColor = '#000000'): HeroOverlay {
  let color = typeof opts.overlayColor === 'string' && HEX.test(opts.overlayColor) ? opts.overlayColor.toLowerCase() : fallbackColor;
  const chosen = typeof opts.overlayOpacity === 'number' && Number.isFinite(opts.overlayOpacity) ? Math.max(0, Math.min(MAX_OVERLAY, Math.round(opts.overlayOpacity))) : null;
  if (!hasText) return { color, opacity: (chosen ?? 0) / 100, text: readableOn(color) };
  let text = readableOn(color);
  let need = minOverlayAlpha(color, text);
  for (let i = 1; need === null && i <= 20; i++) {
    color = shade(color, text === '#ffffff' ? -0.05 * i : 0.05 * i);
    text = readableOn(color);
    need = minOverlayAlpha(color, text);
  }
  const floor = Math.max(MIN_TEXT_OVERLAY / 100, need ?? MAX_OVERLAY / 100);
  return { color, opacity: Math.min(MAX_OVERLAY / 100, Math.max(floor, (chosen ?? 0) / 100)), text };
}

/** Posición focal validada para object-position / background-position. */
export function focalPosition(x: unknown, y: unknown): string {
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : 50);
  return `${n(x)}% ${n(y)}%`;
}
