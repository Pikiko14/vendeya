import { THEME_FONTS, contrastRatio, derivePalette, themeTokensSchema, type ThemeTokens } from '@vendeya/shared';

/**
 * Motor de temas: convierte tokens validados → variables CSS.
 * Los tokens vienen validados del servidor, pero aquí se tratan como DATOS no confiables:
 * se vuelven a validar con Zod campo por campo y la paleta se recalcula localmente
 * (derivePalette garantiza contraste AA). Nunca se inyecta CSS arbitrario del comercio.
 */

export type Palette = ReturnType<typeof derivePalette>;

const DEFAULTS: ThemeTokens = themeTokensSchema.parse({});
const HEX = /^#[0-9a-fA-F]{6}$/;
const SERIF = new Set(['Fraunces', 'Playfair Display']);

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

const block = (vars: Record<string, string>) =>
  Object.entries(vars)
    .map(([k, v]) => `${k}:${v}`)
    .join(';');

export function buildTheme(rawTokens: unknown): ThemeOutput {
  const tokens = parseTokens(rawTokens);
  const light = derivePalette({ ...tokens, mode: 'light' });
  const dark = derivePalette({ ...tokens, mode: 'dark' });
  const base = shapeVars(tokens);
  const main = tokens.mode === 'dark' ? dark : light;
  const vars = { ...base, ...paletteVars(main) };
  let css = `:root{${block(vars)};color-scheme:${tokens.mode === 'dark' ? 'dark' : 'light'}}`;
  if (tokens.mode === 'auto') {
    css += `@media (prefers-color-scheme: dark){:root{${block(paletteVars(dark))};color-scheme:dark}}`;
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
