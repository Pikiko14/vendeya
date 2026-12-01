import { CATEGORY_SHAPES, categoryDisplaySchema, type CategoryDisplay } from '@vendeya/shared';
import { safeBlur } from './availability';
import { safeMediaUrl } from './banner';

/**
 * Imagen opcional de las categorías: helpers PUROS (sin DOM). El API entrega por categoría
 * `imageUrl` (WebP hasta 800 px), `imageThumbUrl` (cuadrada de 480 px) e `imageBlur` (data URL
 * diminuta); todo null cuando no hay imagen. Aquí se re-validan las URL (http/https o ruta propia)
 * y el data URL (solo base64 de imagen) antes de llegar a `src`/`srcset` o a CSS.
 */

export type CategoryShape = (typeof CATEGORY_SHAPES)[number];

export interface CategoryImageSource {
  imageUrl?: string | null;
  imageThumbUrl?: string | null;
  imageBlur?: string | null;
}

export interface CategoryImageView {
  src: string;
  srcset: string | undefined;
  blur: string | null;
}

/** Opciones efectivas de la sección (campo por campo: una inválida no tumba la otra). */
export function categoryDisplay(raw: unknown): CategoryDisplay {
  const full = categoryDisplaySchema.safeParse(raw ?? {});
  if (full.success) return full.data;
  const input = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const shape = categoryDisplaySchema.shape;
  const showImages = shape.showImages.safeParse(input.showImages);
  const form = shape.shape.safeParse(input.shape);
  return categoryDisplaySchema.parse({
    ...(showImages.success ? { showImages: showImages.data } : {}),
    ...(form.success ? { shape: form.data } : {}),
  });
}

/**
 * Imagen dibujable de una categoría o null (sin imagen → estilo actual con iniciales/color).
 * `srcset` combina la miniatura cuadrada (480w) y la grande (800w); el navegador elige según `sizes`.
 */
export function categoryImage(c: CategoryImageSource | null | undefined): CategoryImageView | null {
  if (!c) return null;
  const full = safeMediaUrl(c.imageUrl);
  const thumb = safeMediaUrl(c.imageThumbUrl);
  const src = thumb ?? full;
  if (!src) return null;
  const srcset = full && thumb && full !== thumb ? `${thumb} 480w, ${full} 800w` : undefined;
  return { src, srcset, blur: safeBlur(c.imageBlur) };
}

/** ¿Hay al menos una categoría con imagen? (para que los conjuntos mixtos luzcan intencionales). */
export const anyCategoryImage = (list: CategoryImageSource[]): boolean => list.some((c) => categoryImage(c) !== null);

/**
 * Forma → clases del contenedor de la imagen (y de su respaldo sin imagen, para que se alineen).
 * circle: redonda · square: cuadrada con el radio del tema · card: tarjeta 4:3 (imagen arriba).
 */
export const CATEGORY_SHAPE_CLASS: Record<CategoryShape, string> = {
  circle: 'vy-cat-circle aspect-square rounded-full',
  square: 'vy-cat-square aspect-square rounded-theme',
  card: 'vy-cat-card aspect-[4/3] rounded-theme',
};
export const categoryShapeClass = (shape: unknown): string =>
  CATEGORY_SHAPE_CLASS[(CATEGORY_SHAPES as readonly unknown[]).includes(shape) ? (shape as CategoryShape) : 'circle'];

/** Avatar pequeño (fichas, marquesina, menús): la tarjeta no aplica, se usa un cuadrado redondeado. */
export const categoryAvatarClass = (shape: unknown): string => (shape === 'circle' || !(CATEGORY_SHAPES as readonly unknown[]).includes(shape) ? 'rounded-full' : 'rounded-theme-sm');

/** Dimensiones intrínsecas declaradas en <img> (relación de la caja → sin saltos de diseño). */
export const categoryImageBox = (shape: unknown): { width: number; height: number } => (shape === 'card' ? { width: 800, height: 600 } : { width: 480, height: 480 });

/**
 * Atributos del <img>. El nombre de la categoría siempre es visible junto a la imagen dentro del
 * mismo enlace, así que la imagen es decorativa: alt="" (evita que el lector de pantalla lo repita).
 */
export function categoryImgAttrs(
  view: CategoryImageView,
  opts: { shape?: unknown; sizes: string; eager?: boolean; alt?: string },
): Record<string, string | number | undefined> {
  const box = categoryImageBox(opts.shape);
  return {
    src: view.src,
    srcset: view.srcset,
    sizes: view.srcset ? opts.sizes : undefined,
    width: box.width,
    height: box.height,
    alt: opts.alt ?? '',
    loading: opts.eager ? 'eager' : 'lazy',
    fetchpriority: opts.eager ? 'high' : undefined,
    decoding: 'async',
  };
}

/** Fondo blur-up del contenedor (data URL ya validado; permitido por CSP img-src data:). */
export const categoryBlurStyle = (view: CategoryImageView | null): Record<string, string> =>
  view?.blur ? { backgroundImage: `url("${view.blur}")`, backgroundSize: 'cover', backgroundPosition: 'center' } : {};
