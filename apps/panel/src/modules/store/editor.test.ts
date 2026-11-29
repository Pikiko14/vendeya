import { findTemplate, PANEL_SOURCE, STORE_ICONS, STORE_SOURCE, storeDesignSchema, themeTokensSchema, type ThemeTokens } from '@vendeya/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick, reactive, ref } from 'vue';
import { toDesignPayload, type EditableSection } from './api';
import {
  buildPreviewMedia,
  convertCtaToButtons,
  duplicateSection,
  errorsFor,
  fieldSelectors,
  resetSection,
  resetToTemplate,
  setGlobalText,
  setSectionText,
  tabForField,
  validateDesign,
} from './editor';
import { ICON_COMPONENTS } from './iconComponents';
import { filterIcons } from './iconSearch';
import { useAutosave } from './useAutosave';
import { useDesignHistory } from './useDesignHistory';
import { usePreviewBridge } from './usePreviewBridge';

const tokens = () => themeTokensSchema.parse({});

describe('carga útil del diseño', () => {
  it('quita mediaUrl y vacíos, conserva los campos nuevos y pasa el esquema del API', () => {
    const sections: EditableSection[] = [
      {
        id: 'hero',
        type: 'hero',
        enabled: true,
        eyebrow: ' Nuevo ',
        title: 'Hola',
        body: '  ',
        icon: null,
        mediaKey: 'm/1/store/a.webp',
        mediaUrl: 'https://firmada/a',
        buttons: [{ id: 'btn-1', label: ' Comprar ', action: 'url', url: 'https://ejemplo.com', variant: 'primary', icon: 'arrow-right' }],
        style: { bg: '#111827', text: '#ffffff', paddingY: undefined, hideOnMobile: false, card: {} },
        texts: { openNow: 'Abiertos', closedNow: '' },
      },
      { id: 'gallery', type: 'gallery', enabled: true, items: [{ id: 'item-1', title: '' }, { id: 'item-2', title: '', mediaKey: 'm/1/store/g.webp', mediaUrl: 'https://x/g' }] },
    ];
    const t: ThemeTokens = { ...tokens(), components: { card: { radius: 8, borderColor: undefined } }, typography: { heading: {} } };
    const p = toDesignPayload(t, sections, { cartTitle: 'Mi bolsa', footerNote: '', hacker: 'x' } as Record<string, string>);
    expect(JSON.stringify(p)).not.toContain('mediaUrl');
    expect(p.sections[0]).toEqual({
      id: 'hero',
      type: 'hero',
      enabled: true,
      eyebrow: 'Nuevo',
      title: 'Hola',
      icon: null,
      mediaKey: 'm/1/store/a.webp',
      buttons: [{ id: 'btn-1', label: 'Comprar', action: 'url', url: 'https://ejemplo.com', variant: 'primary', icon: 'arrow-right' }],
      style: { bg: '#111827', text: '#ffffff' },
      texts: { openNow: 'Abiertos' },
    });
    expect(p.sections[1]!.items).toEqual([{ id: 'item-2', title: '', mediaKey: 'm/1/store/g.webp' }]);
    expect(p.copy).toEqual({ cartTitle: 'Mi bolsa' });
    expect(p.tokens.components).toEqual({ card: { radius: 8 } });
    expect(p.tokens.typography).toEqual({});
    expect(() => storeDesignSchema.parse(p)).not.toThrow();
  });
});

describe('validación con el esquema compartido', () => {
  it('ubica los errores por sección y campo', () => {
    const sections: EditableSection[] = [
      { id: 'hero', type: 'hero', enabled: true, style: { bg: '#ffffff', text: '#eeeeee' }, buttons: [{ id: 'btn-1', label: 'Ir', action: 'url', url: 'javascript:alert(1)', variant: 'primary' }] },
      { id: 'faq', type: 'faq', enabled: true, items: [{ title: '' }, { title: 'x'.repeat(121) }] },
    ];
    const v = validateDesign(tokens(), sections, {});
    expect(v.ok).toBe(false);
    expect(v.errors['hero.style.text']).toMatch(/contraste/);
    expect(v.errors['hero.buttons.0.url']).toBeTruthy();
    // El índice del elemento coincide con el del editor aunque haya elementos vacíos antes.
    expect(v.errors['faq.items.1.title']).toBeTruthy();
    expect(Object.keys(errorsFor(v.errors, 'hero')).sort()).toEqual(['buttons.0.url', 'style.text']);
  });

  it('bloquea combinaciones inválidas y acepta un diseño correcto', () => {
    const hidden: EditableSection[] = [{ id: 'banner', type: 'banner', enabled: true, style: { hideOnMobile: true, hideOnDesktop: true } }];
    expect(validateDesign(tokens(), hidden, {}).errors['banner.style.hideOnDesktop']).toBeTruthy();
    const bad = { ...tokens(), typography: { heading: { weight: 450 } } } as ThemeTokens;
    expect(Object.keys(validateDesign(bad, [], {}).errors)[0]).toMatch(/^@tokens\.typography\.heading/);
    const ok: EditableSection[] = [{ id: 'banner', type: 'banner', enabled: true, title: 'Promo', style: { bg: '#111827', gradientTo: '#1f2937', text: '#ffffff', accent: '#facc15' } }];
    expect(validateDesign(tokens(), ok, { cartTitle: 'Bolsa' })).toMatchObject({ ok: true, errors: {} });
  });
});

describe('medios de la vista previa', () => {
  it('alinea las imágenes con los elementos enviados (sin los vacíos)', () => {
    const sections: EditableSection[] = [
      { id: 'gallery', type: 'gallery', enabled: true, items: [{ title: '' }, { title: '', mediaKey: 'k', mediaUrl: 'https://x/1' }, { title: 'Sin foto' }] },
      { id: 'hero', type: 'hero', enabled: true, mediaUrl: 'javascript:alert(1)' },
    ];
    expect(buildPreviewMedia(sections, '/logo.webp')).toEqual({ logoUrl: '/logo.webp', sections: { gallery: { mediaUrl: null, items: ['https://x/1', null] } } });
  });
});

describe('selector de íconos', () => {
  it('tiene componente para cada ícono permitido', () => {
    for (const i of STORE_ICONS) expect(ICON_COMPONENTS[i], i).toBeTruthy();
  });
  it('busca en español sin tildes y en inglés', () => {
    expect(filterIcons('')).toHaveLength(STORE_ICONS.length);
    expect(filterIcons('envío')).toContain('truck');
    expect(filterIcons('CAFE')).toContain('coffee');
    expect(filterIcons('shield')).toEqual(expect.arrayContaining(['shield', 'shield-check']));
    expect(filterIcons('pago tarjeta')).toEqual(['credit-card']);
    expect(filterIcons('zzzz')).toEqual([]);
  });
});

describe('textos y secciones', () => {
  it('restablecer un texto borra la clave', () => {
    const s: EditableSection = { id: 'info', type: 'info', enabled: true };
    setSectionText(s, 'hoursTitle', 'Horarios');
    expect(s.texts).toEqual({ hoursTitle: 'Horarios' });
    setSectionText(s, 'hoursTitle', '');
    expect(s.texts).toBeUndefined();
    const copy: Record<string, string> = { cartTitle: 'Bolsa' };
    setGlobalText(copy, 'cartTitle', '');
    expect(copy).toEqual({});
  });

  it('restablece una sección a la versión de su plantilla conservando id y visibilidad', () => {
    const t = { ...tokens(), preset: 'atelier' };
    const tplHero = findTemplate('atelier')!.sections.find((x) => x.type === 'hero')!;
    const s: EditableSection = { id: 'hero-2', type: 'hero', enabled: false, title: 'Mío', style: { paddingY: 'xl' }, mediaUrl: 'https://x' };
    const r = resetSection(s, t);
    expect(r).toMatchObject({ id: 'hero-2', enabled: false, title: tplHero.title });
    expect(r.style).toBeUndefined();
    // Sin plantilla: valores iniciales del tipo.
    expect(resetSection({ id: 'faq', type: 'faq', enabled: true, title: 'x' }, tokens()).title).toBe('Preguntas frecuentes');
  });

  it('restablece la plantilla completa sin conservar contenido', () => {
    const t = { ...tokens(), preset: 'atelier', primary: '#123456' };
    const r = resetToTemplate(t, [{ id: 'hero', type: 'hero', enabled: true, title: 'Mío' }])!;
    expect(r.tokens.primary).toBe(findTemplate('atelier')!.tokens.primary);
    expect(r.sections.find((s) => s.type === 'hero')!.title).not.toBe('Mío');
    expect(resetToTemplate(tokens(), [])).toBeNull();
  });

  it('convierte el botón antiguo y duplica con id nuevo', () => {
    const s: EditableSection = { id: 'whatsapp', type: 'whatsapp', enabled: true, ctaLabel: 'Escríbenos' };
    convertCtaToButtons(s);
    expect(s.ctaLabel).toBeUndefined();
    expect(s.buttons).toEqual([{ id: 'btn-1', label: 'Escríbenos', action: 'whatsapp', variant: 'primary', icon: 'message-circle' }]);
    const d = duplicateSection({ ...s, items: [{ id: 'a', title: 'x' }] }, [s]);
    expect(d.id).toBe('whatsapp-1');
    expect(d.buttons).toEqual(s.buttons);
    expect(d.buttons).not.toBe(s.buttons);
  });

  it('elige pestaña y selectores para un campo pedido por la vista previa', () => {
    expect(tabForField('style.bg')).toBe('style');
    expect(tabForField('title')).toBe('content');
    expect(fieldSelectors('title', 2)[0]).toBe('[data-field="items.2.title"]');
    expect(fieldSelectors('x"]; body', undefined)[0]).toBe('[data-field="x]; body"]');
  });
});

describe('puente con la vista previa', () => {
  function setup() {
    const post = vi.fn();
    const frame = ref({ contentWindow: { postMessage: post } } as unknown as HTMLIFrameElement);
    const onSelect = vi.fn();
    const version = ref('v1');
    const scope = effectScope();
    const b = scope.run(() =>
      usePreviewBridge({
        storeOrigin: 'http://localhost:8088',
        frame,
        version: () => version.value,
        payload: () => ({ source: PANEL_SOURCE, type: 'design', design: { v: version.value } }),
        selection: () => ({ sectionId: 'hero' }),
        onSelect,
        listen: false,
      }),
    )!;
    const win = frame.value.contentWindow;
    return { b, post, onSelect, version, scope, win };
  }
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('ignora orígenes, ventanas y formatos no permitidos', () => {
    const { b, onSelect, win, scope } = setup();
    const sel = { source: STORE_SOURCE, type: 'select', selected: { sectionId: 'hero' } };
    b.handleMessage({ origin: 'https://malicioso.com', data: sel, source: win });
    b.handleMessage({ origin: 'http://localhost:8088', data: sel, source: {} as Window });
    b.handleMessage({ origin: 'http://localhost:8088', data: { ...sel, selected: { sectionId: '<script>' } }, source: win });
    b.handleMessage({ origin: 'http://localhost:8088', data: { source: 'otro', type: 'select', selected: { sectionId: 'hero' } }, source: win });
    expect(onSelect).not.toHaveBeenCalled();
    b.handleMessage({ origin: 'http://localhost:8088', data: { ...sel, selected: { sectionId: 'hero', field: 'title' } }, source: win });
    expect(onSelect).toHaveBeenCalledWith({ sectionId: 'hero', field: 'title' });
    scope.stop();
  });

  it('al recibir ready envía el diseño y la selección con el origen exacto; luego con retardo', async () => {
    const { b, post, version, win, scope } = setup();
    b.start();
    b.handleMessage({ origin: 'http://localhost:8088', data: { source: STORE_SOURCE, type: 'ready' }, source: win });
    expect(b.ready.value).toBe(true);
    expect(post).toHaveBeenCalledWith({ source: PANEL_SOURCE, type: 'design', design: { v: 'v1' } }, 'http://localhost:8088');
    expect(post).toHaveBeenCalledWith({ source: PANEL_SOURCE, type: 'select', selected: { sectionId: 'hero' } }, 'http://localhost:8088');
    post.mockClear();
    version.value = 'v2';
    await nextTick();
    version.value = 'v3';
    await nextTick();
    expect(post).not.toHaveBeenCalled();
    vi.advanceTimersByTime(120);
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0]![0]).toMatchObject({ design: { v: 'v3' } });
    b.handleMessage({ origin: 'http://localhost:8088', data: { source: STORE_SOURCE, type: 'invalid', message: 'sections.0: malo' }, source: win });
    expect(b.invalid.value).toBe('sections.0: malo');
    scope.stop();
  });

  it('activa el respaldo si el catálogo no responde a tiempo', () => {
    const { b, scope } = setup();
    b.start();
    vi.advanceTimersByTime(4900);
    expect(b.fallback.value).toBe(false);
    vi.advanceTimersByTime(200);
    expect(b.fallback.value).toBe(true);
    scope.stop();
  });
});

describe('autoguardado', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('agrupa cambios y guarda 1.5 s después del último', async () => {
    const src = ref('a');
    const valid = ref(true);
    const save = vi.fn(async () => '2026-11-29T12:00:00.000Z');
    const scope = effectScope();
    const a = scope.run(() => useAutosave({ source: () => src.value, canSave: () => valid.value, save }))!;
    a.markSaved(null);
    expect(a.unsaved.value).toBe(false);
    src.value = 'b';
    await nextTick();
    vi.advanceTimersByTime(1000);
    src.value = 'c';
    await nextTick();
    vi.advanceTimersByTime(1000);
    expect(save).not.toHaveBeenCalled();
    expect(a.status.value).toBe('pending');
    expect(a.unsaved.value).toBe(true);
    await vi.advanceTimersByTimeAsync(600);
    expect(save).toHaveBeenCalledTimes(1);
    expect(a.status.value).toBe('saved');
    expect(a.unsaved.value).toBe(false);

    // Diseño inválido: no se guarda.
    valid.value = false;
    src.value = 'd';
    await nextTick();
    await vi.advanceTimersByTimeAsync(2000);
    expect(save).toHaveBeenCalledTimes(1);
    expect(a.status.value).toBe('invalid');

    // Error del servidor.
    valid.value = true;
    save.mockRejectedValueOnce(new Error('500'));
    expect(await a.flush()).toBe(false);
    expect(a.status.value).toBe('error');
    expect(await a.flush()).toBe(true);
    expect(save).toHaveBeenCalledTimes(3);
    scope.stop();
  });
});

describe('historial con textos globales', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  it('deshace cambios de textos globales', async () => {
    const scope = effectScope();
    const t = reactive<ThemeTokens>(tokens());
    const sections = ref<EditableSection[]>([]);
    const copy = ref<Record<string, string>>({});
    const h = scope.run(() => useDesignHistory(t, sections, { copy }))!;
    h.markSaved(true);
    copy.value = { ...copy.value, cartTitle: 'Bolsa' };
    await nextTick();
    vi.advanceTimersByTime(400);
    expect(h.past.value).toHaveLength(1);
    h.undo();
    expect(copy.value).toEqual({});
    scope.stop();
  });
});
