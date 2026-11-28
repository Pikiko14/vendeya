import {
  SERIF_FONTS,
  THEME_FONTS,
  contrastRatio,
  derivePalette,
  sectionPalette,
  themeTokensSchema,
  type SectionBackground,
  type ThemeTokens,
} from '@vendeya/shared';

/**
 * Motor de temas: convierte tokens validados → variables CSS.
 * Los tokens vienen validados del servidor, pero aquí se tratan como DATOS no confiables:
 * se vuelven a validar con Zod campo por campo y la paleta se recalcula localmente
 * (derivePalette garantiza contraste AA). Nunca se inyecta CSS arbitrario del comercio.
 */

export type Palette = ReturnType<typeof derivePalette>;

const DEFAULTS: ThemeTokens = themeTokensSchema.parse({});
const HEX = /^#[0-9a-fA-F]{6}$/;
const SERIF = new Set<string>(SERIF_FONTS);

export function parseTokens(raw: unknown): ThemeTokens {
  const input = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const full = themeTokensSchema.safeParse(input);
  if (full.success) return full.data;
  // Validación campo por campo: un token inválido no tumba el resto del tema.
  const shape = themeTokensSchema.shape;
  const out: Record<string, unknown> = { ...DEFAULTS };
  for (const key of Object.keys(shape) as Array<keyof typeof shape>) {
    const r = shape[key].safeParse(input[key]);
    if (r.success && input[key] !== undefined) out[key] = r.data;
  }
  return out as ThemeTokens;
}

export function hexToTriplet(hex: string): string {
  if (!HEX.test(hex)) return '0 0 0';
  const n = parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`;
}

export function fontStack(font: string): string {
  const safe = (THEME_FONTS as readonly string[]).includes(font) ? font : 'Inter';
  return SERIF.has(safe)
    ? `"${safe}", Georgia, "Times New Roman", serif`
    : `"${safe}", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
}

const DENSITY_SPACE: Record<ThemeTokens['density'], string> = {
  compact: '0.75rem',
  comfortable: '1rem',
  spacious: '1.25rem',
};

const PALETTE_VARS: Array<[keyof Palette, string]> = [
  ['background', 'bg'],
  ['surface', 'surface'],
  ['text', 'text'],
  ['muted', 'muted'],
  ['primary', 'primary'],
  ['onPrimary', 'on-primary'],
  ['primaryText', 'primary-text'],
  ['primarySoft', 'primary-soft'],
  ['accent', 'accent'],
  ['onAccent', 'on-accent'],
  ['border', 'border'],
];

export function paletteVars(palette: Palette): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const [key, name] of PALETTE_VARS) vars[`--c-${name}`] = hexToTriplet(palette[key]);
  // Color de error con contraste AA sobre el fondo.
  vars['--c-danger'] = hexToTriplet(contrastRatio('#b91c1c', palette.background) >= 4.5 ? '#b91c1c' : '#fca5a5');
  return vars;
}

/** Variables independientes del modo de color (forma, densidad, tipografías). */
export function shapeVars(tokens: ThemeTokens): Record<string, string> {
  const r = Math.max(0, Math.min(24, Math.round(tokens.radius)));
  return {
    '--radius': `${r}px`,
    '--radius-sm': `${Math.round(r / 2)}px`,
    '--radius-lg': `${Math.min(32, Math.round(r * 1.5))}px`,
    '--space': DENSITY_SPACE[tokens.density] ?? '1rem',
    '--font-heading': fontStack(tokens.fontHeading),
    '--font-body': fontStack(tokens.fontBody),
  };
}

const block = (vars: Record<string, string>) =>
  Object.entries(vars)
    .map(([k, v]) => `${k}:${v}`)
    .join(';');

/** Fondos de sección con paleta propia (clases .vy-bg-* generadas en el CSS del tema). */
export const BRAND_BACKGROUNDS = ['soft', 'primary', 'accent', 'dark'] as const satisfies readonly SectionBackground[];

/**
 * Reglas CSS de los fondos de sección: cada clase redefine TODAS las variables de color con la
 * paleta AA de ese fondo (sectionPalette), así textos, bordes y botones internos se adaptan solos.
 */
export function sectionBackgroundCss(main: Palette): string {
  return BRAND_BACKGROUNDS.map((bg) => {
    const p = sectionPalette(main, bg);
    return p ? `.vy-bg-${bg}{${block(paletteVars(p))};background-color:rgb(var(--c-bg));color:rgb(var(--c-text))}` : '';
  }).join('');
}

/** Clase de fondo de una sección ('default' = sin clase, 'surface' = superficie del tema). */
export function sectionBgClass(bg: string | null | undefined): string {
  if (bg === 'surface') return 'bg-surface';
  return (BRAND_BACKGROUNDS as readonly string[]).includes(bg ?? '') ? `vy-bg-${bg}` : '';
}

/** Atributos de <html> que activan estilos por token (botones, mayúsculas, cabecera, plantilla). */
export function themeAttrs(tokens: ThemeTokens): Record<string, string> {
  return {
    'data-template': tokens.template,
    'data-buttons': tokens.buttonStyle,
    'data-heading-case': tokens.headingCase,
    'data-header': tokens.headerStyle,
    'data-card': tokens.cardStyle,
  };
}

export interface ThemeOutput {
  tokens: ThemeTokens;
  light: Palette;
  dark: Palette;
  vars: Record<string, string>;
  css: string;
  fontsHref: string | null;
  /** 'light' | 'dark' para SSR; 'auto' delega a prefers-color-scheme. */
  mode: ThemeTokens['mode'];
}

export function buildTheme(rawTokens: unknown): ThemeOutput {
  const tokens = parseTokens(rawTokens);
  const light = derivePalette({ ...tokens, mode: 'light' });
  const dark = derivePalette({ ...tokens, mode: 'dark' });
  const base = shapeVars(tokens);
  const main = tokens.mode === 'dark' ? dark : light;
  const vars = { ...base, ...paletteVars(main) };
  let css = `:root{${block(vars)};color-scheme:${tokens.mode === 'dark' ? 'dark' : 'light'}}`;
  css += sectionBackgroundCss(main);
  if (tokens.mode === 'auto') {
    css += `@media (prefers-color-scheme: dark){:root{${block(paletteVars(dark))};color-scheme:dark}${sectionBackgroundCss(dark)}}`;
  }
  return { tokens, light, dark, vars, css, fontsHref: googleFontsHref(tokens), mode: tokens.mode };
}

export function googleFontsHref(tokens: Pick<ThemeTokens, 'fontHeading' | 'fontBody'>): string | null {
  const allowed = THEME_FONTS as readonly string[];
  const fonts = [...new Set([tokens.fontHeading, tokens.fontBody])].filter((f) => allowed.includes(f));
  if (!fonts.length) return null;
  const families = fonts.map((f) => `family=${f.replace(/ /g, '+')}:wght@400;500;600;700`).join('&');
  return `https://fonts.googleapis.com/css2?${families}&display=swap`;
}

/** Memo de buildTheme (función pura): evita recalcular la paleta en cada componente que la usa. */
let memoKey = '';
let memoValue: ThemeOutput | null = null;
export function buildThemeCached(rawTokens: unknown): ThemeOutput {
  let key: string;
  try {
    key = JSON.stringify(rawTokens ?? null);
  } catch {
    return buildTheme(rawTokens);
  }
  if (memoValue && key === memoKey) return memoValue;
  memoValue = buildTheme(rawTokens);
  memoKey = key;
  return memoValue;
}
