import { describe, expect, it } from 'vitest';
import {
  LEGACY_ICON_ALIASES,
  PANEL_SOURCE,
  STORE_ICONS,
  STORE_SOURCE,
  contrastRatio,
  storeMessageSchema,
  type SectionStyle,
  type StoreDesign,
} from '@vendeya/shared';
import { buildTheme } from '../utils/theme';
import { sectionColumns, sectionStyleCss, sectionStylePalette, sectionVisibilityClass, sectionsCss } from '../utils/section-style';
import { STORE_ICON_COMPONENTS, iconComponent } from '../utils/icons';
import { applyPreviewDesign, handlePanelMessage, parseOrigins, selectionSelector, storeMessage } from '../utils/preview';
import type { StoreInfo } from '../types/api';

const main = buildTheme({}).light;

describe('estilo propio de sección', () => {
  it('deriva una paleta AA para fondos claros, oscuros y degradados', () => {
    const styles: SectionStyle[] = [{ bg: '#ffffff' }, { bg: '#0b1020' }, { bg: '#fde68a', accent: '#b45309' }, { bg: '#1e3a8a', gradientTo: '#312e81' }, { bg: '#7c3aed', text: '#ffffff' }];
    for (const st of styles) {
      const p = sectionStylePalette(main, st)!;
      const ends = [st.bg!, ...(st.gradientTo ? [st.gradientTo] : [])];
      for (const e of ends) {
        expect(contrastRatio(p.text, e)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(p.muted, e)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(p.primaryText, e)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(p.primary, e)).toBeGreaterThanOrEqual(3);
      }
      expect(contrastRatio(p.onPrimary, p.primary)).toBeGreaterThanOrEqual(4.5);
    }
    expect(sectionStylePalette(main, { paddingY: 'lg' })).toBeNull();
  });

  it('genera CSS con ámbito por id: colores, degradado, espaciado, ancho, columnas y componentes', () => {
    const css = sectionStyleCss(
      {
        id: 'promo-1',
        style: {
          bg: '#1e3a8a',
          gradientTo: '#312e81',
          gradientAngle: 90,
          paddingY: 'xl',
          width: 'narrow',
          colsDesktop: 5,
          colsMobile: 1,
          container: { radius: 24 },
          card: { shadow: 'medium' },
          button: { radius: 0 },
        },
      },
      main,
    );
    expect(css).toContain('.vy-sc-promo-1.vy-sc-promo-1{--c-bg:30 58 138');
    expect(css).toContain('background-image:linear-gradient(90deg,#1e3a8a,#312e81)');
    expect(css).toContain('.vy-s-promo-1.vy-s-promo-1{padding-top:calc(var(--space) * 4.5)');
    expect(css).toContain('.vy-s-promo-1.vy-s-promo-1 .wrap{max-width:48rem}');
    expect(css).toContain('.vy-cols{grid-template-columns:repeat(1,minmax(0,1fr))}');
    expect(css).toContain('@media (min-width:1024px){.vy-s-promo-1.vy-s-promo-1 .vy-cols{grid-template-columns:repeat(5,minmax(0,1fr))}');
    expect(css).toContain('.vy-s-promo-1.vy-s-promo-1.vy-s-promo-1{--section-radius:24px');
    expect(css).toContain('.vy-s-promo-1.vy-s-promo-1.vy-s-promo-1 :is(.card-minimal');
    expect(css).toContain(':is(.btn,.btn-primary');
    expect(css).not.toMatch(/[<>]/);
  });

  it('rechaza ids y valores no válidos', () => {
    expect(sectionStyleCss({ id: 'x}body{display:none', style: { paddingY: 'lg' } }, main)).toBe('');
    expect(sectionStyleCss({ id: 'ok', style: { bg: 'red' as string, paddingY: 'huge' as never } }, main)).toBe('');
    expect(sectionsCss([{ id: 'a' }, { id: 'b', style: { align: 'center' } }], main)).toBe('');
  });

  it('columnas por punto de quiebre y visibilidad responsive', () => {
    expect(sectionColumns({ colsDesktop: 6 })).toEqual({ m: 2, t: 3, d: 6 });
    expect(sectionColumns({ colsMobile: 3 })).toEqual({ m: 3, t: 3, d: 4 });
    expect(sectionColumns({ colsDesktop: 9, colsMobile: 0 })).toEqual({ m: 1, t: 3, d: 6 });
    expect(sectionColumns({})).toBeNull();
    expect(sectionVisibilityClass({ hideOnMobile: true })).toBe('max-md:!hidden');
    expect(sectionVisibilityClass({ hideOnDesktop: true })).toBe('md:!hidden');
    expect(sectionVisibilityClass({ hideOnDesktop: true, hideOnMobile: true })).toBe('');
  });
});

describe('íconos', () => {
  it('el mapa cubre todos los STORE_ICONS con componentes reales', () => {
    expect(Object.keys(STORE_ICON_COMPONENTS).sort()).toEqual([...STORE_ICONS].sort());
    for (const name of STORE_ICONS) expect(STORE_ICON_COMPONENTS[name], name).toBeTruthy();
  });
  it('acepta alias antiguos y rechaza nombres fuera de la lista', () => {
    for (const [alias, icon] of Object.entries(LEGACY_ICON_ALIASES)) expect(iconComponent(alias)).toBe(STORE_ICON_COMPONENTS[icon]);
    expect(iconComponent('skull')).toBeNull();
    expect(iconComponent('<svg>')).toBeNull();
    expect(iconComponent(null)).toBeNull();
  });
});

describe('vista previa del editor', () => {
  const PANEL = 'http://localhost:8088';
  const design: StoreDesign = {
    tokens: buildTheme({ primary: '#0f766e' }).tokens,
    sections: [
      { id: 'hero', type: 'hero', enabled: true, title: 'Borrador', mediaKey: 'm/1/store/a.jpg' },
      { id: 'gal', type: 'gallery', enabled: true, items: [{ title: 'Foto', mediaKey: 'm/1/store/b.jpg' }, { title: 'Otra' }] },
    ],
    copy: { cartTitle: 'Tu bolsa' },
  };

  it('lista blanca de orígenes: configurada más el propio origen (127.0.0.1, localhost, Railway)', () => {
    expect(parseOrigins('', PANEL)).toEqual([PANEL]);
    expect(parseOrigins('https://app.vendeya.co, http://localhost:5173 ,javascript:alert(1),https://x.co/path', PANEL)).toEqual(['https://app.vendeya.co', 'http://localhost:5173', PANEL]);
    // El panel abierto en 127.0.0.1 dentro del mismo catálogo se acepta aunque la lista diga localhost.
    expect(parseOrigins('http://localhost:8088', 'http://127.0.0.1:8088')).toContain('http://127.0.0.1:8088');
    expect(parseOrigins('http://localhost:8088', 'null')).toEqual(['http://localhost:8088']);
  });

  it('ignora orígenes no permitidos y mensajes mal formados', () => {
    const data = { source: PANEL_SOURCE, type: 'design', design };
    expect(handlePanelMessage({ origin: 'https://evil.example', data }, [PANEL])).toBeNull();
    expect(handlePanelMessage({ origin: PANEL, data: { ...data, source: 'otro' } }, [PANEL])).toBeNull();
    expect(handlePanelMessage({ origin: PANEL, data: { source: PANEL_SOURCE, type: 'eval', code: 'x' } }, [PANEL])).toBeNull();
    expect(handlePanelMessage({ origin: PANEL, data: 'texto' }, [PANEL])).toBeNull();
    expect(handlePanelMessage({ origin: PANEL, data: { source: PANEL_SOURCE, type: 'scrollTo', sectionId: '"]{}' } }, [PANEL])).toBeNull();
  });

  it('valida el borrador con el esquema del backend', () => {
    const bad = handlePanelMessage({ origin: PANEL, data: { source: PANEL_SOURCE, type: 'design', design: { ...design, tokens: { primary: 'red' } } } }, [PANEL]);
    expect(bad?.kind).toBe('invalid');
    const xss = handlePanelMessage(
      { origin: PANEL, data: { source: PANEL_SOURCE, type: 'design', design: { ...design, sections: [{ id: 'b', type: 'banner', buttons: [{ id: 'x', label: 'Ir', action: 'url', url: 'javascript:alert(1)' }] }] } } },
      [PANEL],
    );
    expect(xss?.kind).toBe('invalid');
    const ok = handlePanelMessage({ origin: PANEL, data: { source: PANEL_SOURCE, type: 'design', design, media: { logoUrl: null } } }, [PANEL]);
    expect(ok?.kind).toBe('design');
    const sel = handlePanelMessage({ origin: PANEL, data: { source: PANEL_SOURCE, type: 'select', selected: { sectionId: 'hero', field: 'title' } } }, [PANEL]);
    expect(sel).toEqual({ kind: 'select', selected: { sectionId: 'hero', field: 'title' } });
  });

  it('aplica el borrador sin tocar productos ni categorías, con las imágenes del panel', () => {
    const store = {
      name: 'Tienda',
      slug: 'tienda',
      logoUrl: 'https://files/logo.png',
      categories: [{ id: 'c1', name: 'Ropa', slug: 'ropa', parentId: null }],
      theme: { tokens: {} },
      sections: [{ id: 'gal', type: 'gallery', mediaKey: undefined, items: [{ title: 'Foto', mediaKey: 'm/1/store/b.jpg', mediaUrl: 'https://files/b-signed' }] }],
      zones: [],
    } as unknown as StoreInfo;
    const out = applyPreviewDesign(store, design, { logoUrl: null, sections: { hero: { mediaUrl: 'https://files/a-signed' } } });
    expect(out.categories).toBe(store.categories);
    expect(out.logoUrl).toBeNull();
    expect(out.copy).toEqual({ cartTitle: 'Tu bolsa' });
    expect(out.theme.tokens.primary).toBe('#0f766e');
    expect(out.sections[0]!.mediaUrl).toBe('https://files/a-signed');
    // Sin URL del panel se reutiliza la publicada con la misma clave.
    expect(out.sections[1]!.items![0]!.mediaUrl).toBe('https://files/b-signed');
    expect(out.sections[1]!.items![1]!.mediaUrl).toBeNull();
  });

  it('mensajes del catálogo cumplen el esquema compartido', () => {
    expect(storeMessageSchema.safeParse(storeMessage({ type: 'ready' })).success).toBe(true);
    expect(storeMessage({ type: 'select', selected: { sectionId: '@header' } }).source).toBe(STORE_SOURCE);
    expect(storeMessageSchema.safeParse(storeMessage({ type: 'invalid', message: 'x' })).success).toBe(true);
  });

  it('selector de selección escapado', () => {
    expect(selectionSelector({ sectionId: 'hero', item: 2, field: 'title' })).toBe('[data-vy-section="hero"] [data-vy-item="2"] [data-vy-field="title"]');
  });
});
