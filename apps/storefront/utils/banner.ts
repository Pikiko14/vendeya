import { BANNER_FITS, BANNER_GAPS, BANNER_HEIGHTS, BANNER_LINK_ACTIONS, bannerOptionsSchema, safeUrlSchema, type BannerOptions } from '@vendeya/shared';
import { motionEnabled } from './visual';

/**
 * Banner de imagen / carrusel (sección `imageBanner`): helpers PUROS (sin DOM). Las imágenes son
 * del comercio y NUNCA llevan texto encima (los banners suelen traer su propio texto). Todo valor
 * se vuelve a validar aquí (enums, enteros acotados, URLs http/https): nada del comercio llega a CSS
 * sin pasar por una lista blanca.
 */

export type BannerFit = (typeof BANNER_FITS)[number];
export type BannerHeight = (typeof BANNER_HEIGHTS)[number];
export type BannerLinkAction = (typeof BANNER_LINK_ACTIONS)[number];

export interface BannerSlideView {
  id: string;
  index: number;
  src: string;
  srcMobile: string | null;
  alt: string;
  fit: BannerFit;
  focalX: number;
  focalY: number;
  width: number;
  height: number;
  linkAction: BannerLinkAction;
  url?: string;
  category?: string;
  product?: string;
}

const isEnum = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === 'string' && (list as readonly string[]).includes(v);
const clampInt = (v: unknown, min: number, max: number, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, Math.round(v))) : fallback;
/** URL de imagen firmada por el API: http/https absoluta o ruta propia, sin comillas ni espacios. */
export const safeMediaUrl = (v: unknown): string | null =>
  typeof v === 'string' && v.length <= 2000 && (/^https?:\/\//i.test(v) || /^\/(?!\/)/.test(v)) && !/[\s"'<>\\`]/.test(v) ? v : null;
const SLUG = /^[a-z0-9-]{1,80}$/;
const PRODUCT_SLUG = /^[a-z0-9-]{1,120}$/;

/** Opciones efectivas (campo por campo: una inválida no tumba el resto). */
export function bannerOptions(raw: unknown): BannerOptions {
  const full = bannerOptionsSchema.safeParse(raw ?? {});
  if (full.success) return full.data;
  const input = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const out: Record<string, unknown> = {};
  const shape = bannerOptionsSchema.shape;
  for (const key of Object.keys(shape) as Array<keyof typeof shape>) {
    const r = shape[key].safeParse(input[key]);
    if (r.success) out[key] = r.data;
  }
  return bannerOptionsSchema.parse(out);
}

/**
 * Banners dibujables: solo los que tienen imagen firmada; máx. 8. El texto alternativo es
 * obligatorio en el esquema; si faltara (dato antiguo) se usa "Banner N" para no dejar la imagen muda.
 */
export function normalizeSlides(raw: unknown): BannerSlideView[] {
  if (!Array.isArray(raw)) return [];
  const out: BannerSlideView[] = [];
  for (const item of raw.slice(0, 8)) {
    if (!item || typeof item !== 'object') continue;
    const s = item as Record<string, unknown>;
    const src = safeMediaUrl(s.mediaUrl);
    if (!src) continue;
    const index = out.length;
    const alt = typeof s.alt === 'string' && s.alt.trim() ? s.alt.trim().slice(0, 160) : `Banner ${index + 1}`;
    const id = typeof s.id === 'string' && /^[a-z0-9-]{1,40}$/.test(s.id) ? s.id : `b${index}`;
    out.push({
      id,
      index,
      src,
      srcMobile: safeMediaUrl(s.mediaUrlMobile),
      alt,
      fit: isEnum(BANNER_FITS, s.fit) ? s.fit : 'natural',
      focalX: clampInt(s.focalX, 0, 100, 50),
      focalY: clampInt(s.focalY, 0, 100, 50),
      width: clampInt(s.mediaWidth, 1, 8000, 1600),
      height: clampInt(s.mediaHeight, 1, 8000, 600),
      linkAction: isEnum(BANNER_LINK_ACTIONS, s.linkAction) ? s.linkAction : 'none',
      url: typeof s.url === 'string' ? s.url : undefined,
      category: typeof s.category === 'string' ? s.category : undefined,
      product: typeof s.product === 'string' ? s.product : undefined,
    });
  }
  return out;
}

export interface BannerLink {
  href: string;
  /** NuxtLink (navegación interna) o <a> normal. */
  internal: boolean;
  /** Externo: se abre en otra pestaña con rel="noopener noreferrer nofollow". */
  external: boolean;
}

export interface BannerLinkContext {
  /** Ruta de la tienda (useStoreLinks().to). */
  to: (path?: string) => string;
  /** Enlace de WhatsApp de la tienda (null si no hay número). */
  waHref: string | null;
  /** Slugs de categorías existentes (si se pasa, una categoría inexistente no enlaza). */
  categories?: readonly string[];
}

/** Enlace de un banner, o null (imagen sin enlace). Las URL externas se re-validan con safeUrlSchema. */
export function bannerLink(s: Pick<BannerSlideView, 'linkAction' | 'url' | 'category' | 'product'>, ctx: BannerLinkContext): BannerLink | null {
  switch (s.linkAction) {
    case 'products':
      return { href: '#productos', internal: false, external: false };
    case 'product':
      return s.product && PRODUCT_SLUG.test(s.product) ? { href: ctx.to(`/p/${s.product}`), internal: true, external: false } : null;
    case 'category':
      if (!s.category || !SLUG.test(s.category)) return null;
      if (ctx.categories && !ctx.categories.includes(s.category)) return null;
      return { href: ctx.to(`/c/${s.category}`), internal: true, external: false };
    case 'url': {
      const r = safeUrlSchema.safeParse(s.url ?? '');
      return r.success ? { href: r.data, internal: false, external: true } : null;
    }
    case 'whatsapp':
      return ctx.waHref ? { href: ctx.waHref, internal: false, external: true } : null;
    default:
      return null;
  }
}

/** Alto por dispositivo en px (null = automático: la imagen conserva su proporción). */
export const BANNER_HEIGHT_PX: Record<BannerHeight, { m: number; d: number } | null> = {
  auto: null,
  sm: { m: 180, d: 260 },
  md: { m: 260, d: 380 },
  lg: { m: 360, d: 500 },
  xl: { m: 460, d: 640 },
};
export const BANNER_GAP_CLASS: Record<(typeof BANNER_GAPS)[number], string> = {
  none: '',
  sm: 'wrap py-2 sm:py-3',
  md: 'wrap py-4 sm:py-6',
  lg: 'wrap py-6 sm:py-10',
};

/**
 * Atributos de caja de una imagen: "natural" no fija alto (nunca recorta banners con texto); cover y
 * contain usan el alto de cada dispositivo (o el natural si ese dispositivo está en "auto").
 */
export function bannerBox(fit: BannerFit, opts: Pick<BannerOptions, 'heightDesktop' | 'heightMobile' | 'radius'>, focalX = 50, focalY = 50) {
  const style: Record<string, string> = {};
  const attrs: Record<string, string> = {};
  const radius = clampInt(opts.radius, 0, 40, 0);
  if (radius) style.borderRadius = `${radius}px`;
  if (fit !== 'natural') {
    const m = BANNER_HEIGHT_PX[isEnum(BANNER_HEIGHTS, opts.heightMobile) ? opts.heightMobile : 'auto'];
    const d = BANNER_HEIGHT_PX[isEnum(BANNER_HEIGHTS, opts.heightDesktop) ? opts.heightDesktop : 'auto'];
    if (m) {
      attrs['data-hm'] = '';
      style['--vy-bh-m'] = `${m.m}px`;
    }
    if (d) {
      attrs['data-hd'] = '';
      style['--vy-bh-d'] = `${d.d}px`;
    }
    style['--vy-fit'] = fit === 'contain' ? 'contain' : 'cover';
    style['--vy-pos'] = `${clampInt(focalX, 0, 100, 50)}% ${clampInt(focalY, 0, 100, 50)}%`;
  }
  return { style, attrs };
}

/**
 * ¿Avanza solo? Solo si el comercio lo activó, hay más de un banner y el visitante no pidió menos
 * movimiento (prefers-reduced-motion) ni la tienda tiene motion 'none'.
 */
export function carouselAutoplay(opts: Pick<BannerOptions, 'autoplay'>, slideCount: number, motion: unknown, reducedMotion: boolean): boolean {
  return !!opts.autoplay && slideCount > 1 && motionEnabled(motion, reducedMotion);
}

/** Intervalo acotado (3–12 s). */
export const carouselInterval = (ms: unknown): number => clampInt(ms, 3000, 12000, 5000);

/** Índice siguiente/anterior con vuelta al inicio/final. */
export const wrapIndex = (i: number, count: number): number => (count <= 0 ? 0 : ((i % count) + count) % count);
