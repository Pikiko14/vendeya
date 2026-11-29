import {
  SERIF_FONTS,
  THEME_FONTS,
  contrastRatio,
  derivePalette,
  sectionPalette,
  themeTokensSchema,
  type ComponentStyle,
  type SectionBackground,
  type ThemeTokens,
  type TypeLevelStyle,
} from '@vendeya/shared';
import { meshStops, safeMotion } from './visual';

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
  // Colores de la malla/aurora: cada uno con contraste AA para el texto de ESTA paleta.
  meshStops(palette).forEach((c, i) => (vars[`--c-mesh-${i + 1}`] = hexToTriplet(c)));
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
    'data-pattern': tokens.pattern,
    'data-motion': safeMotion(tokens.motion),
  };
}

// ─────────── Estilos por componente y tipografía (editor visual) ───────────

/** Selectores de cada tipo de componente (clases existentes del catálogo + marcadores vy-*). */
export const COMPONENT_SELECTORS = {
  card: '.card-minimal,.card-shadow,.card-border,.card-full-image,.card-glass,.card-lift,.panel,.vy-card',
  button: '.btn,.btn-primary,.btn-accent,.btn-ghost,.btn-outline,.btn-whatsapp',
  input: '.input',
  image: '.vy-img',
  badge: '.badge,.badge-ok,.badge-warn,.badge-off,.badge-info,.badge-sale',
  section: '.vy-shell',
} as const;
export type ComponentSelectorKind = keyof typeof COMPONENT_SELECTORS;

export const SHADOW_VALUES: Record<NonNullable<ComponentStyle['shadow']>, string> = {
  none: 'none',
  soft: '0 1px 2px rgb(0 0 0/.06),0 4px 12px -6px rgb(0 0 0/.14)',
  medium: '0 2px 4px rgb(0 0 0/.06),0 12px 28px -12px rgb(0 0 0/.24)',
  strong: '0 4px 8px rgb(0 0 0/.08),0 24px 48px -16px rgb(0 0 0/.38)',
};
const BORDER_STYLE_SET = new Set(['none', 'solid', 'dashed', 'dotted']);
const clampInt = (v: unknown, min: number, max: number): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, Math.round(v))) : null;

/** Prefijo del tema global: especificidad mayor que las reglas por atributo de main.css (data-buttons…). */
export const GLOBAL_SCOPE = 'html:root:root';

/**
 * Declaraciones CSS (y variables --{kind}-*) de un estilo de componente. Solo emite lo definido:
 * un campo ausente conserva el aspecto de la plantilla. Todo se re-valida y acota aquí.
 */
export function componentDecls(kind: string, st: ComponentStyle | null | undefined): string[] {
  if (!st || typeof st !== 'object') return [];
  const out: string[] = [];
  const r = clampInt(st.radius, 0, 40);
  if (r !== null) out.push(`--${kind}-radius:${r}px`, `border-radius:${r}px`);
  const w = clampInt(st.borderWidth, 0, 4);
  const style = typeof st.borderStyle === 'string' && BORDER_STYLE_SET.has(st.borderStyle) ? st.borderStyle : null;
  const color = typeof st.borderColor === 'string' && HEX.test(st.borderColor) ? st.borderColor : null;
  if (w !== null) out.push(`--${kind}-border-width:${w}px`, `border-width:${w}px`);
  if (style) out.push(`border-style:${style}`);
  else if (w !== null && w > 0) out.push('border-style:solid');
  if (color) out.push(`--${kind}-border-color:${color}`, `border-color:${color}`);
  else if (w !== null && w > 0) out.push('border-color:rgb(var(--c-border))');
  const sh = typeof st.shadow === 'string' && st.shadow in SHADOW_VALUES ? SHADOW_VALUES[st.shadow as keyof typeof SHADOW_VALUES] : null;
  if (sh) out.push(`--${kind}-shadow:${sh}`, `box-shadow:${sh}`);
  return out;
}

/**
 * Reglas de componentes dentro de un ámbito (`scope` = selector ya validado). `self` aplica el
 * estilo 'section' al propio elemento del ámbito (contenedor de una sección).
 */
export function componentCss(scope: string, comps: Partial<Record<ComponentSelectorKind, ComponentStyle | undefined>> | null | undefined, selfKind?: ComponentSelectorKind): string {
  if (!comps || typeof comps !== 'object') return '';
  let css = '';
  for (const kind of Object.keys(COMPONENT_SELECTORS) as ComponentSelectorKind[]) {
    const decls = componentDecls(kind, comps[kind]);
    if (!decls.length) continue;
    const target = selfKind === kind ? scope : `${scope} :is(${COMPONENT_SELECTORS[kind]})`;
    css += `${target}{${decls.join(';')}}`;
  }
  return css;
}

const TYPE_SELECTORS: Record<'heading' | 'subheading' | 'body' | 'button', string> = {
  heading: 'h1,h2,.section-title',
  subheading: 'h3,.vy-sub',
  body: 'body',
  button: COMPONENT_SELECTORS.button,
};

function typeDecls(level: TypeLevelStyle | undefined): string[] {
  if (!level || typeof level !== 'object') return [];
  const out: string[] = [];
  if (level.font === 'heading' || level.font === 'body') out.push(`font-family:var(--font-${level.font})`);
  const w = clampInt(level.weight, 300, 900);
  if (w !== null) out.push(`font-weight:${Math.round(w / 100) * 100}`);
  const t = clampInt(level.tracking, -50, 300);
  if (t !== null) out.push(`letter-spacing:${(t / 1000).toFixed(3)}em`);
  if (level.uppercase === true) out.push('text-transform:uppercase');
  else if (level.uppercase === false) out.push('text-transform:none');
  return out;
}

/**
 * Tipografía por nivel. El tamaño usa la variable --fs (multiplicador que leen todas las clases
 * text-* de Tailwind, ver tailwind.config.ts): cada nivel fija la suya, así un 120 % en títulos
 * escala h1/h2 sin tocar el resto. Sin escalas definidas no se emite nada (--fs = 1).
 */
export function typographyCss(typo: ThemeTokens['typography'] | null | undefined): string {
  if (!typo || typeof typo !== 'object') return '';
  let css = '';
  const levels = Object.keys(TYPE_SELECTORS) as Array<keyof typeof TYPE_SELECTORS>;
  const anyScale = levels.some((l) => clampInt(typo[l]?.scale, 75, 175) !== null);
  for (const l of levels) {
    const decls = typeDecls(typo[l]);
    if (anyScale) {
      const s = clampInt(typo[l]?.scale, 75, 175) ?? 100;
      decls.push(`--fs:${(s / 100).toFixed(2)}`);
      if (l === 'body') decls.push('font-size:calc(1rem * var(--fs))');
    }
    if (!decls.length) continue;
    const sel = l === 'body' ? `${GLOBAL_SCOPE} body` : `${GLOBAL_SCOPE} :is(${TYPE_SELECTORS[l]})`;
    css += `${sel}{${decls.join(';')}}`;
  }
  return css;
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
  css += componentCss(GLOBAL_SCOPE, tokens.components);
  css += typographyCss(tokens.typography);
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
