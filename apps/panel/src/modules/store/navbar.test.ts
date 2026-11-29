import {
  derivePalette,
  HEADER_CTAS,
  HEADER_HEIGHTS,
  HEADER_LAYOUTS,
  HEADER_SEARCH,
  HEADER_SURFACES,
  LOGO_SIZES,
  NAV_STYLES,
  STORE_TEMPLATES,
  themeTokensSchema,
  type StoreTemplate,
  type ThemeTokens,
} from '@vendeya/shared';
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import { nextTick, reactive } from 'vue';
import { errorsFor } from './editor';
import HeaderSample from './HeaderSample.vue';
import {
  HEADER_CTA_DEFAULTS,
  HEADER_CTA_LABELS,
  HEADER_HEIGHT_LABELS,
  HEADER_LAYOUT_DESCRIPTIONS,
  HEADER_LAYOUT_LABELS,
  HEADER_SEARCH_LABELS,
  HEADER_SURFACE_LABELS,
  headerCustomized,
  LOGO_SIZE_LABELS,
  NAV_STYLE_LABELS,
  resetHeader,
  resetHeaderField,
  resolveHeader,
  setHeaderField,
  surfaceContrast,
  templateHeader,
} from './navbar';
import NavbarEditor from './NavbarEditor.vue';
import TemplateThumb from './TemplateThumb.vue';

const filled = (m: Record<string, string>, keys: readonly string[]) => keys.every((k) => typeof m[k] === 'string' && m[k]!.trim().length > 0);
const palette = derivePalette(themeTokensSchema.parse({}));

describe('etiquetas del navbar', () => {
  it('cada valor de cada enum tiene etiqueta en español', () => {
    expect(filled(HEADER_LAYOUT_LABELS, HEADER_LAYOUTS)).toBe(true);
    expect(filled(HEADER_LAYOUT_DESCRIPTIONS, HEADER_LAYOUTS)).toBe(true);
    expect(filled(HEADER_SURFACE_LABELS, HEADER_SURFACES)).toBe(true);
    expect(filled(HEADER_HEIGHT_LABELS, HEADER_HEIGHTS)).toBe(true);
    expect(filled(LOGO_SIZE_LABELS, LOGO_SIZES)).toBe(true);
    expect(filled(NAV_STYLE_LABELS, NAV_STYLES)).toBe(true);
    expect(filled(HEADER_SEARCH_LABELS, HEADER_SEARCH)).toBe(true);
    expect(filled(HEADER_CTA_LABELS, HEADER_CTAS)).toBe(true);
    expect(HEADER_CTA_DEFAULTS).toEqual({ whatsapp: 'Escríbenos', products: 'Comprar' });
  });
});

describe('valores efectivos y restablecer', () => {
  it('sin opciones, el navbar sale del estilo de cabecera; lo elegido manda', () => {
    expect(resolveHeader({ headerStyle: 'centered' }).layout).toBe('centered');
    expect(resolveHeader({ headerStyle: 'split' }).layout).toBe('split');
    expect(resolveHeader({ headerStyle: 'bold' }).height).toBe('tall');
    const r = resolveHeader({ headerStyle: 'centered', header: { layout: 'search', cta: 'whatsapp' } });
    expect(r.layout).toBe('search');
    expect(r.ctaLabel).toBe('Escríbenos');
    expect(resolveHeader({ headerStyle: 'classic', header: { cta: 'products', ctaLabel: 'Pedir' } }).ctaLabel).toBe('Pedir');
  });

  it('cada campo vuelve al valor de la plantilla y «Restablecer navbar» devuelve todo', () => {
    const tpl = STORE_TEMPLATES[0]!;
    const t = themeTokensSchema.parse({ ...tpl.tokens, preset: tpl.id });
    const base = templateHeader(t);
    setHeaderField(t, 'layout', 'stacked');
    setHeaderField(t, 'ctaLabel', 'Hola');
    expect(t.header.layout).toBe('stacked');
    expect(headerCustomized(t)).toBe(true);
    resetHeaderField(t, 'layout');
    expect(t.header.layout).toBe(base.layout);
    resetHeader(t);
    expect(t.header).toEqual(base);
    expect(headerCustomized(t)).toBe(false);
    // Vacío = quitar el campo.
    setHeaderField(t, 'ctaLabel', '');
    expect('ctaLabel' in t.header).toBe(false);
  });

  it('mide el contraste del texto sobre los fondos de color', () => {
    expect(surfaceContrast('dark', palette)).toEqual({ ratio: expect.any(Number), ok: true });
    expect(surfaceContrast('primary', palette)!.ratio).toBeGreaterThanOrEqual(4.5);
    expect(surfaceContrast('glass', palette)).toBeNull();
    expect(surfaceContrast('auto', palette)).toBeNull();
  });

  it('los errores del navbar se muestran en la cabecera', () => {
    const errs = { '@tokens.header.ctaLabel': 'Muy largo', '@copy.cartTitle': 'x', '@tokens.radius': 'y' };
    expect(errorsFor(errs, '@header')).toEqual({ 'header.ctaLabel': 'Muy largo', cartTitle: 'x' });
  });
});

describe('editor del navbar', () => {
  const setup = () => {
    const tokens = reactive<ThemeTokens>(themeTokensSchema.parse({ headerStyle: 'classic' }));
    const w = mount(NavbarEditor, { props: { tokens, palette } });
    return { tokens, w };
  };
  const group = (w: ReturnType<typeof setup>['w'], label: string) => w.find(`[role="radiogroup"][aria-label="${label}"]`).findAll('[role="radio"]');

  it('muestra distribuciones con muestra, fondos con contraste y todos los controles', () => {
    const { w } = setup();
    expect(group(w, 'Distribución del navbar').map((b) => b.text())).toEqual(HEADER_LAYOUTS.map((l) => HEADER_LAYOUT_LABELS[l]));
    expect(w.findAll('[data-layout]')).toHaveLength(HEADER_LAYOUTS.length);
    expect(group(w, 'Fondo del navbar')).toHaveLength(HEADER_SURFACES.length);
    expect(w.findAll('[data-contrast]').map((b) => b.attributes('data-contrast'))).toEqual(['primary', 'accent', 'dark']);
    expect(group(w, 'Altura').map((b) => b.text())).toEqual(['Compacta', 'Normal', 'Alta']);
    expect(group(w, 'Tamaño del logo').map((b) => b.text())).toEqual(['Pequeño', 'Mediano', 'Grande']);
    expect(group(w, 'Buscador').map((b) => b.text())).toEqual(['Ícono', 'Barra', 'Sin buscador']);
    expect(w.text()).toContain('Fija al hacer scroll');
    expect(w.text()).toContain('Línea divisoria inferior');
    expect(w.text()).toContain('Mostrar el nombre de la tienda');
  });

  it('cambia campos, muestra el texto del botón y restablece', async () => {
    const { tokens, w } = setup();
    await group(w, 'Distribución del navbar')[4]!.trigger('click');
    expect(tokens.header.layout).toBe('search');
    await group(w, 'Fondo del navbar').find((b) => b.text().startsWith('Oscuro'))!.trigger('click');
    expect(tokens.header.surface).toBe('dark');
    await group(w, 'Menú (categorías)')[1]!.trigger('click');
    expect(tokens.header.navStyle).toBe('pill');
    expect(w.text()).toContain('MAYÚSCULAS');
    expect(w.find('#nb-cta').exists()).toBe(false);
    await group(w, 'Botón destacado')[1]!.trigger('click');
    expect(tokens.header.cta).toBe('whatsapp');
    const input = w.find('#nb-cta');
    expect(input.attributes('placeholder')).toBe('Escríbenos');
    await input.setValue('Pide ya');
    expect(tokens.header.ctaLabel).toBe('Pide ya');
    await w.find('[role="switch"]#nb-sticky').trigger('click');
    expect(tokens.header.sticky).toBe(false);
    // Restablecer un campo y luego todo.
    await w.find('[aria-label="Restablecer distribución"]').trigger('click');
    expect(tokens.header.layout).toBeUndefined();
    const all = w.findAll('button').find((b) => b.text().includes('Restablecer navbar'))!;
    await all.trigger('click');
    await nextTick();
    expect(tokens.header).toEqual({});
    expect(all.attributes('disabled')).toBeDefined();
  });
});

describe('muestras y miniaturas con navbar', () => {
  it('la muestra refleja buscador y botón', () => {
    const w = mount(HeaderSample, { props: { headerStyle: 'classic', palette, header: { layout: 'search', cta: 'products' } } });
    expect(w.find('[data-part="search-bar"]').exists()).toBe(true);
    expect(w.find('[data-part="cta"]').exists()).toBe(true);
    expect(mount(HeaderSample, { props: { headerStyle: 'classic', palette } }).find('[data-part="cta"]').exists()).toBe(false);
  });

  it('la miniatura dibuja distribución, fondo, buscador y botón de la plantilla', () => {
    const base = STORE_TEMPLATES[0]!;
    const tpl = (header: StoreTemplate['tokens']['header']): StoreTemplate => ({ ...base, tokens: { ...base.tokens, headerStyle: 'classic', header } });
    const w = mount(TemplateThumb, { props: { template: tpl({ layout: 'search', surface: 'dark', cta: 'whatsapp' }) } });
    const header = w.find('[data-part="header"]');
    expect(header.attributes('data-layout')).toBe('search');
    expect(header.attributes('data-surface')).toBe('dark');
    expect(header.attributes('style')).toContain('background: rgb(17, 24, 39)');
    expect(w.find('[data-part="search-bar"]').exists()).toBe(true);
    expect(w.find('[data-part="cta"]').text()).toBe('Escríbenos');
    const stacked = mount(TemplateThumb, { props: { template: tpl({ layout: 'stacked', navStyle: 'plain' }) } });
    expect(stacked.find('[data-part="header"]').attributes('data-layout')).toBe('stacked');
  });

  it('las plantillas con navbar propio se dibujan distinto entre sí', () => {
    const headers = STORE_TEMPLATES.map((t) => JSON.stringify(resolveHeader(t.tokens)));
    // Al menos el estilo de cabecera ya diferencia varias; con `header` en las plantillas habrá más.
    expect(new Set(headers).size).toBeGreaterThan(1);
  });
});
