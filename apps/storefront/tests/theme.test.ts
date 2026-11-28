import { describe, expect, it } from 'vitest';
import { contrastRatio, sectionPalette } from '@vendeya/shared';
import {
  buildTheme,
  buildThemeCached,
  fontStack,
  googleFontsHref,
  hexToTriplet,
  parseTokens,
  sectionBackgroundCss,
  sectionBgClass,
  themeAttrs,
} from '../utils/theme';
import { productGridClass, productImageRatio } from '../utils/layout';

describe('motor de temas', () => {
  it('convierte tokens en variables CSS', () => {
    const t = buildTheme({ template: 'boutique', primary: '#1f2937', accent: '#e11d48', background: '#ffffff', mode: 'light', fontHeading: 'Fraunces', fontBody: 'DM Sans', radius: 4, density: 'compact', cardStyle: 'full-image', showWhatsappButton: true });
    expect(t.vars['--c-primary']).toBe('31 41 55');
    expect(t.vars['--c-bg']).toBe('255 255 255');
    expect(t.vars['--radius']).toBe('4px');
    expect(t.vars['--space']).toBe('0.75rem');
    expect(t.vars['--font-heading']).toContain('"Fraunces"');
    expect(t.vars['--font-heading']).toContain('serif');
    expect(t.css.startsWith(':root{')).toBe(true);
    expect(t.css).not.toContain('prefers-color-scheme');
    expect(t.tokens.template).toBe('boutique');
  });

  it('modo automático agrega paleta oscura con media query', () => {
    const t = buildTheme({ mode: 'auto' });
    expect(t.css).toContain('@media (prefers-color-scheme: dark)');
    expect(t.dark.background).toBe('#0b0f17');
  });

  it('garantiza contraste AA del texto y del primario', () => {
    const t = buildTheme({ primary: '#ffff00', background: '#ffffff' });
    expect(contrastRatio(t.light.text, t.light.background)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(t.light.primaryText, t.light.background)).toBeGreaterThanOrEqual(4.5);
  });

  it('trata los tokens como datos: descarta CSS inyectado y fuentes fuera de la lista', () => {
    const tokens = parseTokens({ primary: 'red;} body{display:none', fontHeading: 'Comic Sans', radius: 999, template: 'boutique' });
    expect(tokens.primary).toBe('#4f46e5');
    expect(tokens.fontHeading).toBe('Plus Jakarta Sans');
    expect(tokens.radius).toBe(12);
    expect(tokens.template).toBe('boutique');
    const t = buildTheme({ primary: '</style><script>alert(1)</script>' });
    expect(t.css).not.toMatch(/[<>]/);
  });

  it('carga solo las fuentes elegidas desde Google Fonts', () => {
    expect(googleFontsHref({ fontHeading: 'Space Grotesk', fontBody: 'Inter' })).toBe(
      'https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;500;600;700&family=Inter:wght@400;500;600;700&display=swap',
    );
    expect(googleFontsHref({ fontHeading: 'Inter', fontBody: 'Inter' })).toContain('family=Inter');
  });

  it('hexToTriplet rechaza valores inválidos', () => {
    expect(hexToTriplet('#047857')).toBe('4 120 87');
    expect(hexToTriplet('url(x)')).toBe('0 0 0');
  });
});

describe('tokens de diseño ampliados', () => {
  it('usa pila con serifa para todas las fuentes SERIF_FONTS', () => {
    for (const f of ['Lora', 'Cormorant Garamond', 'Playfair Display', 'Fraunces']) expect(fontStack(f)).toContain('serif');
    expect(fontStack('Syne')).toContain('sans-serif');
    expect(fontStack('Comic Sans')).toContain('"Inter"');
  });

  it('expone atributos de <html> para botones, mayúsculas y cabecera', () => {
    const t = buildTheme({ buttonStyle: 'pill', headingCase: 'upper', headerStyle: 'split', template: 'menu' });
    expect(themeAttrs(t.tokens)).toMatchObject({ 'data-buttons': 'pill', 'data-heading-case': 'upper', 'data-header': 'split', 'data-template': 'menu' });
    // Datos antiguos (sin los tokens nuevos) toman los valores por defecto.
    expect(themeAttrs(buildTheme({ template: 'grid' }).tokens)).toMatchObject({ 'data-buttons': 'rounded', 'data-heading-case': 'normal', 'data-header': 'classic' });
  });

  it('descarta valores fuera de la lista blanca en los tokens nuevos', () => {
    const tokens = parseTokens({ buttonStyle: 'blob', pattern: 'url(x)', gridColumns: '9', imageRatio: '16/9', headerStyle: 'bold' });
    expect(tokens.buttonStyle).toBe('rounded');
    expect(tokens.pattern).toBe('dots');
    expect(tokens.gridColumns).toBe('auto');
    expect(tokens.imageRatio).toBe('auto');
    expect(tokens.headerStyle).toBe('bold');
  });

  it('genera clases de fondo de sección con contraste AA', () => {
    const t = buildTheme({ primary: '#a3e635', accent: '#f97316', background: '#0b0b0b', mode: 'dark' });
    for (const bg of ['soft', 'primary', 'accent', 'dark']) expect(t.css).toContain(`.vy-bg-${bg}{`);
    const main = t.dark;
    for (const bg of ['soft', 'primary', 'accent', 'dark'] as const) {
      const p = sectionPalette(main, bg)!;
      expect(contrastRatio(p.text, p.background)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(p.onPrimary, p.primary)).toBeGreaterThanOrEqual(4.5);
    }
    expect(sectionBackgroundCss(main)).not.toMatch(/[<>]/);
  });

  it('en modo automático repite los fondos de sección dentro de la media query oscura', () => {
    const css = buildTheme({ mode: 'auto' }).css;
    const dark = css.slice(css.indexOf('@media'));
    expect(dark).toContain('.vy-bg-soft{');
  });

  it('mapea fondos de sección a clases seguras', () => {
    expect(sectionBgClass('surface')).toBe('bg-surface');
    expect(sectionBgClass('primary')).toBe('vy-bg-primary');
    expect(sectionBgClass('default')).toBe('');
    expect(sectionBgClass(undefined)).toBe('');
    expect(sectionBgClass('x}body{display:none')).toBe('');
  });

  it('respeta gridColumns e imageRatio y conserva el comportamiento automático por plantilla', () => {
    expect(productGridClass('grid', 'auto')).toContain('xl:grid-cols-5');
    expect(productGridClass('boutique', 'auto')).toContain('lg:grid-cols-3');
    expect(productGridClass('grid', '2')).not.toContain('lg:grid-cols-3');
    expect(productGridClass('boutique', '4')).toContain('lg:grid-cols-4');
    expect(productGridClass('menu', '4')).toContain('grid-cols-1');
    expect(productImageRatio('boutique', 'auto')).toBe('3/4');
    expect(productImageRatio('grid', 'auto')).toBe('1/1');
    expect(productImageRatio('grid', 'portrait')).toBe('3/4');
    expect(productImageRatio('boutique', 'landscape')).toBe('4/3');
    expect(productImageRatio('boutique', 'square', true)).toBe('1/1');
  });

  it('memoriza el tema por contenido de los tokens', () => {
    const a = buildThemeCached({ primary: '#111111' });
    expect(buildThemeCached({ primary: '#111111' })).toBe(a);
    expect(buildThemeCached({ primary: '#222222' })).not.toBe(a);
  });
});
