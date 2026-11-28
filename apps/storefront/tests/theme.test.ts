import { describe, expect, it } from 'vitest';
import { contrastRatio } from '@vendeya/shared';
import { buildTheme, googleFontsHref, hexToTriplet, parseTokens } from '../utils/theme';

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
