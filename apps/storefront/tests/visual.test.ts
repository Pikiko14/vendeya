import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CARD_STYLES, MOTIONS, PATTERNS, SECTION_BACKGROUNDS, contrastRatio, sectionPalette, sectionVariant, type ThemeTokens } from '@vendeya/shared';
import { buildTheme, COMPONENT_SELECTORS, paletteVars, themeAttrs } from '../utils/theme';
import { sectionStylePalette } from '../utils/section-style';
import {
  BENTO_MAX,
  REVEAL_SELECTOR,
  bentoIsLarge,
  bentoSpan,
  headerOverlay,
  heroBackground,
  isModernPattern,
  marqueeDuration,
  meshStops,
  motionEnabled,
  safeMotion,
  scrollProgress,
} from '../utils/visual';

const css = readFileSync(fileURLToPath(new URL('../assets/css/main.css', import.meta.url)), 'utf8');
const tailwind = readFileSync(fileURLToPath(new URL('../tailwind.config.ts', import.meta.url)), 'utf8');

describe('malla / aurora con contraste AA', () => {
  const brands: Array<Partial<ThemeTokens>> = [
    {},
    { primary: '#a3e635', accent: '#f97316', background: '#0b0b0b', mode: 'dark' },
    { primary: '#facc15', accent: '#22d3ee', background: '#ffffff' },
    { primary: '#111111', accent: '#c8a97e', background: '#faf8f5' },
    { primary: '#e11d48', accent: '#111827' },
    { primary: '#ffffff', accent: '#ffffff', background: '#ffffff' },
  ];
  it('cada color de la malla deja el texto y el texto secundario en AA, en todos los fondos de sección', () => {
    for (const t of brands) {
      const theme = buildTheme(t);
      for (const main of [theme.light, theme.dark]) {
        const palettes = [main, ...SECTION_BACKGROUNDS.map((bg) => sectionPalette(main, bg)).filter((p) => p !== null)];
        palettes.push(sectionStylePalette(main, { bg: '#1e3a8a', gradientTo: '#312e81' })!, sectionStylePalette(main, { bg: '#fde68a' })!);
        for (const p of palettes) {
          for (const stop of meshStops(p)) {
            expect(contrastRatio(p.text, stop)).toBeGreaterThanOrEqual(4.5);
            expect(contrastRatio(p.muted, stop)).toBeGreaterThanOrEqual(4.5);
          }
        }
      }
    }
  });

  it('emite las variables --c-mesh-* en el tema, los fondos de sección y el modo automático', () => {
    const t = buildTheme({ pattern: 'mesh', mode: 'auto' });
    for (const n of [1, 2, 3]) expect(t.vars[`--c-mesh-${n}`]).toMatch(/^\d{1,3} \d{1,3} \d{1,3}$/);
    expect(t.css).toMatch(/\.vy-bg-primary\{[^}]*--c-mesh-1:/);
    expect(t.css).toMatch(/prefers-color-scheme: dark\)\{:root\{[^}]*--c-mesh-3:/);
    expect(Object.keys(paletteVars(t.light))).toContain('--c-mesh-2');
  });

  it('reconoce los patrones de vanguardia y nada más', () => {
    expect(PATTERNS.filter(isModernPattern)).toEqual(['mesh', 'aurora', 'noise']);
    expect(isModernPattern('dots')).toBe(false);
    expect(isModernPattern(undefined)).toBe(false);
  });
});

describe('movimiento', () => {
  it('motion: valores válidos, respaldo "subtle" y desactivado con reduced motion o none', () => {
    for (const m of MOTIONS) expect(safeMotion(m)).toBe(m);
    expect(safeMotion('loco')).toBe('subtle');
    expect(safeMotion(undefined)).toBe('subtle');
    expect(motionEnabled('subtle', false)).toBe(true);
    expect(motionEnabled('expressive', false)).toBe(true);
    expect(motionEnabled('expressive', true)).toBe(false);
    expect(motionEnabled('none', false)).toBe(false);
    expect(motionEnabled('<script>', false)).toBe(true);
  });

  it('el tema publica data-motion y data-pattern en <html>', () => {
    expect(themeAttrs(buildTheme({ motion: 'expressive', pattern: 'aurora' }).tokens)).toMatchObject({ 'data-motion': 'expressive', 'data-pattern': 'aurora' });
    expect(themeAttrs(buildTheme({}).tokens)).toMatchObject({ 'data-motion': 'subtle' });
    // Un valor inválido no tumba el tema: vuelve al predeterminado.
    expect(themeAttrs(buildTheme({ motion: 'fuerte' }).tokens)['data-motion']).toBe('subtle');
  });

  it('el CSS solo anima sin reduced motion y con motion distinto de none; sin JS nada queda oculto', () => {
    expect(css).toContain('@media (prefers-reduced-motion: no-preference)');
    expect(css).toContain('@supports (animation-timeline: view())');
    // El estado oculto del respaldo exige html.vy-io (lo agrega el plugin del cliente).
    const hidden = css.match(/[^{}]*:not\(\.vy-in\)\s*\{[^}]*opacity:\s*0/g) ?? [];
    expect(hidden.length).toBeGreaterThan(0);
    for (const rule of hidden) expect(rule).toContain('html.vy-io');
    // Cada parte del selector de aparición está en el CSS (mismo selector que usa el plugin).
    for (const part of REVEAL_SELECTOR.split(',')) expect(css.replace(/'/g, '"')).toContain(part.replace(/'/g, '"').trim());
    // Las marquesinas se vuelven estáticas con reduced motion y con motion 'none'.
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.vy-mq-track/);
    expect(css).toContain(":root[data-motion='none'] .vy-mq-track");
    expect(css).toContain(".vy-mq-group[aria-hidden='true']");
    // El vidrio tiene respaldo sólido sin backdrop-filter.
    expect(css).toMatch(/\.vy-glass \{\s*background-color: rgb\(var\(--c-bg\) \/ 0\.94\)/);
    expect(css).toContain('@supports ((-webkit-backdrop-filter: blur(1px)) or (backdrop-filter: blur(1px)))');
  });

  it('duración de marquesina acotada y proporcional; progreso de carrusel entre 0 y 1', () => {
    expect(marqueeDuration(1)).toBe(18);
    expect(marqueeDuration(10)).toBe(45);
    expect(marqueeDuration(10, 'slow')).toBeGreaterThan(marqueeDuration(10, 'fast'));
    expect(marqueeDuration(10_000)).toBeLessThanOrEqual(120);
    expect(marqueeDuration(Number.NaN)).toBe(18);
    expect(scrollProgress(0, 1000, 400)).toBe(0);
    expect(scrollProgress(300, 1000, 400)).toBe(0.5);
    expect(scrollProgress(900, 1000, 400)).toBe(1);
    expect(scrollProgress(0, 400, 400)).toBe(1);
  });
});

describe('cuadrícula bento', () => {
  /** Simula el auto-placement (flujo por filas) y comprueba que no queden huecos. */
  function holes(count: number, cols: 2 | 4): number {
    const grid: boolean[][] = [];
    const free = (r: number, c: number) => !grid[r]?.[c];
    const take = (r: number, c: number) => ((grid[r] ??= [])[c] = true);
    let cursorR = 0;
    let cursorC = 0;
    for (let i = 0; i < count; i++) {
      const cls = bentoSpan(i, count);
      const w = cols === 4 && cls.includes('md:col-span-4') ? 4 : cls.includes('col-span-2') ? 2 : 1;
      const h = cls.includes('row-span-2') ? 2 : 1;
      let placed = false;
      for (let r = cursorR; !placed; r++) {
        for (let c = r === cursorR ? cursorC : 0; c + w <= cols && !placed; c++) {
          let ok = true;
          for (let dr = 0; dr < h; dr++) for (let dc = 0; dc < w; dc++) ok &&= free(r + dr, c + dc);
          if (!ok) continue;
          for (let dr = 0; dr < h; dr++) for (let dc = 0; dc < w; dc++) take(r + dr, c + dc);
          cursorR = r;
          cursorC = c + w;
          placed = true;
        }
      }
    }
    let empty = 0;
    for (const row of grid) for (let c = 0; c < cols; c++) if (!row?.[c]) empty++;
    return empty;
  }

  it('ningún tamaño deja huecos en móvil (2 col.) ni en escritorio (4 col.)', () => {
    for (let n = 1; n <= BENTO_MAX; n++) {
      expect(holes(n, 2), `móvil con ${n}`).toBe(0);
      expect(holes(n, 4), `escritorio con ${n}`).toBe(0);
    }
  });

  it('la primera celda es la protagonista y las clases son literales de Tailwind', () => {
    for (let n = 2; n <= BENTO_MAX; n++) expect(bentoIsLarge(0, n)).toBe(true);
    expect(bentoIsLarge(1, 5)).toBe(false);
    expect(bentoSpan(3, 99)).toBe(bentoSpan(3, BENTO_MAX));
    for (let n = 1; n <= BENTO_MAX; n++) for (let i = 0; i < n; i++) expect(bentoSpan(i, n)).toMatch(/^((md:)?(col|row)-span-[24] ?)*$/);
  });
});

describe('cabecera transparente y fondos de portada', () => {
  const variantOf = (s: { type: string; variant?: string }) => sectionVariant(s as Parameters<typeof sectionVariant>[0]);
  it('solo se superpone en el inicio con una portada como primera sección', () => {
    const hero = { id: 'hero', type: 'hero', variant: 'image', mediaUrl: 'https://x/y.jpg' };
    expect(headerOverlay('transparent', true, [hero], variantOf)).toMatchObject({ overlay: true, bg: 'dark', photo: true });
    expect(headerOverlay('transparent', false, [hero], variantOf).overlay).toBe(false);
    expect(headerOverlay('classic', true, [hero], variantOf).overlay).toBe(false);
    expect(headerOverlay('transparent', true, [{ id: 'c', type: 'categories' }, hero], variantOf).overlay).toBe(false);
    // El anuncio va sobre la cabecera: no cuenta como primera sección.
    expect(headerOverlay('transparent', true, [{ id: 'a', type: 'announcement' }, { id: 'h', type: 'hero', variant: 'mesh' }], variantOf)).toMatchObject({ overlay: true, bg: 'primary', photo: false });
    expect(headerOverlay('transparent', true, [{ ...hero, enabled: false }, { id: 'p', type: 'products' }], variantOf).overlay).toBe(false);
    expect(headerOverlay('transparent', true, [{ ...hero, style: { hideOnMobile: true } }], variantOf).overlay).toBe(false);
    expect(headerOverlay('transparent', true, [{ id: 'promo', type: 'hero', variant: 'gradient', style: { bg: '#1e3a8a' } }], variantOf).customId).toBe('promo');
  });

  it('fondo efectivo por variante', () => {
    expect(heroBackground('image', { mediaUrl: 'u' })).toBe('dark');
    expect(heroBackground('image', { background: 'accent' })).toBe('accent');
    expect(heroBackground('mesh', {})).toBe('primary');
    expect(heroBackground('gradient', { background: 'soft' })).toBe('soft');
    expect(heroBackground('bento', {})).toBe('default');
    expect(heroBackground('marquee', {})).toBe('default');
  });
});

describe('estilos de tarjeta nuevos', () => {
  it('glass y lift tienen CSS, selector de componente (editor) y safelist', () => {
    for (const style of CARD_STYLES) {
      expect(css).toContain(`.card-${style}`);
      expect(COMPONENT_SELECTORS.card).toContain(`.card-${style}`);
      expect(tailwind).toContain(`'card-${style}'`);
    }
  });
});
