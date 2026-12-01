import { heroOptionsSchema, sanitizeStoreCss, storeDesignSchema, themeTokensSchema } from '@vendeya/shared';
import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick, reactive, ref } from 'vue';
import { cleanHero, cleanSections, newSection, toDesignPayload, type CustomCss, type EditableSection } from './api';
import { cssBytes, highlightCss, offsetOf, tokenizeCss } from './cssTokens';
import CustomCssPanel from './CustomCssPanel.vue';
import {
  customCssAccess,
  duplicateSection,
  duplicateSlide,
  focalFromPoint,
  heroOverlayContrast,
  HERO_MIN_TEXT_OVERLAY,
  newSlide,
  paddingOf,
  setPadding,
  setSectionStyle,
  slideIssues,
  slideUrlError,
  validateDesign,
} from './editor';
import LayersPanel from './LayersPanel.vue';
import { useCssCheck } from './useCssCheck';
import { useDesignHistory } from './useDesignHistory';

const tokens = () => themeTokensSchema.parse({});

function banner(slides: EditableSection['slides'], extra: Partial<EditableSection> = {}): EditableSection {
  return { id: 'banner-img', type: 'imageBanner', enabled: true, variant: 'carousel', slides, ...extra };
}

describe('cleanSections: campos de vista previa', () => {
  it('quita mediaUrl, mediaUrlMobile y bgMediaUrl y el resultado pasa el esquema del API', () => {
    const sections: EditableSection[] = [
      {
        id: 'hero',
        type: 'hero',
        enabled: true,
        title: 'Hola',
        mediaKey: 'm/1/store/h.webp',
        mediaUrl: 'https://firmada/h',
        mediaUrlMobile: 'https://firmada/hm',
        hero: { hideText: true, mediaKeyMobile: 'm/1/store/hm.webp', mediaUrlMobile: 'https://firmada/hm2', focalX: 20, focalY: 80 },
        style: { bgMediaKey: 'm/1/store/bg.webp', bgMediaUrl: 'https://firmada/bg', bgMediaOverlay: 30, paddingTop: 'lg', paddingBottom: 'none' },
      },
      banner([
        { id: 'slide-1', mediaKey: 'm/1/store/a.webp', mediaUrl: 'https://firmada/a', mediaKeyMobile: 'm/1/store/am.webp', mediaUrlMobile: 'https://firmada/am', alt: 'Promo de jeans', fit: 'cover', focalX: 10, focalY: 90, linkAction: 'url', url: ' https://ejemplo.com/promo ' },
        { id: 'slide-2', mediaKey: 'm/1/store/b.webp', mediaUrl: 'https://firmada/b', alt: 'Ropa de niños', fit: 'natural', focalX: 50, focalY: 50, linkAction: 'category', category: 'ninos', url: 'https://sobra.com' },
      ]),
    ];
    const out = cleanSections(sections);
    const json = JSON.stringify(out);
    expect(json).not.toContain('mediaUrl');
    expect(json).not.toContain('bgMediaUrl');
    expect(json).not.toContain('firmada');
    expect(out[0]!.style).toEqual({ bgMediaKey: 'm/1/store/bg.webp', bgMediaOverlay: 30, paddingTop: 'lg', paddingBottom: 'none' });
    expect(out[1]!.slides![0]).toMatchObject({ url: 'https://ejemplo.com/promo', mediaKeyMobile: 'm/1/store/am.webp' });
    // Datos de enlace que no corresponden a la acción no se envían.
    expect(out[1]!.slides![1]).not.toHaveProperty('url');
    const design = toDesignPayload(tokens(), sections, {});
    expect(() => storeDesignSchema.parse(design)).not.toThrow();
  });

  it('la capa de la imagen de fondo se descarta si no hay imagen', () => {
    const s: EditableSection = { id: 'faq', type: 'faq', enabled: true, style: { bgMediaOverlay: 40 } };
    expect(cleanSections([s])[0]!.style).toBeUndefined();
  });

  it('setSectionStyle conserva la URL firmada solo para la vista previa', () => {
    const s: EditableSection = { id: 'faq', type: 'faq', enabled: true };
    setSectionStyle(s, 'bgMediaKey', 'm/1/store/bg.webp');
    setSectionStyle(s, 'bgMediaUrl', 'https://firmada/bg');
    expect(s.style?.bgMediaUrl).toBe('https://firmada/bg');
    setSectionStyle(s, 'bgMediaKey', undefined);
    expect(s.style).toBeUndefined();
  });

  it('espaciado arriba/abajo independiente a partir del vertical común', () => {
    const s: EditableSection = { id: 'faq', type: 'faq', enabled: true, style: { paddingY: 'md' } };
    expect(paddingOf(s.style, 'top')).toBe('md');
    setPadding(s, 'top', 'xl');
    expect(s.style).toEqual({ paddingTop: 'xl', paddingBottom: 'md' });
  });
});

describe('banner de imagen', () => {
  it('se agrega con variante «una imagen» y sin texto', () => {
    const s = newSection('imageBanner', []);
    expect(s).toMatchObject({ id: 'image-banner', type: 'imageBanner', variant: 'single', slides: [] });
    expect(s.title).toBeUndefined();
    // Recién agregado (sin imágenes) ya es válido y se puede guardar.
    expect(validateDesign(tokens(), [s], {}).ok).toBe(true);
    expect(newSection('imageBanner', [s]).id).toBe('image-banner-2');
    expect(duplicateSection(s, [s]).id).toBe('image-banner-1');
  });

  it('exige el texto alternativo', () => {
    const s = banner([newSlide([], { key: 'm/1/store/a.webp', url: 'https://firmada/a' })]);
    const v = validateDesign(tokens(), [s], {});
    expect(v.ok).toBe(false);
    expect(v.errors['banner-img.slides.0.alt']).toBeTruthy();
    expect(slideIssues(s.slides![0]!).alt).toMatch(/mínimo 3/);
    s.slides![0]!.alt = 'Promo de temporada';
    expect(validateDesign(tokens(), [s], {}).ok).toBe(true);
  });

  it('rechaza enlaces inseguros y exige https', () => {
    expect(slideUrlError('javascript:alert(1)')).toBeTruthy();
    expect(slideUrlError('http://ejemplo.com')).toMatch(/https/);
    expect(slideUrlError('https://usuario:clave@ejemplo.com')).toBeTruthy();
    expect(slideUrlError('https://ejemplo.com/promo')).toBeNull();
    const s = banner([{ ...newSlide([], { key: 'm/1/store/a.webp' }), alt: 'Promo', linkAction: 'url', url: 'javascript:alert(1)' }]);
    const v = validateDesign(tokens(), [s], {});
    expect(v.errors['banner-img.slides.0.url']).toBeTruthy();
    s.slides![0]!.url = 'http://ejemplo.com';
    expect(validateDesign(tokens(), [s], {}).errors['banner-img.slides.0.url']).toMatch(/https/);
  });

  it('producto y categoría son obligatorios según la acción', () => {
    const b = { ...newSlide([], { key: 'm/1/store/a.webp' }), alt: 'Promo' };
    expect(slideIssues({ ...b, linkAction: 'product' }).product).toBeTruthy();
    expect(slideIssues({ ...b, linkAction: 'category' }).category).toBeTruthy();
    expect(slideIssues({ ...b, linkAction: 'product', product: 'camisa-azul' })).toEqual({});
  });

  it('duplica con id nuevo y respeta el máximo de 8', () => {
    let list = [newSlide([], { key: 'm/1/store/a.webp' })];
    list = duplicateSlide(list, 0);
    expect(list.map((b) => b.id)).toEqual(['slide-1', 'slide-2']);
    const full = Array.from({ length: 8 }, (_, i) => ({ ...list[0]!, id: `slide-${i + 1}` }));
    expect(duplicateSlide(full, 0)).toHaveLength(8);
  });

  it('punto focal a partir del clic (0-100 %)', () => {
    expect(focalFromPoint(150, 25, { left: 100, top: 0, width: 200, height: 100 })).toEqual({ focalX: 25, focalY: 25 });
    expect(focalFromPoint(999, -5, { left: 0, top: 0, width: 100, height: 100 })).toEqual({ focalX: 100, focalY: 0 });
  });
});

describe('opciones del hero', () => {
  it('ida y vuelta: lo que se envía es lo que valida el API', () => {
    const hero = {
      hideText: true,
      textPosition: 'bottom-left' as const,
      overlayColor: '#112233',
      overlayOpacity: 55,
      height: 'lg' as const,
      titleSize: 'xl' as const,
      headerMode: 'below' as const,
      mediaKeyMobile: 'm/1/store/hm.webp',
      focalX: 30,
      focalY: 70,
    };
    const s: EditableSection = { id: 'hero', type: 'hero', enabled: true, title: 'Hola', hero: { ...hero, mediaUrlMobile: 'https://firmada' } };
    const out = cleanSections([s])[0]!;
    expect(out.hero).toEqual(hero);
    expect(heroOptionsSchema.parse(out.hero)).toEqual(hero);
    const design = storeDesignSchema.parse(toDesignPayload(tokens(), [s], {}));
    expect(design.sections[0]!.hero).toEqual(hero);
  });

  it('quita hideText falso y opciones vacías', () => {
    expect(cleanHero({ hideText: false })).toBeUndefined();
    expect(cleanHero({ hideText: false, height: 'sm' })).toEqual({ height: 'sm' });
  });

  it('contraste: con texto sobre imagen se aplica la opacidad mínima', () => {
    const low = heroOverlayContrast('#000000', 0, { hasImage: true, textVisible: true });
    expect(low.effective).toBe(HERO_MIN_TEXT_OVERLAY);
    expect(low.raised).toBe(true);
    const solo = heroOverlayContrast('#000000', 0, { hasImage: true, textVisible: false });
    expect(solo.effective).toBe(0);
    expect(heroOverlayContrast('#000000', 80, { hasImage: true, textVisible: true }).pass).toBe(true);
  });
});

describe('CSS personalizado', () => {
  const INJECTION = '.ok { color: red; }\n@import url("https://malo.example/x.css");\nbody { background: url(javascript:alert(1)); }\n.x { position: fixed; }';

  beforeEach(() => setActivePinia(createPinia()));

  it('acceso por rol y plan', () => {
    expect(customCssAccess(() => true, 'OWNER')).toBe('ok');
    expect(customCssAccess(() => true, 'ADMIN')).toBe('ok');
    expect(customCssAccess(() => false, 'OWNER')).toBe('plan');
    expect(customCssAccess(() => true, 'SELLER')).toBe('role');
    expect(customCssAccess(() => true, null)).toBe('role');
  });

  it('el panel muestra los errores por línea de un intento de inyección y no bloquea nada más', async () => {
    const issues = sanitizeStoreCss(INJECTION, { assetsOrigin: 'https://media.vendeya.test' }).errors;
    expect(issues.length).toBeGreaterThan(0);
    const model = ref<CustomCss | null>({ source: INJECTION, enabled: true });
    const w = mount(CustomCssPanel, { props: { modelValue: model.value, 'onUpdate:modelValue': (v: CustomCss | null) => (model.value = v), access: 'ok', issues } });
    const list = w.find('[data-css-errors]');
    expect(list.exists()).toBe(true);
    for (const i of issues) expect(list.text()).toContain(`Línea ${i.line}`);
    // Las líneas con error se marcan en el margen; la 1 (válida) no.
    const lines = new Set(issues.map((i) => i.line));
    expect(w.findAll('[data-error-marker]')).toHaveLength(lines.size);
    expect(w.find('[data-gutter-line="1"] [data-error-marker]').exists()).toBe(lines.has(1));
    // Nada queda deshabilitado: el editor y el interruptor siguen activos.
    expect(w.find('textarea').attributes('disabled')).toBeUndefined();
    expect(w.find('[role="switch"]').attributes('disabled')).toBeUndefined();
    // Escribir actualiza el borrador; el interruptor desactiva sin borrar.
    await w.find('textarea').setValue('.a { color: blue; }');
    expect(model.value).toEqual({ source: '.a { color: blue; }', enabled: true });
    await w.setProps({ modelValue: model.value });
    await w.find('[role="switch"]').trigger('click');
    expect(model.value).toEqual({ source: '.a { color: blue; }', enabled: false });
  });

  it('los errores del CSS solo marcan el CSS en la validación del diseño', () => {
    const v = validateDesign(tokens(), [{ id: 'hero', type: 'hero', enabled: true, title: 'Hola' }], {}, { source: INJECTION, enabled: true });
    // El esquema solo limita el tamaño; las reglas finas las valida sanitizeStoreCss (vía useCssCheck).
    expect(Object.keys(v.errors).filter((k) => !k.startsWith('@customCss'))).toEqual([]);
  });

  it('useCssCheck valida en el navegador y usa la respuesta del servidor como verdad', async () => {
    const source = ref('');
    const server = vi.fn(async () => ({ ok: false, errors: [{ line: 1, column: 5, message: 'Imagen de otro origen' }] }));
    const scope = effectScope();
    const check = scope.run(() => useCssCheck({ source: () => source.value, active: () => true, assetsOrigin: () => null, server, delay: 0, serverDelay: 0 }))!;
    source.value = INJECTION;
    await vi.waitFor(() => expect(check.issues.value.length).toBeGreaterThan(0));
    expect(check.checking.value).toBe(false);
    expect(server).not.toHaveBeenCalled();
    source.value = '.a { color: red; }';
    await vi.waitFor(() => expect(check.serverStatus.value).toBe('rejected'));
    expect(check.issues.value).toEqual([{ line: 1, column: 5, message: 'Imagen de otro origen' }]);
    source.value = '';
    await nextTick();
    expect(check.issues.value).toEqual([]);
    scope.stop();
  });

  it('sin plan muestra la invitación a mejorar; sin rol, un aviso; en ambos casos sin editor', () => {
    const plan = mount(CustomCssPanel, { props: { modelValue: null, access: 'plan', issues: [] } });
    expect(plan.text()).toContain('Mejora tu plan');
    expect(plan.find('textarea').exists()).toBe(false);
    const role = mount(CustomCssPanel, { props: { modelValue: null, access: 'role', issues: [] } });
    expect(role.text()).toContain('dueño o un administrador');
    expect(role.find('textarea').exists()).toBe(false);
  });

  it('la capa «CSS personalizado» se oculta sin rol y muestra un candado sin plan', () => {
    const base = { sections: [], selected: null, errors: {} };
    expect(mount(LayersPanel, { props: { ...base, cssAccess: 'role' } }).find('[data-layer="css"]').exists()).toBe(false);
    const plan = mount(LayersPanel, { props: { ...base, cssAccess: 'plan' } });
    expect(plan.find('[data-layer="css"]').exists()).toBe(true);
    expect(plan.find('[data-layer="css"] [aria-label="Requiere plan Pro"]').exists()).toBe(true);
    const ok = mount(LayersPanel, { props: { ...base, cssAccess: 'ok', errors: { '@customCss': 'x' } } });
    expect(ok.find('[data-layer="css"] [aria-label="Con errores"]').exists()).toBe(true);
  });

  it('«Agregar sección» destaca el banner de imagen primero', async () => {
    const w = mount(LayersPanel, { props: { sections: [], selected: null, errors: {} } });
    await w.find('[aria-expanded]').trigger('click');
    const first = w.find('[data-add]');
    expect(first.attributes('data-add')).toBe('imageBanner');
    expect(first.text()).toContain('Ideal para banners que ya traen texto');
  });

  it('el CSS entra al historial (deshacer/rehacer)', async () => {
    vi.useFakeTimers();
    const t = reactive(tokens());
    const sections = ref<EditableSection[]>([]);
    const css = ref<CustomCss | null>(null);
    const scope = effectScope();
    const h = scope.run(() => useDesignHistory(t, sections, { customCss: css, delay: 10 }))!;
    h.markSaved(true);
    css.value = { source: '.a{color:red}', enabled: true };
    await nextTick();
    vi.advanceTimersByTime(20);
    h.undo();
    expect(css.value).toBeNull();
    h.redo();
    expect(css.value).toEqual({ source: '.a{color:red}', enabled: true });
    scope.stop();
    vi.useRealTimers();
  });

  it('el resaltado no pierde texto y escapa HTML', () => {
    const src = '/* hola */\n.a > b::after { content: "<b>"; color: #fff !important; width: calc(100% - 2px); }\n@media (max-width: 600px) { .a { margin: 0 } }';
    expect(tokenizeCss(src).map((t) => t.text).join('')).toBe(src);
    const html = highlightCss(src);
    expect(html).not.toContain('<b>');
    expect(html).toContain('tk-property');
    expect(html).toContain('tk-color');
    expect(cssBytes('ñ')).toBe(2);
    expect(offsetOf('ab\ncd\nef', 3, 2)).toBe(7);
  });
});
