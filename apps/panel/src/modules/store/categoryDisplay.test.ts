import { derivePalette, storeDesignSchema, themeTokensSchema } from '@vendeya/shared';
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import { reactive } from 'vue';
import { categoryDisplayOf, cleanSections, newSection, setCategoryDisplay, toDesignPayload, type EditableSection } from './api';
import SectionInspector from './SectionInspector.vue';
import StorePreview from './StorePreview.vue';

const tokens = () => themeTokensSchema.parse({});

describe('categoryDisplay en el diseño', () => {
  it('sin configurar: muestra imágenes en círculo como la tienda (no se envía nada)', () => {
    const s = newSection('categories', []);
    expect(categoryDisplayOf(s)).toEqual({ showImages: true, shape: 'circle' });
    expect(cleanSections([s])[0]!.categoryDisplay).toBeUndefined();
  });

  it('viaja en el payload, valida con el esquema compartido y vuelve igual', () => {
    const s = newSection('categories', []);
    setCategoryDisplay(s, 'showImages', true);
    setCategoryDisplay(s, 'shape', 'card');
    const payload = toDesignPayload(tokens(), [s], {});
    expect(payload.sections[0]!.categoryDisplay).toEqual({ showImages: true, shape: 'card' });
    const parsed = storeDesignSchema.parse(payload);
    expect(parsed.sections[0]!.categoryDisplay).toEqual({ showImages: true, shape: 'card' });
    // Ida y vuelta: lo que devuelve el API se vuelve a enviar idéntico.
    expect(toDesignPayload(tokens(), parsed.sections as EditableSection[], {}).sections[0]!.categoryDisplay).toEqual({ showImages: true, shape: 'card' });
  });

  it('normaliza valores inválidos y no lo envía en otras secciones', () => {
    const bad = { ...newSection('categories', []), categoryDisplay: { showImages: true, shape: 'hexagon' } } as unknown as EditableSection;
    const out = cleanSections([bad, { ...newSection('benefits', []), categoryDisplay: { showImages: true, shape: 'card' } }]);
    expect(out[0]!.categoryDisplay).toEqual({ showImages: true, shape: 'circle' });
    expect(out[1]!.categoryDisplay).toBeUndefined();
    expect(() => storeDesignSchema.parse(toDesignPayload(tokens(), [bad], {}))).not.toThrow();
  });
});

describe('inspector y vista previa', () => {
  const t = tokens();
  const mountInspector = (s: EditableSection) =>
    mount(SectionInspector, { props: { section: s, tokens: t, palette: derivePalette(t), errors: {}, categories: [] } });

  it('el interruptor y las formas editan section.categoryDisplay', async () => {
    const s = reactive(newSection('categories', [])) as EditableSection;
    const w = mountInspector(s);
    expect(w.text()).toContain('Mostrar imágenes de las categorías');
    expect(w.find('a[target="_blank"]').text()).toContain('Productos › Categorías');
    // Sin configurar ya muestra imágenes (como la tienda): las formas están visibles.
    expect(w.find('[aria-label="Forma de las imágenes de categoría"]').exists()).toBe(true);
    await w.find(`#si-cat-img-${s.id}`).trigger('click');
    expect(s.categoryDisplay).toEqual({ showImages: false, shape: 'circle' });
    expect(w.find('[aria-label="Forma de las imágenes de categoría"]').exists()).toBe(false);
    await w.find(`#si-cat-img-${s.id}`).trigger('click');
    expect(s.categoryDisplay).toEqual({ showImages: true, shape: 'circle' });
    const chips = w.findAll('[aria-label="Forma de las imágenes de categoría"] button');
    expect(chips.map((c) => c.text())).toEqual(['Círculo', 'Cuadrado', 'Tarjeta']);
    await chips[2]!.trigger('click');
    expect(s.categoryDisplay).toEqual({ showImages: true, shape: 'card' });
    expect(chips[2]!.attributes('aria-checked')).toBe('true');
  });

  it('no aparece en otras secciones', () => {
    const w = mountInspector(reactive(newSection('benefits', [])) as EditableSection);
    expect(w.text()).not.toContain('Mostrar imágenes de las categorías');
  });

  it('la vista previa refleja la forma elegida', () => {
    const base = newSection('categories', []);
    const preview = (s: EditableSection) => mount(StorePreview, { props: { tokens: t, sections: [s], device: 'desktop', storeName: 'Demo', products: [] } });
    expect(preview(base).find('[data-preview="category-circle"]').exists()).toBe(true);
    expect(preview({ ...base, categoryDisplay: { showImages: true, shape: 'circle' } }).find('[data-preview="category-circle"]').exists()).toBe(true);
    expect(preview({ ...base, categoryDisplay: { showImages: true, shape: 'square' } }).find('[data-preview="category-square"]').exists()).toBe(true);
    expect(preview({ ...base, categoryDisplay: { showImages: true, shape: 'card' } }).find('[data-preview="category-cards"]').exists()).toBe(true);
    expect(preview({ ...base, categoryDisplay: { showImages: false, shape: 'card' } }).find('[data-preview^="category-"]').exists()).toBe(false);
  });
});
