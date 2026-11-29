import { describe, expect, it } from 'vitest';
import {
  applyTemplate,
  contrastRatio,
  derivePalette,
  initialDesign,
  sectionPalette,
  SECTION_BACKGROUNDS,
  STORE_TEMPLATES,
  storePageSchema,
  storeSectionSchema,
  TEMPLATE_CATEGORIES,
  themeTokensSchema,
} from './index';

describe('catálogo de plantillas', () => {
  it('tiene más de 50 plantillas con id único y válido', () => {
    expect(STORE_TEMPLATES.length).toBeGreaterThan(50);
    const ids = STORE_TEMPLATES.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9-]{1,40}$/);
  });

  it('cada plantilla pasa la validación de tokens y secciones', () => {
    for (const t of STORE_TEMPLATES) {
      expect(() => themeTokensSchema.parse({ ...t.tokens, preset: t.id }), t.id).not.toThrow();
      expect(() => storePageSchema.parse({ sections: t.sections }), t.id).not.toThrow();
      expect(t.sections.some((s) => s.type === 'products'), `${t.id} sin listado de productos`).toBe(true);
      expect(new Set(t.sections.map((s) => s.id)).size, t.id).toBe(t.sections.length);
      expect(Object.keys(TEMPLATE_CATEGORIES)).toContain(t.category);
    }
  });

  it('no hay dos plantillas con la misma combinación visual', () => {
    const sig = STORE_TEMPLATES.map((t) => [t.tokens.primary, t.tokens.fontHeading, t.tokens.headerStyle, t.tokens.template].join('|'));
    expect(new Set(sig).size).toBe(sig.length);
  });

  it('plantillas insignia primero y el catálogo usa los recursos de vanguardia', () => {
    const featured = STORE_TEMPLATES.filter((t) => t.featured);
    expect(featured.length).toBeGreaterThanOrEqual(12);
    expect(STORE_TEMPLATES.slice(0, featured.length).every((t) => t.featured)).toBe(true);
    const variants = new Set(STORE_TEMPLATES.flatMap((t) => t.sections.map((s) => `${s.type}:${s.variant}`)));
    for (const v of ['hero:bento', 'hero:mesh', 'hero:marquee', 'featured:bento', 'featured:rail', 'categories:marquee', 'banner:poster', 'banner:glass', 'announcement:marquee', 'testimonials:marquee']) {
      expect(variants.has(v), v).toBe(true);
    }
    const headers = new Set(STORE_TEMPLATES.map((t) => t.tokens.headerStyle));
    expect(headers.has('floating') && headers.has('transparent')).toBe(true);
    const motion = STORE_TEMPLATES.filter((t) => t.tokens.motion === 'expressive').length;
    expect(motion).toBeGreaterThan(10);
  });

  it('los navbars son variados: distribución, fondo y botón distintos según el rubro', () => {
    const combos = new Set(STORE_TEMPLATES.map((t) => JSON.stringify([t.tokens.headerStyle, t.tokens.header.layout, t.tokens.header.surface ?? 'auto', t.tokens.header.cta ?? 'none'])));
    expect(combos.size).toBeGreaterThanOrEqual(15);
    const layouts = new Set(STORE_TEMPLATES.map((t) => t.tokens.header.layout));
    expect([...layouts].sort()).toEqual(['centered', 'inline', 'search', 'split', 'stacked']);
    // Los estilos transparente/flotante definen su fondo: no se mezclan con un fondo propio.
    for (const t of STORE_TEMPLATES) {
      if (['transparent', 'floating'].includes(t.tokens.headerStyle)) expect(t.tokens.header.surface, t.id).toBeUndefined();
      if (t.tokens.header.ctaLabel) expect(t.tokens.header.ctaLabel.length, t.id).toBeLessThanOrEqual(24);
    }
  });

  it('no trae testimonios inventados', () => {
    for (const t of STORE_TEMPLATES) {
      for (const s of t.sections.filter((x) => x.type === 'testimonials')) expect(s.items ?? []).toHaveLength(0);
    }
  });

  it('todas las combinaciones de fondo de sección cumplen contraste AA en cada plantilla', () => {
    for (const t of STORE_TEMPLATES) {
      const main = derivePalette(themeTokensSchema.parse(t.tokens));
      for (const bg of SECTION_BACKGROUNDS) {
        const p = sectionPalette(main, bg) ?? main;
        expect(contrastRatio(p.text, p.background), `${t.id}/${bg} texto`).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(p.muted, p.background), `${t.id}/${bg} secundario`).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(p.onPrimary, p.primary), `${t.id}/${bg} botón`).toBeGreaterThanOrEqual(3);
      }
    }
  });
});

describe('variantes de sección', () => {
  it('rechaza una variante que no corresponde al tipo', () => {
    expect(() => storeSectionSchema.parse({ id: 'hero', type: 'hero', variant: 'mosaic' })).toThrow();
    expect(storeSectionSchema.parse({ id: 'gal', type: 'gallery', variant: 'mosaic' }).variant).toBe('mosaic');
  });
  it('rechaza íconos fuera de la lista blanca', () => {
    expect(() => storeSectionSchema.parse({ id: 'b', type: 'benefits', items: [{ title: 'x', icon: '<svg>' }] })).toThrow();
  });
});

describe('aplicar plantilla', () => {
  const current = {
    tokens: themeTokensSchema.parse({ primary: '#123456', accent: '#abcdef', background: '#fafafa', showWhatsappButton: false }),
    sections: [
      { id: 'hero', type: 'hero' as const, enabled: true, title: 'Mi portada', mediaKey: 'm/x/store/a.webp' },
      { id: 'testimonials', type: 'testimonials' as const, enabled: true, items: [{ title: 'Excelente', author: 'Ana' }] },
      { id: 'products', type: 'products' as const, enabled: true },
    ],
  };
  const atelier = STORE_TEMPLATES.find((t) => t.id === 'atelier')!;

  it('conserva colores y contenido cuando se pide', () => {
    const r = applyTemplate(atelier, current, { keepColors: true, keepContent: true });
    expect(r.tokens.primary).toBe('#123456');
    expect(r.tokens.preset).toBe('atelier');
    expect(r.tokens.fontHeading).toBe(atelier.tokens.fontHeading);
    expect(r.tokens.showWhatsappButton).toBe(false);
    const hero = r.sections.find((s) => s.type === 'hero')!;
    expect(hero.title).toBe('Mi portada');
    expect(hero.mediaKey).toBe('m/x/store/a.webp');
    expect(hero.variant).toBe('editorial');
    // La plantilla no usa testimonios: se conservan ocultos, sin perder datos.
    const t = r.sections.find((s) => s.type === 'testimonials')!;
    expect(t.enabled).toBe(false);
    expect(t.items).toHaveLength(1);
    expect(() => storePageSchema.parse({ sections: r.sections })).not.toThrow();
  });

  it('sin opciones usa colores y textos de la plantilla, pero no pierde imágenes ni testimonios', () => {
    const r = applyTemplate(atelier, current);
    expect(r.tokens.primary).toBe(atelier.tokens.primary);
    expect(r.sections.find((s) => s.type === 'hero')!.title).toBe('Nueva colección');
    expect(r.sections.filter((s) => !s.enabled).map((s) => s.type).sort()).toEqual(['hero', 'testimonials']);
    expect(new Set(r.sections.map((s) => s.id)).size).toBe(r.sections.length);
  });

  it('diseño inicial por tipo de negocio', () => {
    expect(initialDesign('RESTAURANT').tokens.template).toBe('menu');
    expect(initialDesign('DISTRIBUTOR').tokens.template).toBe('wholesale');
    expect(initialDesign('desconocido').tokens.preset).toBe('clasico');
  });
});
