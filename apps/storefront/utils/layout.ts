import type { ThemeTokens } from '@vendeya/shared';

/**
 * Reglas de maquetación de productos derivadas de los tokens (gridColumns, imageRatio).
 * 'auto' conserva el comportamiento histórico de cada familia de plantilla.
 * Las clases van completas (sin concatenar) para que Tailwind las detecte.
 */

const GRID_BY_COLUMNS: Record<Exclude<ThemeTokens['gridColumns'], 'auto'>, string> = {
  '2': 'grid grid-cols-2 gap-x-3 gap-y-8 sm:gap-x-6 sm:gap-y-10',
  '3': 'grid grid-cols-2 gap-x-3 gap-y-6 sm:gap-x-5 lg:grid-cols-3',
  '4': 'grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4',
  '5': 'grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5',
};

export function productGridClass(template: string, columns: ThemeTokens['gridColumns'] | string = 'auto'): string {
  if (template === 'menu') return columns === '3' || columns === '4' || columns === '5' ? 'grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3' : 'grid grid-cols-1 gap-3 md:grid-cols-2';
  const fixed = GRID_BY_COLUMNS[columns as keyof typeof GRID_BY_COLUMNS];
  if (fixed) return fixed;
  return template === 'boutique'
    ? 'grid grid-cols-2 gap-x-3 gap-y-8 sm:gap-x-5 lg:grid-cols-3'
    : 'grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5';
}

/** Relación de aspecto de la foto del producto (valor CSS aspect-ratio). */
export function productImageRatio(template: string, ratio: ThemeTokens['imageRatio'] | string = 'auto', feature = false): string {
  switch (ratio) {
    case 'square':
      return '1/1';
    case 'portrait':
      return feature ? '4/5' : '3/4';
    case 'landscape':
      return feature ? '5/4' : '4/3';
    default:
      return template === 'boutique' ? (feature ? '4/5' : '3/4') : '1/1';
  }
}

/** Ancho de cada tarjeta en carruseles (según columnas preferidas). */
export function carouselItemClass(columns: ThemeTokens['gridColumns'] | string = 'auto'): string {
  switch (columns) {
    case '2':
      return 'w-[78%] sm:w-[46%] lg:w-[40%]';
    case '3':
      return 'w-[62%] sm:w-[40%] lg:w-[31%]';
    case '5':
      return 'w-[46%] sm:w-[30%] lg:w-[22%] xl:w-[18.5%]';
    default:
      return 'w-[46%] sm:w-[31%] lg:w-[23.5%]';
  }
}
