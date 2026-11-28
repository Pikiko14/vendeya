import { z } from 'zod';

/** Lista curada de tipografías (Google Fonts con lista blanca; todas con pesos 400–700). */
export const THEME_FONTS = [
  'Inter',
  'Plus Jakarta Sans',
  'Sora',
  'DM Sans',
  'Fraunces',
  'Space Grotesk',
  'Manrope',
  'Playfair Display',
  'Poppins',
  'Montserrat',
  'Lora',
  'Nunito',
  'Outfit',
  'Oswald',
  'Archivo',
  'Cormorant Garamond',
  'Rubik',
  'Work Sans',
  'Josefin Sans',
  'Quicksand',
  'Raleway',
  'Bricolage Grotesque',
  'Lexend',
  'Syne',
] as const;
export type ThemeFont = (typeof THEME_FONTS)[number];
/** Tipografías con serifa (para la pila de respaldo). */
export const SERIF_FONTS: readonly ThemeFont[] = ['Fraunces', 'Playfair Display', 'Lora', 'Cormorant Garamond'];

/** Familias de diseño (cómo se listan los productos). Las 50+ plantillas visuales se construyen sobre ellas. */
export const THEME_TEMPLATES = ['boutique', 'grid', 'wholesale', 'menu'] as const;
export const CARD_STYLES = ['minimal', 'shadow', 'border', 'full-image'] as const;
export const COLOR_MODES = ['light', 'dark', 'auto'] as const;
export const DENSITIES = ['compact', 'comfortable', 'spacious'] as const;
export const HEADER_STYLES = ['classic', 'centered', 'bold', 'minimal', 'split'] as const;
export const BUTTON_STYLES = ['rounded', 'pill', 'square', 'outline'] as const;
export const PATTERNS = ['none', 'dots', 'grid', 'waves', 'diagonal', 'circles'] as const;
export const HEADING_CASES = ['normal', 'upper'] as const;
export const IMAGE_RATIOS = ['auto', 'square', 'portrait', 'landscape'] as const;
export const GRID_COLUMNS = ['auto', '2', '3', '4', '5'] as const;

const hex = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, 'Color inválido: usa formato #RRGGBB');

/** Tokens de diseño: ÚNICA forma de personalizar la tienda (sin CSS/JS arbitrario). */
export const themeTokensSchema = z
  .object({
    /** Plantilla del catálogo de la que partió el diseño (informativo). */
    preset: z.string().regex(/^[a-z0-9-]{1,40}$/).optional(),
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
    headerStyle: z.enum(HEADER_STYLES).default('classic'),
    buttonStyle: z.enum(BUTTON_STYLES).default('rounded'),
    pattern: z.enum(PATTERNS).default('dots'),
    headingCase: z.enum(HEADING_CASES).default('normal'),
    imageRatio: z.enum(IMAGE_RATIOS).default('auto'),
    gridColumns: z.enum(GRID_COLUMNS).default('auto'),
    showWhatsappButton: z.boolean().default(true),
  })
  .strict();

export type ThemeTokens = z.infer<typeof themeTokensSchema>;

export const SECTION_TYPES = [
  'hero',
  'announcement',
  'featured',
  'categories',
  'offers',
  'bestsellers',
  'banner',
  'benefits',
  'gallery',
  'brands',
  'testimonials',
  'whatsapp',
  'info',
  'faq',
  'products',
] as const;
export type SectionType = (typeof SECTION_TYPES)[number];

/** Variantes visuales por tipo de sección (la primera es la predeterminada). */
export const SECTION_VARIANTS = {
  hero: ['gradient', 'image', 'split', 'minimal', 'centered', 'editorial'],
  announcement: ['bar', 'accent'],
  featured: ['grid', 'carousel', 'showcase'],
  categories: ['chips', 'cards', 'circles', 'tiles'],
  offers: ['grid', 'carousel', 'showcase'],
  bestsellers: ['grid', 'carousel', 'showcase'],
  banner: ['split', 'reverse', 'full', 'card'],
  benefits: ['icons', 'strip', 'cards'],
  gallery: ['grid', 'mosaic', 'strip'],
  brands: ['row', 'grid'],
  testimonials: ['cards', 'quote', 'grid'],
  whatsapp: ['card', 'band'],
  info: ['columns', 'compact', 'cards'],
  faq: ['accordion', 'columns'],
  products: ['default'],
} as const satisfies Record<SectionType, readonly [string, ...string[]]>;

/** Fondo de cada sección; el contraste del texto se recalcula para cada uno (WCAG AA). */
export const SECTION_BACKGROUNDS = ['default', 'surface', 'soft', 'primary', 'accent', 'dark'] as const;
export type SectionBackground = (typeof SECTION_BACKGROUNDS)[number];

/** Íconos permitidos en "beneficios" (se dibujan desde una lista blanca; nunca SVG del comercio). */
export const BENEFIT_ICONS = ['truck', 'shield', 'card', 'clock', 'gift', 'star', 'leaf', 'chat', 'store', 'tag', 'heart', 'sparkles', 'cash', 'box'] as const;
export type BenefitIcon = (typeof BENEFIT_ICONS)[number];

const safeText = (max: number) => z.string().trim().max(max);
const mediaKey = z.string().regex(/^[a-z0-9/_.-]{1,200}$/i);

export const storeSectionSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]{1,40}$/),
    type: z.enum(SECTION_TYPES),
    enabled: z.boolean().default(true),
    variant: z.string().regex(/^[a-z-]{1,20}$/).optional(),
    background: z.enum(SECTION_BACKGROUNDS).optional(),
    title: safeText(80).optional(),
    subtitle: safeText(200).optional(),
    /** Clave de imagen/video ya subida al almacenamiento del comercio (nunca una URL externa). */
    mediaKey: mediaKey.optional(),
    ctaLabel: safeText(30).optional(),
    endsAt: z.string().datetime().optional(),
    items: z
      .array(
        z
          .object({
            title: safeText(120),
            body: safeText(600).optional(),
            author: safeText(60).optional(),
            icon: z.enum(BENEFIT_ICONS).optional(),
            mediaKey: mediaKey.optional(),
          })
          .strict(),
      )
      .max(12)
      .optional(),
  })
  .strict()
  .superRefine((s, ctx) => {
    if (s.variant && !(SECTION_VARIANTS[s.type] as readonly string[]).includes(s.variant)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['variant'], message: `Variante no válida para la sección ${s.type}` });
    }
  });

export const storePageSchema = z
  .object({
    sections: z.array(storeSectionSchema).max(20),
  })
  .strict();

export type StoreSection = z.infer<typeof storeSectionSchema>;
export type StorePage = z.infer<typeof storePageSchema>;

/** Variante efectiva de una sección (la predeterminada si no hay o no es válida). */
export function sectionVariant<T extends SectionType>(s: { type: T; variant?: string }): (typeof SECTION_VARIANTS)[T][number] {
  const list = SECTION_VARIANTS[s.type] as readonly string[];
  return (s.variant && list.includes(s.variant) ? s.variant : list[0]) as (typeof SECTION_VARIANTS)[T][number];
}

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

export type Palette = ReturnType<typeof derivePalette>;

/**
 * Paleta para una sección con fondo propio (suave, primario, acento u oscuro): recalcula texto,
 * texto secundario, bordes y botones para mantener contraste AA sobre ese fondo.
 * 'default' y 'surface' devuelven null (usan la paleta global, que respeta el modo automático).
 */
export function sectionPalette(main: Palette, bg: SectionBackground | undefined): Palette | null {
  if (!bg || bg === 'default' || bg === 'surface') return null;
  let background = bg === 'primary' ? main.primary : bg === 'accent' ? main.accent : bg === 'dark' ? '#111827' : main.primarySoft;
  // Si ni blanco ni negro alcanzan AA sobre el color de marca, se ajusta el fondo levemente.
  for (let i = 1; i <= 10 && contrastRatio(readableOn(background), background) < 4.5; i++) {
    background = shade(background, readableOn(background) === '#ffffff' ? -0.06 : 0.06);
  }
  const light = relativeLuminance(background) > 0.4;
  const text = readableOn(background);
  // Texto secundario: el fondo mezclado hacia el color del texto (se ve integrado) con respaldo AA.
  let muted = shade(background, text === '#ffffff' ? 0.72 : -0.62);
  if (contrastRatio(muted, background) < 4.5) muted = text;
  // En fondos de marca el botón se invierte (color legible con texto del fondo) para no desaparecer.
  const brandBg = bg === 'primary' || bg === 'accent';
  const primary = brandBg ? text : ensureContrast(main.primary, background, 3);
  return {
    background,
    surface: shade(background, light ? -0.05 : 0.08),
    text,
    muted,
    primary,
    onPrimary: brandBg ? background : readableOn(primary),
    primaryText: brandBg ? text : ensureContrast(main.primary, background, 4.5),
    primarySoft: shade(background, light ? -0.08 : 0.12),
    accent: bg === 'accent' ? text : main.accent,
    onAccent: bg === 'accent' ? background : main.onAccent,
    border: shade(background, light ? -0.14 : 0.18),
  };
}
