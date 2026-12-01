import { describe, expect, it } from 'vitest';
import {
  globalText,
  panelMessageSchema,
  parsePreviewDesign,
  PANEL_SOURCE,
  readPreviewMessage,
  resolveIcon,
  safeUrlSchema,
  sectionText,
  storeCopySchema,
  storeDesignSchema,
  storeSectionSchema,
  themeTokensSchema,
  STORE_ICONS,
} from './index';

const sec = (extra: Record<string, unknown>) => ({ id: 'hero', type: 'hero', ...extra });
const ok = (extra: Record<string, unknown>) => storeSectionSchema.safeParse(sec(extra)).success;

describe('editor visual: textos', () => {
  it('acepta textos planos y respeta los límites de longitud', () => {
    expect(ok({ eyebrow: 'Nuevo', title: 'Hola', subtitle: 'Sub', body: 'Texto largo' })).toBe(true);
    expect(ok({ title: 'x'.repeat(81) })).toBe(false);
    expect(ok({ body: 'x'.repeat(601) })).toBe(false);
  });
  it('solo permite claves de texto conocidas para cada tipo', () => {
    expect(ok({ texts: { openNow: 'Abiertos' } })).toBe(true);
    expect(ok({ texts: { viewAll: 'x' } })).toBe(false);
    expect(ok({ texts: { constructor: 'x' } })).toBe(false);
    expect(ok({ texts: { 'on-click': 'x' } })).toBe(false);
  });
  it('textos por defecto y restablecer', () => {
    expect(sectionText({ type: 'info', texts: {} }, 'hoursTitle')).toBe('Horario');
    expect(sectionText({ type: 'info', texts: { hoursTitle: 'Atendemos' } }, 'hoursTitle')).toBe('Atendemos');
    expect(globalText({}, 'cartTitle')).toBe('Tu carrito');
    expect(storeCopySchema.safeParse({ cartTitle: 'Bolsa' }).success).toBe(true);
    expect(storeCopySchema.safeParse({ __proto__x: 'x' }).success).toBe(false);
    expect(storeCopySchema.safeParse({ innerHTML: '<b>x</b>' }).success).toBe(false);
  });
});

describe('editor visual: íconos', () => {
  it('lista blanca con alias antiguos', () => {
    expect(STORE_ICONS.length).toBeGreaterThan(100);
    expect(ok({ icon: 'rocket' })).toBe(true);
    expect(ok({ icon: null })).toBe(true);
    expect(ok({ icon: '<svg onload=alert(1)>' })).toBe(false);
    expect(ok({ icon: 'Rocket' })).toBe(false);
    expect(resolveIcon('chat')).toBe('message-circle');
    expect(resolveIcon('../../x')).toBeNull();
  });
});

describe('editor visual: botones y enlaces', () => {
  const btn = (b: Record<string, unknown>) => ok({ buttons: [{ id: 'b1', label: 'Comprar', ...b }] });
  it('acciones válidas', () => {
    expect(btn({ action: 'products' })).toBe(true);
    expect(btn({ action: 'whatsapp', icon: 'message-circle' })).toBe(true);
    expect(btn({ action: 'url', url: 'https://instagram.com/mitienda' })).toBe(true);
    expect(btn({ action: 'category', category: 'bebidas' })).toBe(true);
  });
  it('rechaza enlaces peligrosos', () => {
    for (const url of [
      'javascript:alert(1)',
      'JAVASCRIPT:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'vbscript:msgbox(1)',
      '//evil.example',
      'https://user:pass@evil.example',
      'https://evil.example/"onmouseover="x',
      'https://evil.example/<script>',
      'ftp://x.example',
      ' javascript:alert(1)',
    ]) {
      expect(safeUrlSchema.safeParse(url).success, url).toBe(false);
    }
    expect(btn({ action: 'url' })).toBe(false);
    expect(btn({ action: 'category', category: '../admin' })).toBe(false);
  });
  it('máximo 3 botones, etiquetas cortas y sin ids repetidos', () => {
    const b = (id: string) => ({ id, label: 'x' });
    expect(ok({ buttons: [b('a'), b('b'), b('c'), b('d')] })).toBe(false);
    expect(ok({ buttons: [b('a'), b('a')] })).toBe(false);
    expect(ok({ buttons: [{ id: 'a', label: '' }] })).toBe(false);
    expect(ok({ buttons: [{ id: 'a', label: 'x'.repeat(31) }] })).toBe(false);
  });
});

describe('editor visual: colores, espaciado y forma por sección', () => {
  it('exige contraste AA entre texto y fondo (también en degradados)', () => {
    expect(ok({ style: { bg: '#111827', text: '#ffffff' } })).toBe(true);
    expect(ok({ style: { bg: '#ffffff', text: '#eeeeee' } })).toBe(false);
    expect(ok({ style: { bg: '#111827', gradientTo: '#ffffff', text: '#ffffff' } })).toBe(false);
    expect(ok({ style: { bg: '#1e3a8a', gradientTo: '#4c1d95', gradientAngle: 135 } })).toBe(true);
    expect(ok({ style: { text: '#000000' } })).toBe(false);
    expect(ok({ style: { bg: '#ffffff', accent: '#fff7ed' } })).toBe(false);
  });
  it('rechaza valores fuera de la lista blanca o del rango', () => {
    expect(ok({ style: { bg: 'red' } })).toBe(false);
    expect(ok({ style: { bg: '#fff;background:url(x)' } })).toBe(false);
    expect(ok({ style: { paddingY: '999px' } })).toBe(false);
    expect(ok({ style: { colsDesktop: 9 } })).toBe(false);
    expect(ok({ style: { container: { radius: 100 } } })).toBe(false);
    expect(ok({ style: { container: { borderStyle: 'groove' } } })).toBe(false);
    expect(ok({ style: { customCss: 'x' } })).toBe(false);
    expect(ok({ style: { hideOnMobile: true, hideOnDesktop: true } })).toBe(false);
    expect(ok({ style: { paddingY: 'lg', align: 'center', width: 'narrow', colsDesktop: 3, colsMobile: 1, hideOnMobile: true, card: { radius: 20, shadow: 'strong' } } })).toBe(true);
  });
});

describe('editor visual: tokens globales', () => {
  it('estilos por componente y tipografía acotados', () => {
    const t = themeTokensSchema.parse({ components: { button: { radius: 40, borderWidth: 2, borderStyle: 'dashed', borderColor: '#000000', shadow: 'soft' } }, typography: { heading: { scale: 150, weight: 800, tracking: -20, uppercase: true } } });
    expect(t.components.button?.radius).toBe(40);
    expect(() => themeTokensSchema.parse({ components: { button: { radius: 41 } } })).toThrow();
    expect(() => themeTokensSchema.parse({ components: { modal: {} } })).toThrow();
    expect(() => themeTokensSchema.parse({ typography: { heading: { weight: 450 } } })).toThrow();
    expect(() => themeTokensSchema.parse({ typography: { heading: { scale: 500 } } })).toThrow();
    expect(() => themeTokensSchema.parse({ typography: { heading: { fontFamily: 'Comic Sans' } } })).toThrow();
    // Tokens antiguos siguen siendo válidos.
    expect(themeTokensSchema.parse({}).components).toEqual({});
  });
});

describe('vista previa', () => {
  const design = { tokens: themeTokensSchema.parse({}), sections: [{ id: 'hero', type: 'hero', title: 'Hola' }], copy: {} };
  it('valida el borrador con el esquema del backend', () => {
    expect(parsePreviewDesign(design).ok).toBe(true);
    const bad = parsePreviewDesign({ ...design, sections: [{ id: 'hero', type: 'hero', title: '<script>', style: { bg: 'url(javascript:x)' } }] });
    expect(bad.ok).toBe(false);
    expect(storeDesignSchema.safeParse({ ...design, extra: 1 }).success).toBe(false);
  });
  it('ignora mensajes de orígenes no permitidos o mal formados', () => {
    const data = { source: PANEL_SOURCE, type: 'select', selected: { sectionId: 'hero', field: 'title' } };
    expect(readPreviewMessage(panelMessageSchema, { origin: 'https://evil.example', data }, ['http://localhost:8088'])).toBeNull();
    expect(readPreviewMessage(panelMessageSchema, { origin: 'http://localhost:8088', data }, ['http://localhost:8088'])).not.toBeNull();
    expect(readPreviewMessage(panelMessageSchema, { origin: 'http://localhost:8088', data: { ...data, selected: { sectionId: '<img>' } } }, ['http://localhost:8088'])).toBeNull();
    expect(readPreviewMessage(panelMessageSchema, { origin: 'http://localhost:8088', data: { source: 'otro', type: 'select', selected: null } }, ['http://localhost:8088'])).toBeNull();
  });
});

describe('banner de imagen y opciones del hero', () => {
  const slide = { id: 's1', mediaKey: 'm/abc/store/a.webp', alt: 'Promo de tecnología' };
  it('banner solo imagen: alt obligatorio, enlaces seguros, máximo 8', () => {
    expect(storeSectionSchema.safeParse({ id: 'b', type: 'imageBanner', variant: 'single', slides: [slide] }).success).toBe(true);
    expect(storeSectionSchema.safeParse({ id: 'b', type: 'imageBanner', slides: [{ ...slide, alt: '' }] }).success).toBe(false);
    expect(storeSectionSchema.safeParse({ id: 'b', type: 'imageBanner', slides: [{ ...slide, linkAction: 'url', url: 'javascript:alert(1)' }] }).success).toBe(false);
    expect(storeSectionSchema.safeParse({ id: 'b', type: 'imageBanner', slides: [{ ...slide, linkAction: 'product' }] }).success).toBe(false);
    expect(storeSectionSchema.safeParse({ id: 'b', type: 'imageBanner', slides: Array.from({ length: 9 }, (_, i) => ({ ...slide, id: `s${i}` })) }).success).toBe(false);
    expect(storeSectionSchema.safeParse({ id: 'b', type: 'imageBanner', variant: 'carousel', slides: [slide], banner: { autoplay: true, intervalMs: 1000 } }).success).toBe(false);
    expect(storeSectionSchema.safeParse({ id: 'b', type: 'imageBanner', slides: [{ ...slide, mediaKey: 'https://evil.example/x.png' }] }).success).toBe(false);
  });
  it('hero: imagen sola, posición, capa y navbar', () => {
    expect(storeSectionSchema.safeParse({ id: 'hero', type: 'hero', hero: { hideText: true, headerMode: 'below', height: 'screen', textPosition: 'bottom-left', overlayColor: '#000000', overlayOpacity: 40 } }).success).toBe(true);
    expect(storeSectionSchema.safeParse({ id: 'hero', type: 'hero', hero: { overlayOpacity: 95 } }).success).toBe(false);
    expect(storeSectionSchema.safeParse({ id: 'hero', type: 'hero', hero: { textPosition: 'middle' } }).success).toBe(false);
    expect(storeSectionSchema.safeParse({ id: 'hero', type: 'hero', hero: { css: 'x' } }).success).toBe(false);
  });
  it('estilo de sección: espaciado arriba/abajo e imagen de fondo con capa', () => {
    expect(ok({ style: { paddingTop: 'none', paddingBottom: 'xl', bgMediaKey: 'm/abc/store/bg.webp', bgMediaOverlay: 60 } })).toBe(true);
    expect(ok({ style: { bgMediaKey: 'url(x)' } })).toBe(false);
  });
});

describe('categorías con imagen', () => {
  it('opciones de visualización validadas', () => {
    expect(storeSectionSchema.safeParse({ id: 'categories', type: 'categories', categoryDisplay: { showImages: true, shape: 'card' } }).success).toBe(true);
    expect(storeSectionSchema.safeParse({ id: 'categories', type: 'categories', categoryDisplay: { shape: 'hexagon' } }).success).toBe(false);
    expect(storeSectionSchema.safeParse({ id: 'categories', type: 'categories', categoryDisplay: { showImages: true, url: 'x' } }).success).toBe(false);
  });
});
