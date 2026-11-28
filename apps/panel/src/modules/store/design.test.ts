import { applyTemplate, findTemplate, storePageSchema, STORE_TEMPLATES, themeTokensSchema, type ThemeTokens } from '@vendeya/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick, reactive, ref } from 'vue';
import { addableTypes, cleanSections, colorsCustomized, contentCustomized, filterTemplates, loadFont, newSection, templateCategoryCounts, type EditableSection } from './api';
import { useDesignHistory } from './useDesignHistory';

describe('cleanSections', () => {
  it('envía variante, fondo, íconos y claves de imagen; quita mediaUrl y vacíos', () => {
    const sections: EditableSection[] = [
      { id: 'hero', type: 'hero', enabled: true, variant: 'split', background: 'soft', title: '  Hola ', subtitle: ' ', mediaKey: 'm/1/store/a.webp', mediaUrl: 'https://firmada' },
      { id: 'benefits', type: 'benefits', enabled: true, variant: 'cards', background: 'default', items: [{ icon: 'truck', title: 'Envío', body: '' }, { title: '  ' }] },
      { id: 'gallery', type: 'gallery', enabled: false, items: [{ title: '', mediaKey: 'm/1/store/g.webp', mediaUrl: 'https://x' }] },
      { id: 'banner', type: 'banner', enabled: true, variant: 'inexistente' },
    ];
    const out = cleanSections(sections);
    expect(out[0]).toEqual({ id: 'hero', type: 'hero', enabled: true, variant: 'split', background: 'soft', title: 'Hola', mediaKey: 'm/1/store/a.webp' });
    expect(out[1]).toEqual({ id: 'benefits', type: 'benefits', enabled: true, variant: 'cards', items: [{ icon: 'truck', title: 'Envío' }] });
    expect(out[2]!.items).toEqual([{ title: '', mediaKey: 'm/1/store/g.webp' }]);
    expect(out[3]!.variant).toBeUndefined();
    expect(JSON.stringify(out)).not.toContain('mediaUrl');
    // Lo que se envía pasa la validación del API.
    expect(() => storePageSchema.parse({ sections: out })).not.toThrow();
  });
});

describe('secciones', () => {
  it('genera ids únicos y permite repetir solo algunos tipos', () => {
    const list: EditableSection[] = [newSection('hero', []), newSection('banner', [])];
    expect(newSection('banner', list).id).toBe('banner-2');
    const types = addableTypes(list);
    expect(types).toContain('banner');
    expect(types).not.toContain('hero');
    expect(types).toContain('gallery');
  });
});

describe('galería de plantillas', () => {
  it('hay más de 50 plantillas y todas las categorías tienen alguna', () => {
    expect(STORE_TEMPLATES.length).toBeGreaterThanOrEqual(50);
    expect(templateCategoryCounts().every((c) => c.count > 0)).toBe(true);
  });

  it('filtra por categoría y por texto sin importar tildes', () => {
    const moda = filterTemplates(STORE_TEMPLATES, { category: 'moda' });
    expect(moda.length).toBeGreaterThan(0);
    expect(moda.every((t) => t.category === 'moda')).toBe(true);
    expect(filterTemplates(STORE_TEMPLATES, { q: 'ATELIER' }).map((t) => t.id)).toContain('atelier');
    expect(filterTemplates(STORE_TEMPLATES, { q: 'tecnologia' }).every((t) => t.category === 'tecnologia' || /tecnolog/i.test(t.name + t.description))).toBe(true);
    expect(filterTemplates(STORE_TEMPLATES, { category: 'all', q: 'zzzz-no-existe' })).toEqual([]);
  });

  it('detecta si el comercio personalizó colores o contenido', () => {
    const t = findTemplate('atelier')!;
    const applied = applyTemplate(t, { tokens: themeTokensSchema.parse({}), sections: [] as EditableSection[] });
    expect(colorsCustomized(applied.tokens)).toBe(false);
    expect(contentCustomized(applied.tokens, applied.sections)).toBe(false);
    expect(colorsCustomized({ ...applied.tokens, primary: '#123456' })).toBe(true);
    expect(contentCustomized(applied.tokens, [{ ...applied.sections[0]!, title: 'Mi anuncio' }, ...applied.sections.slice(1)])).toBe(true);
  });
});

describe('historial del editor', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('aplicar una plantilla se puede deshacer y rehacer', async () => {
    const scope = effectScope();
    const tokens = reactive<ThemeTokens>(themeTokensSchema.parse({}));
    const sections = ref<EditableSection[]>([{ id: 'hero', type: 'hero', enabled: true, title: 'Mi portada' }]);
    const h = scope.run(() => useDesignHistory(tokens, sections))!;
    h.markSaved(true);

    // Un cambio manual (agrupado con retardo).
    tokens.primary = '#ff0000';
    await nextTick();
    vi.advanceTimersByTime(400);
    expect(h.past.value).toHaveLength(1);

    // Aplicar plantilla conservando textos.
    h.commit();
    const next = applyTemplate(findTemplate('atelier')!, { tokens: { ...tokens }, sections: sections.value }, { keepColors: true, keepContent: true });
    Object.assign(tokens, next.tokens);
    sections.value = next.sections;
    h.commit();
    await nextTick();
    vi.advanceTimersByTime(400);
    expect(h.past.value).toHaveLength(2);
    expect(tokens.preset).toBe('atelier');
    expect(tokens.primary).toBe('#ff0000');
    expect(sections.value.find((s) => s.type === 'hero')!.title).toBe('Mi portada');
    expect(h.dirty.value).toBe(true);

    h.undo();
    vi.advanceTimersByTime(10);
    expect(tokens.preset).toBeUndefined();
    expect(sections.value).toHaveLength(1);
    expect(tokens.primary).toBe('#ff0000');

    h.redo();
    vi.advanceTimersByTime(10);
    expect(tokens.preset).toBe('atelier');
    scope.stop();
  });
});

describe('tipografías', () => {
  it('solo carga fuentes de la lista blanca', () => {
    const before = document.head.querySelectorAll('link').length;
    loadFont('Comic Sans MS');
    loadFont('Evil"><script>');
    expect(document.head.querySelectorAll('link').length).toBe(before);
    loadFont('Syne');
    expect(document.head.querySelector('link[href*="Syne"]')).not.toBeNull();
  });
});
