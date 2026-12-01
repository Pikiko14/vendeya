import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { CATEGORY_SHAPES } from '@vendeya/shared';
import CategoryThumb from '../components/ui/CategoryThumb.vue';
import {
  CATEGORY_SHAPE_CLASS,
  anyCategoryImage,
  categoryAvatarClass,
  categoryBlurStyle,
  categoryDisplay,
  categoryImage,
  categoryImageBox,
  categoryImgAttrs,
  categoryShapeClass,
} from '../utils/category-media';

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const BLUR = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4';
const withImage = {
  name: 'Relojes',
  imageUrl: '/api/media/sig/relojes-800.webp?x=1',
  imageThumbUrl: '/api/media/sig/relojes-480.webp?x=1',
  imageBlur: BLUR,
};
const noImage = { name: 'Accesorios', imageUrl: null, imageThumbUrl: null, imageBlur: null };

type ThumbProps = { category: typeof withImage | typeof noImage; show?: boolean; shape?: string; sizes?: string };
const render = (props: ThumbProps, fallback = 'RE') =>
  renderToString(createSSRApp({ render: () => h(CategoryThumb, { sizes: '92px', ...props }, { default: () => h('span', { class: 'fb' }, fallback) }) }));

describe('opciones de categoryDisplay', () => {
  it('por defecto: con imágenes y forma circular', () => {
    expect(categoryDisplay(undefined)).toEqual({ showImages: true, shape: 'circle' });
    expect(categoryDisplay({ shape: 'card' })).toEqual({ showImages: true, shape: 'card' });
    expect(categoryDisplay({ showImages: false, shape: 'square' })).toEqual({ showImages: false, shape: 'square' });
  });
  it('campo por campo: un valor inválido no tumba el otro', () => {
    expect(categoryDisplay({ showImages: false, shape: 'hexagon' })).toEqual({ showImages: false, shape: 'circle' });
    expect(categoryDisplay({ showImages: 'sí', shape: 'card', extra: 1 })).toEqual({ showImages: true, shape: 'card' });
    expect(categoryDisplay('basura')).toEqual({ showImages: true, shape: 'circle' });
  });
});

describe('imagen de la categoría', () => {
  it('srcset 480w (miniatura) + 800w (grande) y blur validado', () => {
    expect(categoryImage(withImage)).toEqual({
      src: withImage.imageThumbUrl,
      srcset: `${withImage.imageThumbUrl} 480w, ${withImage.imageUrl} 800w`,
      blur: BLUR,
    });
  });
  it('sin imagen → null (estilo de iniciales/color)', () => {
    expect(categoryImage(noImage)).toBeNull();
    expect(categoryImage({})).toBeNull();
    expect(categoryImage(null)).toBeNull();
    expect(anyCategoryImage([noImage, noImage])).toBe(false);
    expect(anyCategoryImage([noImage, withImage])).toBe(true);
  });
  it('solo una de las dos URL: sin srcset', () => {
    expect(categoryImage({ imageUrl: '/a.webp' })).toEqual({ src: '/a.webp', srcset: undefined, blur: null });
    expect(categoryImage({ imageThumbUrl: '/t.webp' })).toEqual({ src: '/t.webp', srcset: undefined, blur: null });
  });
  it('rechaza URL y blur peligrosos', () => {
    expect(categoryImage({ imageUrl: 'javascript:alert(1)', imageThumbUrl: '//evil.co/x.webp' })).toBeNull();
    expect(categoryImage({ imageThumbUrl: '/x.webp" onerror="alert(1)' })).toBeNull();
    expect(categoryImage({ imageThumbUrl: '/t.webp', imageBlur: 'data:image/svg+xml;base64,PHN2Zz4=' })?.blur).toBeNull();
    expect(categoryImage({ imageThumbUrl: '/t.webp', imageBlur: 'data:image/png;base64,AAA");background:url(https://evil.co' })?.blur).toBeNull();
    expect(categoryBlurStyle(categoryImage(withImage))).toMatchObject({ backgroundImage: `url("${BLUR}")` });
    expect(categoryBlurStyle(null)).toEqual({});
  });
  it('atributos del <img>: lazy + async, dimensiones y sizes; alt vacío (nombre visible al lado)', () => {
    const view = categoryImage(withImage)!;
    expect(categoryImgAttrs(view, { shape: 'circle', sizes: '92px' })).toEqual({
      src: withImage.imageThumbUrl,
      srcset: view.srcset,
      sizes: '92px',
      width: 480,
      height: 480,
      alt: '',
      loading: 'lazy',
      fetchpriority: undefined,
      decoding: 'async',
    });
    expect(categoryImgAttrs(view, { shape: 'card', sizes: '100vw', eager: true })).toMatchObject({ width: 800, height: 600, loading: 'eager', fetchpriority: 'high' });
  });
});

describe('formas → clases', () => {
  it('cada forma tiene su clase', () => {
    expect(categoryShapeClass('circle')).toContain('rounded-full');
    expect(categoryShapeClass('circle')).toContain('aspect-square');
    expect(categoryShapeClass('square')).toContain('rounded-theme');
    expect(categoryShapeClass('square')).toContain('aspect-square');
    expect(categoryShapeClass('card')).toContain('aspect-[4/3]');
    expect(categoryShapeClass('hexagon')).toBe(CATEGORY_SHAPE_CLASS.circle);
    for (const s of CATEGORY_SHAPES) expect(CATEGORY_SHAPE_CLASS[s]).toContain(`vy-cat-${s}`);
    expect(categoryAvatarClass('circle')).toBe('rounded-full');
    expect(categoryAvatarClass('square')).toBe('rounded-theme-sm');
    expect(categoryAvatarClass('card')).toBe('rounded-theme-sm');
    expect(categoryImageBox('square')).toEqual({ width: 480, height: 480 });
  });
});

describe('<CategoryThumb> renderizado', () => {
  it('con imagen: <img> con srcset, sizes, lazy, async, width/height, alt="" y blur de fondo', async () => {
    const html = await render({ category: withImage });
    expect(html).toContain('<img');
    expect(html).toContain(`srcset="${withImage.imageThumbUrl} 480w, ${withImage.imageUrl} 800w"`);
    expect(html).toContain('sizes="92px"');
    expect(html).toContain('loading="lazy"');
    expect(html).toContain('decoding="async"');
    expect(html).toContain('width="480"');
    expect(html).toContain('height="480"');
    // Vue SSR escribe alt="" como `alt` a secas (equivalente en HTML: texto alternativo vacío).
    expect(html).toMatch(/<img[^>]*\salt(="")?[\s>]/);
    expect(html).toContain(`background-image:url(&quot;${BLUR}&quot;)`);
    expect(html).not.toContain('class="fb"');
  });
  it('sin imagen: el respaldo (iniciales) y ningún <img>', async () => {
    const html = await render({ category: noImage });
    expect(html).not.toContain('<img');
    expect(html).toContain('<span class="fb">RE</span>');
  });
  it('showImages: false → solo el respaldo aunque la categoría tenga imagen', async () => {
    const html = await render({ category: withImage, show: false });
    expect(html).not.toContain('<img');
    expect(html).not.toContain('background-image');
    expect(html).toContain('class="fb"');
  });
  it('tarjeta: dimensiones 4:3', async () => {
    const html = await render({ category: withImage, shape: 'card', sizes: '50vw' });
    expect(html).toContain('width="800"');
    expect(html).toContain('height="600"');
  });
});

describe('uso en la tienda', () => {
  const section = read('../components/sections/SectionCategories.vue');
  const header = read('../components/StoreHeader.vue');
  const page = read('../pages/t/[slug]/c/[category].vue');
  it('la sección lee categoryDisplay y pasa showImages/forma a todas las variantes', () => {
    expect(section).toContain('categoryDisplay(props.section.categoryDisplay)');
    for (const v of ['chips', 'cards', 'circles', 'bento', 'marquee']) expect(section).toContain(`variant === '${v}'`);
    expect(section.match(/<CategoryThumb/g)!.length).toBeGreaterThanOrEqual(8);
    expect(section).toContain(':show="withImages"');
  });
  it('menús sin imágenes eager; el encabezado de la categoría sí carga prioritario', () => {
    expect(header.match(/<CategoryThumb/g)!.length).toBe(3);
    expect(header).not.toMatch(/<CategoryThumb[^>]*\beager\b/);
    expect(page).toMatch(/<CategoryThumb[\s\S]*?eager/);
  });
});
