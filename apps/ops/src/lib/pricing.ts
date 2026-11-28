import type { PriceList, SaleUnit, Variant } from './types';

/**
 * Precio referencial (el definitivo lo calcula el servidor al sincronizar). Replica las reglas del API:
 * 1) precio de la lista del cliente para la variante; 2) oferta (salePrice < price); 3) precio base.
 * Luego la unidad de venta: precio propio de la unidad o precio unitario × factor.
 */
export function unitPriceFor(variant: Pick<Variant, 'id' | 'price' | 'salePrice'>, priceList?: Pick<PriceList, 'prices'> | null): number {
  const listPrice = priceList?.prices?.[variant.id];
  if (listPrice !== undefined && listPrice !== null) return listPrice;
  if (variant.salePrice !== null && variant.salePrice !== undefined && variant.salePrice < variant.price) return variant.salePrice;
  return variant.price;
}

export function resolvePrice(
  variant: Pick<Variant, 'id' | 'price' | 'salePrice'>,
  saleUnit?: Pick<SaleUnit, 'factor' | 'price'> | null,
  priceList?: Pick<PriceList, 'prices'> | null,
): number {
  const unit = unitPriceFor(variant, priceList);
  if (!saleUnit) return unit;
  return saleUnit.price ?? unit * saleUnit.factor;
}

/** Si el precio viene de la lista del cliente (para mostrar la etiqueta "precio de lista"). */
export function fromPriceList(variantId: string, priceList?: Pick<PriceList, 'prices'> | null): boolean {
  return priceList?.prices?.[variantId] !== undefined;
}
