import { describe, expect, it } from 'vitest';
import { HEADER_STYLES, contrastRatio, sectionPalette } from '@vendeya/shared';
import { buildTheme } from '../utils/theme';
import {
  CTA_DEFAULT_LABEL,
  floatPillClass,
  headerRowHeight,
  headerSurfaceClass,
  navLinkClass,
  navOnOwnRow,
  parseHeaderOptions,
  resolveHeader,
} from '../utils/header';

const tk = (t: Record<string, unknown> = {}) => buildTheme(t).tokens;

describe('navbar: estilo + opciones', () => {
  it('sin opciones conserva el comportamiento de cada estilo', () => {
    expect(resolveHeader(tk({ headerStyle: 'classic' }))).toMatchObject({ layout: 'inline', navStyle: 'none', surface: 'skin', search: 'icon', cta: 'none', sticky: true, divider: true, showName: true });
    expect(resolveHeader(tk({ headerStyle: 'split' }))).toMatchObject({ layout: 'split', navStyle: 'plain' });
    expect(resolveHeader(tk({ headerStyle: 'floating' }))).toMatchObject({ layout: 'split', divider: false });
    expect(resolveHeader(tk({ headerStyle: 'centered' }))).toMatchObject({ layout: 'centered', navStyle: 'plain', navUppercase: true, logoSize: 'lg' });
    expect(resolveHeader(tk({ headerStyle: 'bold' }))).toMatchObject({ layout: 'inline', divider: false });
    expect(resolveHeader(tk({ headerStyle: 'minimal' }))).toMatchObject({ logoSize: 'sm' });
    // Compatibilidad: boutique antigua (sin preset) con classic → centrada.
    expect(resolveHeader(tk({ headerStyle: 'classic', template: 'boutique' })).layout).toBe('centered');
    expect(resolveHeader(tk({ headerStyle: 'classic', template: 'boutique', preset: 'atelier' })).layout).toBe('inline');
    for (const s of HEADER_STYLES) expect(resolveHeader(tk({ headerStyle: s })).skin).toBe(s);
  });

  it('las opciones refinan la piel', () => {
    const c = resolveHeader(tk({ headerStyle: 'bold', header: { layout: 'search', surface: 'dark', height: 'tall', cta: 'whatsapp', navUppercase: true, sticky: false, showName: false } }));
    expect(c).toMatchObject({ skin: 'bold', layout: 'search', surface: 'dark', height: 'tall', search: 'bar', navStyle: 'plain', cta: 'whatsapp', ctaLabel: 'Escríbenos', sticky: false, showName: false });
    expect(resolveHeader(tk({ header: { surface: 'auto' } })).surface).toBe('skin');
    expect(resolveHeader(tk({ header: { cta: 'products', ctaLabel: '  Ver menú ' } })).ctaLabel).toBe('Ver menú');
    expect(resolveHeader(tk({ header: { cta: 'products' } })).ctaLabel).toBe(CTA_DEFAULT_LABEL.products);
    expect(resolveHeader(tk({ header: { layout: 'inline', navStyle: 'none' } })).navStyle).toBe('none');
  });

  it('una opción inválida no tumba las demás (re-validación campo por campo)', () => {
    expect(parseHeaderOptions({ layout: 'search', surface: 'url(javascript:x)', ctaLabel: 'x'.repeat(40) })).toEqual({ layout: 'search' });
    expect(parseHeaderOptions(null)).toEqual({});
    expect(resolveHeader({ headerStyle: 'classic', template: 'grid', header: { height: 'enorme', cta: 'whatsapp' } })).toMatchObject({ height: 'normal', cta: 'whatsapp' });
  });

  it('clases literales por fondo, alto, menú y píldora', () => {
    expect(headerSurfaceClass({ skin: 'classic', surface: 'primary' })).toBe('vy-bg-primary');
    expect(headerSurfaceClass({ skin: 'classic', surface: 'accent' })).toBe('vy-bg-accent');
    expect(headerSurfaceClass({ skin: 'classic', surface: 'dark' })).toBe('vy-bg-dark');
    expect(headerSurfaceClass({ skin: 'classic', surface: 'glass' })).toBe('vy-header-glass');
    expect(headerSurfaceClass({ skin: 'bold', surface: 'skin' })).toContain('vy-bg-primary');
    expect(headerSurfaceClass({ skin: 'classic', surface: 'solid' })).toBe('bg-bg');
    expect(floatPillClass('dark')).toBe('vy-bg-dark');
    expect(floatPillClass('glass')).toBe('');
    expect(floatPillClass('surface')).toContain('vy-pill-opaque');
    expect(headerRowHeight({ skin: 'classic', height: 'compact' })).toBe('h-[52px]');
    expect(headerRowHeight({ skin: 'classic', height: 'tall' })).toBe('h-[76px]');
    expect(headerRowHeight({ skin: 'floating', height: 'normal' })).toBe('h-14');
    expect(headerRowHeight({ skin: 'classic', height: 'normal' }, true)).toBe('h-16');
    expect(navLinkClass('pill', false, true)).toContain('bg-primary text-on-primary');
    expect(navLinkClass('underline', true, false)).toContain('vy-nav-underline');
    expect(navLinkClass('underline', true, false)).toContain('uppercase');
    expect(navOnOwnRow('stacked')).toBe(true);
    expect(navOnOwnRow('inline')).toBe(false);
  });

  it('los fondos de marca del navbar mantienen AA (texto, menú y botón invertido)', () => {
    for (const t of [{}, { primary: '#facc15', accent: '#22d3ee' }, { primary: '#a3e635', background: '#0b0b0b', mode: 'dark' }]) {
      const main = buildTheme(t).light;
      for (const bg of ['primary', 'accent', 'dark'] as const) {
        const p = sectionPalette(main, bg)!;
        expect(contrastRatio(p.text, p.background)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(p.muted, p.background)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(p.onPrimary, p.primary)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
