import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { HERO_MIN_TEXT_OVERLAY, STORE_SCOPE_CLASS, contrastRatio, sectionVariant, type StoreDesign } from '@vendeya/shared';
import { bannerBox, bannerLink, bannerOptions, carouselAutoplay, carouselInterval, normalizeSlides, safeMediaUrl, wrapIndex } from '../utils/banner';
import { blend, focalPosition, heroOverlay, minOverlayAlpha, MIN_TEXT_OVERLAY, textPositionClass } from '../utils/hero';
import { headerOverlay } from '../utils/visual';
import { headerOverlayInset, resolveHeader } from '../utils/header';
import { resolveCustomCss } from '../utils/custom-css';
import { STORE_SCOPE } from '../utils/scope';
import { applyPreviewDesign, previewCssSource } from '../utils/preview';
import { sectionStyleCss } from '../utils/section-style';
import { buildTheme } from '../utils/theme';
import type { StoreInfo } from '../types/api';

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const ctx = { to: (p = '') => `/t/demo${p}`, waHref: 'https://wa.me/573001112233?text=hola', categories: ['ropa', 'zapatos'] };

describe('enlaces de los banners', () => {
  it('construye cada acción', () => {
    expect(bannerLink({ linkAction: 'products' }, ctx)).toEqual({ href: '#productos', internal: false, external: false });
    expect(bannerLink({ linkAction: 'product', product: 'camisa-azul' }, ctx)).toEqual({ href: '/t/demo/p/camisa-azul', internal: true, external: false });
    expect(bannerLink({ linkAction: 'category', category: 'ropa' }, ctx)).toEqual({ href: '/t/demo/c/ropa', internal: true, external: false });
    expect(bannerLink({ linkAction: 'whatsapp' }, ctx)).toMatchObject({ href: ctx.waHref, external: true });
    expect(bannerLink({ linkAction: 'url', url: 'https://ejemplo.co/promo?x=1' }, ctx)).toEqual({ href: 'https://ejemplo.co/promo?x=1', internal: false, external: true });
    expect(bannerLink({ linkAction: 'none' }, ctx)).toBeNull();
  });

  it('rechaza URL inseguras, slugs inválidos, categorías inexistentes y WhatsApp sin número', () => {
    for (const url of [
      'javascript:alert(1)',
      'JAVASCRIPT:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'https://user:pass@evil.co',
      'https://evil.co/"onmouseover="x',
      '//evil.co',
      '/relativa',
      'vbscript:msgbox(1)',
      'https://evil.co/a b',
      '',
      undefined,
    ]) {
      expect(bannerLink({ linkAction: 'url', url }, ctx), String(url)).toBeNull();
    }
    expect(bannerLink({ linkAction: 'product', product: '../admin' }, ctx)).toBeNull();
    expect(bannerLink({ linkAction: 'product' }, ctx)).toBeNull();
    expect(bannerLink({ linkAction: 'category', category: 'no-existe' }, ctx)).toBeNull();
    expect(bannerLink({ linkAction: 'category', category: 'Ropa<' }, ctx)).toBeNull();
    expect(bannerLink({ linkAction: 'whatsapp' }, { ...ctx, waHref: null })).toBeNull();
  });

  it('solo dibuja banners con imagen firmada segura; alt obligatorio con respaldo', () => {
    const list = normalizeSlides([
      { id: 'a', mediaUrl: 'https://cdn.example.com/a.webp', alt: 'Promo de tecnología', fit: 'cover', focalX: 140, focalY: -3 },
      { id: 'b', mediaUrl: 'javascript:alert(1)', alt: 'x' },
      { id: 'c', alt: 'sin imagen' },
      { id: 'd', mediaUrl: '/img/d.png', mediaUrlMobile: 'https://cdn.example.com/d-m.png"><script>', fit: 'raro' },
    ]);
    expect(list.map((s) => s.id)).toEqual(['a', 'd']);
    expect(list[0]).toMatchObject({ index: 0, fit: 'cover', focalX: 100, focalY: 0, width: 1600, height: 600 });
    expect(list[1]).toMatchObject({ index: 1, fit: 'natural', alt: 'Banner 2', srcMobile: null });
    expect(normalizeSlides(Array.from({ length: 12 }, (_, i) => ({ id: `s${i}`, mediaUrl: `/i/${i}.png`, alt: 'Banner de prueba' })))).toHaveLength(8);
    expect(safeMediaUrl('//evil.co/x.png')).toBeNull();
  });

  it('caja: natural nunca fija alto; cover/contain usan el alto por dispositivo y el punto focal', () => {
    const o = bannerOptions({ heightDesktop: 'lg', heightMobile: 'auto', radius: 16 });
    expect(bannerBox('natural', o).attrs).toEqual({});
    const cover = bannerBox('cover', o, 20, 80);
    expect(cover.attrs).toEqual({ 'data-hd': '' });
    expect(cover.style).toMatchObject({ '--vy-bh-d': '500px', '--vy-fit': 'cover', '--vy-pos': '20% 80%', borderRadius: '16px' });
    expect(bannerBox('contain', bannerOptions({ heightMobile: 'sm' })).style['--vy-fit']).toBe('contain');
    // Opciones inválidas: campo por campo, con valores por defecto.
    expect(bannerOptions({ heightDesktop: 'gigante', radius: 12, intervalMs: 50 })).toMatchObject({ heightDesktop: 'auto', radius: 12, intervalMs: 5000, arrows: true, dots: true });
  });
});

describe('carrusel: avance automático', () => {
  const on = { autoplay: true };
  it('solo si está activado, hay más de un banner y hay movimiento', () => {
    expect(carouselAutoplay(on, 3, 'subtle', false)).toBe(true);
    expect(carouselAutoplay(on, 3, 'subtle', true)).toBe(false); // prefers-reduced-motion
    expect(carouselAutoplay(on, 3, 'none', false)).toBe(false); // motion: none
    expect(carouselAutoplay({ autoplay: false }, 3, 'expressive', false)).toBe(false);
    expect(carouselAutoplay(on, 1, 'subtle', false)).toBe(false);
  });
  it('intervalo acotado y vuelta al inicio', () => {
    expect(carouselInterval(100)).toBe(3000);
    expect(carouselInterval(99999)).toBe(12000);
    expect(carouselInterval('x')).toBe(5000);
    expect(wrapIndex(3, 3)).toBe(0);
    expect(wrapIndex(-1, 3)).toBe(2);
  });
  it('la variante carousel es válida para imageBanner', () => {
    expect(sectionVariant({ type: 'imageBanner', variant: 'carousel' })).toBe('carousel');
    expect(sectionVariant({ type: 'imageBanner' })).toBe('single');
  });
});

describe('hero: capa de contraste con texto sobre imagen', () => {
  const worstFor = (text: string) => (text === '#ffffff' ? '#ffffff' : '#000000');
  it('impone opacidad mínima y texto AA en el peor píxel, con cualquier color de capa', () => {
    for (const overlayColor of [undefined, '#000000', '#ffffff', '#1e3a8a', '#facc15', '#777777', '#808080', '#e11d48']) {
      for (const overlayOpacity of [undefined, 0, 10, 45, 90]) {
        const o = heroOverlay({ overlayColor, overlayOpacity }, true);
        expect(o.opacity).toBeGreaterThanOrEqual(MIN_TEXT_OVERLAY / 100);
        expect(o.opacity).toBeLessThanOrEqual(0.9);
        expect(contrastRatio(o.text, blend(o.color, worstFor(o.text), o.opacity)), `${overlayColor}@${overlayOpacity}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
  it('negro por defecto con texto blanco; capa clara → texto oscuro; respeta una opacidad mayor', () => {
    expect(heroOverlay({}, true)).toMatchObject({ color: '#000000', text: '#ffffff' });
    expect(heroOverlay({ overlayColor: '#ffffff' }, true).text).toBe('#111827');
    expect(heroOverlay({ overlayOpacity: 80 }, true).opacity).toBe(0.8);
    expect(minOverlayAlpha('#000000', '#ffffff')).toBeGreaterThan(0.45);
  });
  it('sin texto (solo imagen) usa la capa del comercio tal cual', () => {
    expect(heroOverlay({ overlayOpacity: 0 }, false).opacity).toBe(0);
    expect(heroOverlay({ overlayOpacity: 20, overlayColor: '#123456' }, false)).toMatchObject({ opacity: 0.2, color: '#123456' });
  });
  it('posición del texto y punto focal', () => {
    expect(textPositionClass('top-left')).toBe('justify-start items-start text-left');
    expect(textPositionClass('center')).toBe('justify-center items-center text-center');
    expect(textPositionClass('bottom-right')).toBe('justify-end items-end text-right');
    expect(focalPosition(120, 'x')).toBe('100% 50%');
  });
});

describe('hero y cabecera: superposición', () => {
  const variantOf = (s: { type: string; variant?: string }) => sectionVariant(s as Parameters<typeof sectionVariant>[0]);
  const hero = { id: 'h', type: 'hero', variant: 'image', mediaUrl: 'https://x/y.jpg' };
  it('solo imagen: la cabecera transparente NO se superpone salvo headerMode over', () => {
    expect(headerOverlay('transparent', true, [{ ...hero, hero: { hideText: true } }], variantOf).overlay).toBe(false);
    expect(headerOverlay('transparent', true, [{ ...hero, hero: { hideText: true, headerMode: 'over' } }], variantOf)).toMatchObject({ overlay: true, photo: true });
  });
  it('below = sólida arriba; over = superpuesta con cualquier piel (no la flotante)', () => {
    expect(headerOverlay('transparent', true, [{ ...hero, hero: { headerMode: 'below' } }], variantOf).overlay).toBe(false);
    expect(headerOverlay('classic', true, [{ ...hero, hero: { headerMode: 'over' } }], variantOf).overlay).toBe(true);
    expect(headerOverlay('floating', true, [{ ...hero, hero: { headerMode: 'over' } }], variantOf).overlay).toBe(false);
    expect(headerOverlay('classic', false, [{ ...hero, hero: { headerMode: 'over' } }], variantOf).overlay).toBe(false);
  });
  it('el relleno de la portada cubre la fila del menú y el buscador móvil', () => {
    const base = resolveHeader({ headerStyle: 'transparent', template: 'grid', preset: 'x', header: { layout: 'stacked', navStyle: 'plain' } });
    expect(headerOverlayInset(base, true)).toEqual({ m: 65, d: 110 });
    expect(headerOverlayInset(base, false)).toEqual({ m: 65, d: 65 });
    const search = resolveHeader({ headerStyle: 'transparent', template: 'grid', preset: 'x', header: { layout: 'search', search: 'bar', height: 'tall' } });
    expect(headerOverlayInset(search, true)).toEqual({ m: 129, d: 122 });
  });
  it('el CSS usa el alto real (--vy-hh) y no rellena la portada "solo imagen" con cabecera encima', () => {
    const css = read('../assets/css/main.css');
    expect(css).toContain('margin-bottom: calc(-1 * var(--vy-hh');
    expect(css).toContain(":first-child:not([data-hero-bleed]) { padding-top: var(--vy-hh");
  });
});

describe('estilo de sección: espaciado arriba/abajo', () => {
  const main = buildTheme({}).light;
  it('paddingTop / paddingBottom mandan sobre paddingY', () => {
    const css = sectionStyleCss({ id: 'promo', style: { paddingY: 'lg', paddingTop: 'none' } }, main);
    expect(css).toContain('padding-top:0px;padding-bottom:calc(var(--space) * 3)');
    expect(sectionStyleCss({ id: 'p2', style: { paddingBottom: 'sm' } }, main)).toContain('{padding-bottom:calc(var(--space) * 1.25)}');
  });
});

describe('CSS personalizado: re-saneado antes de inyectar', () => {
  const origin = 'https://assets.vendeya.co';
  it('CSS válido queda con alcance .vy-store', () => {
    const r = resolveCustomCss('.card { border-radius: 2px; color: #b91c1c }', origin);
    expect(r.error).toBeNull();
    expect(r.css).toContain('.vy-store .card');
    // Idempotente: lo que ya viene con alcance del API no se duplica.
    expect(resolveCustomCss(r.css, origin).css).toBe(r.css);
  });
  it('los intentos de inyección no producen estilo', () => {
    for (const evil of [
      '</style><script>alert(1)</script>',
      '.a{color:red}</style><img src=x onerror=alert(1)>',
      '@import url(https://evil.co/x.css);',
      '.a{background:url(javascript:alert(1))}',
      '.a{background:url(https://evil.co/track.png)}',
      '.a{width:expression(alert(1))}',
      'body{display:none}',
      ':root{--x:1}',
      '.a{position:fixed;inset:0}',
      '.a{behavior:url(x.htc)}',
      '.a{-moz-binding:url(x)}',
      '.a{content:"\\3c script"}',
      '@font-face{font-family:x;src:url(https://evil.co/f.woff)}',
    ]) {
      const r = resolveCustomCss(evil, origin);
      expect(r.css, evil).toBe('');
      expect(r.error, evil).toBeTruthy();
    }
    expect(resolveCustomCss(42, origin)).toEqual({ css: '', error: null });
  });
  it('en la vista previa solo se usa la fuente si está activada', () => {
    expect(previewCssSource({ customCss: { source: '.a{color:red}', enabled: false } })).toBe('');
    expect(previewCssSource({ customCss: { source: '.a{color:red}', enabled: true } })).toBe('.a{color:red}');
    expect(previewCssSource(null)).toBe('');
  });
  it('la clase de alcance envuelve la tienda y los paneles teletransportados; se inyecta con textContent después del tema', () => {
    expect(STORE_SCOPE_CLASS).toBe('vy-store');
    expect(MIN_TEXT_OVERLAY).toBe(HERO_MIN_TEXT_OVERLAY);
    const layout = read('../pages/t/[slug].vue');
    expect(layout).toMatch(/:class="STORE_SCOPE"/);
    expect(STORE_SCOPE).toBe(STORE_SCOPE_CLASS);
    expect(layout).toMatch(/key: 'vy-theme'[\s\S]*key: 'vy-sections'[\s\S]*key: 'vy-custom-css', textContent: customCss\.value/);
    expect(layout).not.toMatch(/v-html=/);
    const panel = read('../components/ui/OverlayPanel.vue');
    expect(panel).toContain('const scope = STORE_SCOPE;');
    expect(panel).toMatch(/:class="\[panelClass, scope\]"/);
  });
});

describe('vista previa: imágenes de banners por clave publicada', () => {
  it('reutiliza la URL publicada con la misma clave y descarta claves nuevas sin URL', () => {
    const store = {
      name: 'Demo',
      slug: 'demo',
      sections: [
        {
          id: 'bn',
          type: 'imageBanner',
          slides: [{ id: 'a', mediaKey: 's/a.webp', mediaUrl: 'https://cdn/a.webp', alt: 'Promo A', fit: 'natural', focalX: 50, focalY: 50, linkAction: 'none' }],
        },
        { id: 'hero', type: 'hero', hero: { mediaKeyMobile: 's/m.webp' }, mediaUrlMobile: 'https://cdn/m.webp', style: { bgMediaKey: 's/bg.webp' }, bgMediaUrl: 'https://cdn/bg.webp' },
      ],
      theme: { tokens: {} },
      categories: [],
    } as unknown as StoreInfo;
    const design = {
      tokens: {},
      copy: {},
      sections: [
        {
          id: 'bn',
          type: 'imageBanner',
          enabled: true,
          slides: [
            { id: 'a', mediaKey: 's/a.webp', alt: 'Promo A', fit: 'natural', focalX: 50, focalY: 50, linkAction: 'none' },
            { id: 'b', mediaKey: 's/nueva.webp', alt: 'Promo B', fit: 'natural', focalX: 50, focalY: 50, linkAction: 'none' },
          ],
        },
        { id: 'hero', type: 'hero', enabled: true, hero: { mediaKeyMobile: 's/m.webp' }, style: { bgMediaKey: 's/otra.webp' } },
      ],
    } as unknown as StoreDesign;
    const out = applyPreviewDesign(store, design, null);
    expect(out.sections[0]!.slides!.map((s) => s.mediaUrl)).toEqual(['https://cdn/a.webp', null]);
    expect(out.sections[1]!.mediaUrlMobile).toBe('https://cdn/m.webp');
    expect(out.sections[1]!.bgMediaUrl).toBeNull();

    // Con `media` del panel (por índice), mandan esas URLs; las inseguras se descartan.
    const withMedia = applyPreviewDesign(store, design, {
      sections: {
        bn: { slides: ['https://cdn/a2.webp', 'https://cdn/b.webp'], slidesMobile: [null, null] },
        hero: { mediaUrlMobile: 'https://cdn/m2.webp', bgMediaUrl: 'https://cdn/bg2.webp' },
      },
    } as never);
    expect(withMedia.sections[0]!.slides!.map((s) => s.mediaUrl)).toEqual(['https://cdn/a2.webp', 'https://cdn/b.webp']);
    expect(withMedia.sections[1]!.mediaUrlMobile).toBe('https://cdn/m2.webp');
    expect(withMedia.sections[1]!.bgMediaUrl).toBe('https://cdn/bg2.webp');
  });
});
