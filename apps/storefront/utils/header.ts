import { headerOptionsSchema, type HeaderOptions, type ThemeTokens } from '@vendeya/shared';

/**
 * Navbar: combina el "estilo" (headerStyle = piel: classic, bold, floating…) con las opciones finas
 * de `tokens.header`. Sin opción definida se conserva el comportamiento histórico de cada estilo.
 * Función PURA (sin DOM): devuelve solo valores de enums validados y clases literales de Tailwind;
 * nunca texto del comercio en CSS (la etiqueta del botón se dibuja como texto plano).
 */

export type HeaderSkin = ThemeTokens['headerStyle'];
export type HeaderLayout = NonNullable<HeaderOptions['layout']>;
export type HeaderSurface = Exclude<NonNullable<HeaderOptions['surface']>, 'auto'> | 'skin';
export type NavStyle = NonNullable<HeaderOptions['navStyle']>;

export interface HeaderConfig {
  skin: HeaderSkin;
  layout: HeaderLayout;
  surface: HeaderSurface;
  height: NonNullable<HeaderOptions['height']>;
  logoSize: NonNullable<HeaderOptions['logoSize']>;
  showName: boolean;
  navStyle: NavStyle;
  navUppercase: boolean;
  search: NonNullable<HeaderOptions['search']>;
  cta: NonNullable<HeaderOptions['cta']>;
  ctaLabel: string;
  sticky: boolean;
  divider: boolean;
}

/** Re-valida las opciones (campo por campo: una inválida no tumba el resto). */
export function parseHeaderOptions(raw: unknown): HeaderOptions {
  const full = headerOptionsSchema.safeParse(raw ?? {});
  if (full.success) return full.data;
  const input = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const out: Record<string, unknown> = {};
  const shape = headerOptionsSchema.shape;
  for (const key of Object.keys(shape) as Array<keyof typeof shape>) {
    const r = shape[key].safeParse(input[key]);
    if (r.success && r.data !== undefined) out[key] = r.data;
  }
  return out as HeaderOptions;
}

const SKIN_LAYOUT: Record<HeaderSkin, HeaderLayout> = {
  classic: 'inline',
  bold: 'inline',
  minimal: 'inline',
  transparent: 'inline',
  centered: 'centered',
  split: 'split',
  floating: 'split',
};

export const CTA_DEFAULT_LABEL = { whatsapp: 'Escríbenos', products: 'Ver productos', none: '' } as const;

/**
 * Configuración efectiva del navbar. `legacyCentered`: tiendas antiguas (sin preset) con plantilla
 * boutique y estilo classic se veían centradas.
 */
export function resolveHeader(tokens: Pick<ThemeTokens, 'headerStyle' | 'template' | 'preset'> & { header?: unknown }): HeaderConfig {
  const o = parseHeaderOptions(tokens.header);
  const skin: HeaderSkin = tokens.headerStyle === 'classic' && !tokens.preset && tokens.template === 'boutique' ? 'centered' : tokens.headerStyle;
  const layout = o.layout ?? SKIN_LAYOUT[skin] ?? 'inline';
  // Sin distribución propia, el menú aparece solo donde siempre estuvo (split y centrada).
  const navStyle: NavStyle = o.navStyle ?? (o.layout ? 'plain' : layout === 'split' || layout === 'centered' ? 'plain' : 'none');
  const cta = o.cta ?? 'none';
  return {
    skin,
    layout,
    surface: !o.surface || o.surface === 'auto' ? 'skin' : o.surface,
    height: o.height ?? 'normal',
    logoSize: o.logoSize ?? (skin === 'minimal' ? 'sm' : skin === 'centered' ? 'lg' : 'md'),
    showName: o.showName ?? true,
    navStyle,
    navUppercase: o.navUppercase ?? (skin === 'centered' && !o.layout),
    search: o.search ?? (layout === 'search' ? 'bar' : 'icon'),
    cta,
    ctaLabel: (o.ctaLabel ?? '').trim().slice(0, 24) || CTA_DEFAULT_LABEL[cta],
    sticky: o.sticky ?? true,
    divider: o.divider ?? !(skin === 'bold' || skin === 'minimal' || skin === 'floating'),
  };
}

/** Alto de la fila principal (clases literales). */
export function headerRowHeight(c: Pick<HeaderConfig, 'skin' | 'height'>, overlay = false): string {
  if (c.skin === 'floating') return c.height === 'compact' ? 'h-12' : c.height === 'tall' ? 'h-16' : 'h-14';
  if (c.height === 'compact') return 'h-[52px]';
  if (c.height === 'tall') return 'h-[76px]';
  if (overlay) return 'h-16';
  return c.skin === 'minimal' ? 'h-[52px]' : c.skin === 'bold' || c.skin === 'centered' ? 'h-16' : 'h-[60px]';
}

export const LOGO_CLASS = { sm: 'h-8 w-8', md: 'h-9 w-9', lg: 'h-11 w-11' } as const;
export const NAME_CLASS = { sm: 'text-base', md: 'text-lg', lg: 'text-lg sm:text-2xl' } as const;

/**
 * Fondo del navbar (fuera de la píldora flotante y de la superposición transparente). Los fondos de
 * marca usan las clases .vy-bg-* (paleta AA de sectionPalette: texto, menú, botones y bordes).
 */
export function headerSurfaceClass(c: Pick<HeaderConfig, 'skin' | 'surface'>): string {
  switch (c.surface) {
    case 'solid':
      return 'bg-bg';
    case 'surface':
      return 'bg-surface';
    case 'primary':
      return 'vy-bg-primary';
    case 'accent':
      return 'vy-bg-accent';
    case 'dark':
      return 'vy-bg-dark';
    case 'glass':
      return 'vy-header-glass';
    default:
      if (c.skin === 'bold') return 'vy-bg-primary shadow-[0_1px_0_rgb(0_0_0/.08)]';
      if (c.skin === 'minimal') return 'bg-bg/70 backdrop-blur-md supports-[backdrop-filter]:bg-bg/60';
      return 'bg-bg/85 backdrop-blur-md supports-[backdrop-filter]:bg-bg/75';
  }
}

/** Píldora flotante: color de marca (paleta AA) o vidrio; 'solid'/'surface' la vuelven opaca. */
export function floatPillClass(surface: HeaderSurface): string {
  if (surface === 'primary' || surface === 'accent' || surface === 'dark') return `vy-bg-${surface}`;
  if (surface === 'solid') return 'vy-pill-opaque';
  if (surface === 'surface') return 'vy-pill-opaque vy-pill-surface';
  return '';
}

/** Clases de los enlaces del menú según navStyle (el actual lleva aria-current). */
export function navLinkClass(style: NavStyle, uppercase: boolean, current: boolean): string {
  const caps = uppercase ? 'uppercase text-xs tracking-[.16em]' : 'text-sm';
  switch (style) {
    case 'pill':
      return `${caps} inline-flex min-h-[36px] items-center rounded-full px-3.5 font-medium transition ${current ? 'bg-primary text-on-primary' : 'hover:bg-ink/10'}`;
    case 'underline':
      return `${caps} vy-nav-underline relative inline-flex min-h-[36px] items-center font-medium transition ${current ? 'text-ink' : 'text-muted hover:text-ink'}`;
    default:
      return `${caps} inline-flex min-h-[36px] items-center rounded-theme-sm px-2.5 font-medium transition ${current ? 'text-ink font-semibold' : 'text-muted hover:text-ink'}`;
  }
}

/** ¿El menú va en una fila propia bajo la principal? (centrada, dos filas, buscador). */
export const navOnOwnRow = (layout: HeaderLayout): boolean => layout === 'centered' || layout === 'stacked' || layout === 'search';

/**
 * Alto (px) de la cabecera cuando se superpone a la portada, por dispositivo: fila principal +
 * buscador protagonista en móvil (< md) + fila del menú (≥ md) + 1 px de borde. La portada recibe
 * ese mismo relleno arriba para que el menú de categorías y el botón nunca tapen su texto. En el
 * cliente se reemplaza por la medida real (ResizeObserver en el layout).
 */
export function headerOverlayInset(c: Pick<HeaderConfig, 'height' | 'layout' | 'search'>, hasNav: boolean): { m: number; d: number } {
  const row = c.height === 'compact' ? 52 : c.height === 'tall' ? 76 : 64;
  const mobileSearch = c.layout === 'search' && c.search === 'bar' ? 52 : 0;
  const navRow = hasNav && navOnOwnRow(c.layout) ? 45 : 0;
  return { m: row + mobileSearch + 1, d: row + navRow + 1 };
}
