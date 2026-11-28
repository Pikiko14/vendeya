import { z } from 'zod';

/** Lista curada de tipografías (se cargan desde Google Fonts con lista blanca). */
export const THEME_FONTS = [
  'Inter',
  'Plus Jakarta Sans',
  'Sora',
  'DM Sans',
  'Fraunces',
  'Space Grotesk',
  'Manrope',
  'Playfair Display',
] as const;

export const THEME_TEMPLATES = ['boutique', 'grid', 'wholesale', 'menu'] as const;
export const CARD_STYLES = ['minimal', 'shadow', 'border', 'full-image'] as const;
export const COLOR_MODES = ['light', 'dark', 'auto'] as const;
export const DENSITIES = ['compact', 'comfortable', 'spacious'] as const;

const hex = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, 'Color inválido: usa formato #RRGGBB');

/** Tokens de diseño: ÚNICA forma de personalizar la tienda (sin CSS/JS arbitrario). */
export const themeTokensSchema = z
  .object({
    template: z.enum(THEME_TEMPLATES).default('grid'),
    primary: hex.default('#4f46e5'),
    accent: hex.default('#f59e0b'),
    background: hex.default('#ffffff'),
    mode: z.enum(COLOR_MODES).default('light'),
    fontHeading: z.enum(THEME_FONTS).default('Plus Jakarta Sans'),
    fontBody: z.enum(THEME_FONTS).default('Inter'),
    radius: z.number().int().min(0).max(24).default(12),
    density: z.enum(DENSITIES).default('comfortable'),
    cardStyle: z.enum(CARD_STYLES).default('shadow'),
    showWhatsappButton: z.boolean().default(true),
  })
  .strict();

export type ThemeTokens = z.infer<typeof themeTokensSchema>;

export const SECTION_TYPES = [
  'hero',
  'featured',
  'categories',
  'offers',
  'bestsellers',
  'testimonials',
  'info',
  'faq',
  'products',
] as const;
export type SectionType = (typeof SECTION_TYPES)[number];

const safeText = (max: number) => z.string().trim().max(max);

export const storeSectionSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]{1,40}$/),
    type: z.enum(SECTION_TYPES),
    enabled: z.boolean().default(true),
    title: safeText(80).optional(),
    subtitle: safeText(200).optional(),
    /** Clave de imagen/video ya subida al almacenamiento del comercio (nunca una URL externa). */
    mediaKey: z
      .string()
      .regex(/^[a-z0-9/_.-]{1,200}$/i)
      .optional(),
    ctaLabel: safeText(30).optional(),
    endsAt: z.string().datetime().optional(),
    items: z
      .array(
        z
          .object({
            title: safeText(120),
            body: safeText(600).optional(),
            author: safeText(60).optional(),
          })
          .strict(),
      )
      .max(12)
      .optional(),
  })
  .strict();

export const storePageSchema = z
  .object({
    sections: z.array(storeSectionSchema).max(20),
  })
  .strict();

export type StoreSection = z.infer<typeof storeSectionSchema>;
export type StorePage = z.infer<typeof storePageSchema>;

export const DEFAULT_SECTIONS: StoreSection[] = [
  { id: 'hero', type: 'hero', enabled: true, title: 'Bienvenido', subtitle: 'Pide fácil y rápido' },
  { id: 'categories', type: 'categories', enabled: true, title: 'Categorías' },
  { id: 'featured', type: 'featured', enabled: true, title: 'Destacados' },
  { id: 'offers', type: 'offers', enabled: true, title: 'Ofertas' },
  { id: 'products', type: 'products', enabled: true, title: 'Todos los productos' },
  { id: 'info', type: 'info', enabled: true, title: 'Información' },
];

// ---------------------------------------------------------------------------
// Contraste WCAG
// ---------------------------------------------------------------------------

function hexToRgb(h: string): [number, number, number] {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHex([r, g, b]: [number, number, number]): string {
  return `#${[r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`;
}

export function relativeLuminance(h: string): number {
  const [r, g, b] = hexToRgb(h).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

/** Mezcla un color hacia blanco (amount>0) o negro (amount<0). */
export function shade(h: string, amount: number): string {
  const [r, g, b] = hexToRgb(h);
  const t = amount < 0 ? 0 : 255;
  const p = Math.abs(amount);
  return rgbToHex([r + (t - r) * p, g + (t - g) * p, b + (t - b) * p]);
}

/** Texto legible (blanco o casi negro) sobre un color. */
export function readableOn(bg: string): string {
  return contrastRatio(bg, '#ffffff') >= contrastRatio(bg, '#111827') ? '#ffffff' : '#111827';
}

/**
 * Ajusta `color` (oscureciendo o aclarando) hasta cumplir el contraste mínimo
 * (WCAG AA = 4.5) contra `against`.
 */
export function ensureContrast(color: string, against: string, min = 4.5): string {
  if (contrastRatio(color, against) >= min) return color;
  const darken = relativeLuminance(against) > 0.4;
  let current = color;
  for (let i = 1; i <= 20; i++) {
    current = shade(color, (darken ? -1 : 1) * i * 0.05);
    if (contrastRatio(current, against) >= min) return current;
  }
  return darken ? '#111827' : '#ffffff';
}

/** Paleta derivada de los tokens, siempre con contraste AA garantizado. */
export function derivePalette(tokens: ThemeTokens) {
  const dark = tokens.mode === 'dark';
  const background = dark ? '#0b0f17' : tokens.background;
  const surface = dark ? '#151b26' : shade(tokens.background, relativeLuminance(tokens.background) > 0.5 ? -0.03 : 0.06);
  const text = readableOn(background);
  const muted = ensureContrast(dark ? '#9ca3af' : '#6b7280', background, 4.5);
  const primary = ensureContrast(tokens.primary, background, 3);
  const onPrimary = readableOn(primary);
  const primaryText = ensureContrast(tokens.primary, background, 4.5);
  const accent = tokens.accent;
  const onAccent = readableOn(accent);
  return {
    background,
    surface,
    text,
    muted,
    primary,
    onPrimary,
    primaryText,
    primarySoft: dark ? shade(primary, -0.6) : shade(primary, 0.88),
    accent,
    onAccent,
    border: dark ? '#273041' : shade(background, -0.1),
  };
}
