import {
  CARD_STYLES,
  derivePalette,
  FEATURED_TEMPLATE_IDS,
  HEADER_STYLES,
  MOTIONS,
  PATTERNS,
  SECTION_VARIANTS,
  sectionVariant,
  STORE_TEMPLATES,
  themeTokensSchema,
  type StoreTemplate,
  type ThemeTokens,
} from '@vendeya/shared';
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import {
  CARD_DESCRIPTIONS,
  CARD_LABELS,
  filterTemplates,
  HEADER_DESCRIPTIONS,
  HEADER_LABELS,
  MOTION_DESCRIPTIONS,
  MOTION_LABELS,
  PATTERN_DESCRIPTIONS,
  PATTERN_LABELS,
  VARIANT_DESCRIPTIONS,
  VARIANT_LABELS,
} from './api';
import { GLYPHS } from './glyphs';
import GlobalStyles from './GlobalStyles.vue';
import HeaderStylePicker from './HeaderStylePicker.vue';
import { cardCss } from './look';
import PatternBg from './PatternBg.vue';
import TemplateGallery from './TemplateGallery.vue';
import TemplateThumb from './TemplateThumb.vue';
import VariantGlyph from './VariantGlyph.vue';

const allVariants = [...new Set(Object.values(SECTION_VARIANTS).flat())] as string[];
const filled = (m: Record<string, string>, keys: readonly string[]) => keys.every((k) => typeof m[k] === 'string' && m[k]!.trim().length > 0);

describe('etiquetas completas', () => {
  it('cada variante de sección tiene nombre, descripción y dibujo', () => {
    expect(filled(VARIANT_LABELS, allVariants)).toBe(true);
    expect(filled(VARIANT_DESCRIPTIONS, allVariants)).toBe(true);
    for (const v of allVariants) expect((GLYPHS as Record<string, unknown[]>)[v]?.length, v).toBeGreaterThan(0);
    // Las nuevas variantes tienen su nombre en español.
    expect(VARIANT_LABELS.bento).toBe('Bento');
    expect(VARIANT_LABELS.marquee).toBe('Cinta en movimiento');
    expect(VARIANT_LABELS.glass).toBe('Vidrio');
    expect(VARIANT_LABELS.poster).toBe('Póster');
  });

  it('cabeceras, tarjetas, patrones y animaciones tienen nombre y descripción', () => {
    expect(filled(HEADER_LABELS, HEADER_STYLES) && filled(HEADER_DESCRIPTIONS, HEADER_STYLES)).toBe(true);
    expect(filled(CARD_LABELS, CARD_STYLES) && filled(CARD_DESCRIPTIONS, CARD_STYLES)).toBe(true);
    expect(filled(PATTERN_LABELS, PATTERNS) && filled(PATTERN_DESCRIPTIONS, PATTERNS)).toBe(true);
    expect(filled(MOTION_LABELS, MOTIONS) && filled(MOTION_DESCRIPTIONS, MOTIONS)).toBe(true);
    expect(HEADER_LABELS.floating).toBe('Flotante');
    expect(HEADER_LABELS.transparent).toBe('Transparente');
    expect(CARD_LABELS.glass).toBe('Vidrio');
    expect(CARD_LABELS.lift).toBe('Elevación');
    expect(MOTION_LABELS).toEqual({ none: 'Sin animación', subtle: 'Sutil', expressive: 'Expresiva' });
  });

  it('todas las plantillas usan variantes con nombre', () => {
    for (const t of STORE_TEMPLATES) for (const s of t.sections) expect(VARIANT_LABELS[sectionVariant(s)], `${t.id}/${s.id}`).toBeTruthy();
  });
});

describe('dibujos de variantes y patrones', () => {
  it('las variantes nuevas se dibujan distinto entre sí', () => {
    const svgs = ['bento', 'mesh', 'marquee', 'rail', 'glass', 'poster'].map((v) => mount(VariantGlyph, { props: { variant: v } }).html());
    expect(new Set(svgs).size).toBe(svgs.length);
    expect(mount(VariantGlyph, { props: { variant: 'marquee' } }).findAll('path').length).toBe(2);
    // Variante desconocida: cae en la cuadrícula.
    expect(mount(VariantGlyph, { props: { variant: 'zzz' } }).html()).toBe(mount(VariantGlyph, { props: { variant: 'grid' } }).html());
  });

  it('malla, aurora y grano se dibujan sin animación', () => {
    const mesh = mount(PatternBg, { props: { pattern: 'mesh', colors: ['#ff0000', '#00ff00'] } });
    expect(mesh.findAll('radialGradient')).toHaveLength(3);
    expect(mesh.html()).toContain('#ff0000');
    expect(mount(PatternBg, { props: { pattern: 'aurora' } }).findAll('radialGradient')).toHaveLength(3);
    const noise = mount(PatternBg, { props: { pattern: 'noise' } });
    expect(noise.find('feTurbulence').exists()).toBe(true);
    for (const pt of PATTERNS) expect(mount(PatternBg, { props: { pattern: pt } }).html()).not.toMatch(/<animate/);
    expect(mount(PatternBg, { props: { pattern: 'none' } }).find('svg').exists()).toBe(false);
  });
});

describe('estilos de tarjeta', () => {
  const p = derivePalette(themeTokensSchema.parse({}));
  it('vidrio es translúcido con desenfoque y elevación tiene sombra marcada', () => {
    expect(cardCss('glass', p, 12)).toMatchObject({ backdropFilter: 'blur(10px)', borderRadius: '12px' });
    expect(cardCss('glass', p, 12).background).toContain('/ .55');
    expect(cardCss('glass', derivePalette(themeTokensSchema.parse({ mode: 'dark' })), 12).background).toContain('/ .08');
    expect(cardCss('lift', p, 8).boxShadow).toContain('24px');
    expect(cardCss('minimal', p, 8).background).toBe('transparent');
  });
});

describe('miniaturas de plantillas', () => {
  const base = STORE_TEMPLATES[0]!;
  const withTokens = (tokens: Partial<StoreTemplate['tokens']>, sections = base.sections): StoreTemplate => ({ ...base, tokens: { ...base.tokens, ...tokens }, sections });

  it('reflejan cabecera, portada, patrón y tarjetas de cada plantilla', () => {
    for (const t of STORE_TEMPLATES) {
      const w = mount(TemplateThumb, { props: { template: t } });
      const root = w.find('[data-header]');
      expect(root.attributes('data-header')).toBe(t.tokens.headerStyle);
      expect(root.attributes('data-card')).toBe(t.tokens.cardStyle);
      expect(root.attributes('data-pattern')).toBe(t.tokens.pattern);
      const hero = t.sections.find((s) => s.type === 'hero' && s.enabled);
      if (hero) expect(root.attributes('data-hero')).toBe(sectionVariant(hero));
      w.unmount();
    }
  });

  it('la cabecera flotante es una píldora sobre la portada y la transparente no tiene fondo', () => {
    const floating = mount(TemplateThumb, { props: { template: withTokens({ headerStyle: 'floating' }) } }).find('[data-part="header"]');
    expect(floating.classes()).toContain('absolute');
    expect(floating.attributes('style')).toContain('border-radius: 999px');
    const transparent = mount(TemplateThumb, { props: { template: withTokens({ headerStyle: 'transparent' }) } }).find('[data-part="header"]');
    expect(transparent.classes()).toContain('absolute');
    expect(transparent.attributes('style')).toContain('background: transparent');
    const classic = mount(TemplateThumb, { props: { template: withTokens({ headerStyle: 'classic' }) } }).find('[data-part="header"]');
    expect(classic.classes()).not.toContain('absolute');
  });

  it('dibuja portada bento, cinta y malla', () => {
    const hero = (variant: string) => withTokens({}, [{ id: 'hero', type: 'hero', enabled: true, variant, title: 'Hola' }]);
    expect(mount(TemplateThumb, { props: { template: hero('marquee') } }).find('[data-part="marquee"]').exists()).toBe(true);
    expect(mount(TemplateThumb, { props: { template: hero('bento') } }).find('[data-part="hero"] .grid-cols-4').exists()).toBe(true);
    const mesh = mount(TemplateThumb, { props: { template: withTokens({ pattern: 'dots' }, [{ id: 'hero', type: 'hero', enabled: true, variant: 'mesh' }]) } });
    expect(mesh.find('[data-part="hero"] svg[data-pattern="mesh"]').exists()).toBe(true);
  });

  it('las tarjetas de vidrio llevan fondo de color y las listas bento/riel cambian la distribución', () => {
    const glass = mount(TemplateThumb, { props: { template: withTokens({ cardStyle: 'glass', template: 'grid' }) } });
    expect(glass.find('[data-part="products"] svg[data-pattern="mesh"]').exists()).toBe(true);
    const list = (variant: string) =>
      mount(TemplateThumb, { props: { template: withTokens({ template: 'grid' }, [{ id: 'featured', type: 'featured', enabled: true, variant }]) } }).find('[data-part="products"]');
    expect(list('bento').find('.col-span-2').exists()).toBe(true);
    expect(list('rail').findAll('.shrink-0')).toHaveLength(3);
  });
});

describe('galería: plantillas insignia', () => {
  it('van primero y el filtro «Vanguardia» muestra solo esas', () => {
    const featured = filterTemplates(STORE_TEMPLATES, { category: 'featured' });
    expect(featured.map((t) => t.id)).toEqual([...FEATURED_TEMPLATE_IDS]);
    const all = filterTemplates(STORE_TEMPLATES, { category: 'all' });
    expect(all.slice(0, FEATURED_TEMPLATE_IDS.length).every((t) => t.featured)).toBe(true);
    expect(filterTemplates(STORE_TEMPLATES, { q: 'vanguardia' }).some((t) => t.featured)).toBe(true);
  });

  it('muestra el chip «Vanguardia» y la insignia en las plantillas destacadas', async () => {
    const w = mount(TemplateGallery);
    const chip = w.findAll('[role="radio"]').find((b) => b.text().includes('Vanguardia'))!;
    expect(chip.exists()).toBe(true);
    expect(w.findAll('[data-badge="insignia"]')).toHaveLength(FEATURED_TEMPLATE_IDS.length);
    await chip.trigger('click');
    expect(w.findAll('li')).toHaveLength(FEATURED_TEMPLATE_IDS.length);
  });
});

describe('controles de estilos globales', () => {
  const palette = derivePalette(themeTokensSchema.parse({}));

  it('el selector de cabecera incluye Flotante y Transparente con muestra', async () => {
    const w = mount(HeaderStylePicker, { props: { modelValue: 'classic' as ThemeTokens['headerStyle'], palette, 'onUpdate:modelValue': (v: ThemeTokens['headerStyle']) => w.setProps({ modelValue: v }) } });
    const opts = w.findAll('[role="radio"]');
    expect(opts.map((o) => o.text())).toEqual(HEADER_STYLES.map((h) => HEADER_LABELS[h]));
    expect(w.findAll('[data-header]')).toHaveLength(HEADER_STYLES.length);
    await opts.find((o) => o.text() === 'Flotante')!.trigger('click');
    expect(w.props('modelValue')).toBe('floating');
  });

  it('agrega el control de animación, las tarjetas Vidrio/Elevación y los patrones nuevos', async () => {
    const tokens = themeTokensSchema.parse({});
    const w = mount(GlobalStyles, { props: { tokens, palette, errors: {} } });
    const motion = w.find('[role="radiogroup"][aria-label="Movimiento al hacer scroll y al pasar el cursor"]');
    expect(motion.findAll('[role="radio"]').map((b) => b.text())).toEqual(['Sin animación', 'Sutil', 'Expresiva']);
    expect(w.text()).toContain('reducir movimiento');
    await motion.findAll('[role="radio"]')[2]!.trigger('click');
    expect(tokens.motion).toBe('expressive');
    const cards = w.find('[role="radiogroup"][aria-label="Tarjeta de producto"]').findAll('[role="radio"]').map((b) => b.text());
    expect(cards).toEqual(expect.arrayContaining(['Vidrio', 'Elevación']));
    const patterns = w.find('[role="radiogroup"][aria-label="Patrón decorativo"]').findAll('[role="radio"]').map((b) => b.text());
    expect(patterns).toEqual(expect.arrayContaining(['Malla', 'Aurora', 'Grano']));
  });
});
