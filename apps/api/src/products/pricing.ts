/** Reglas de precio (siempre se calculan en el backend). */
export type PricedVariant = {
  id: string;
  price: number;
  salePrice: number | null;
  saleStartsAt: Date | null;
  saleEndsAt: Date | null;
};

export function saleActive(v: PricedVariant, at = new Date()) {
  if (v.salePrice === null || v.salePrice === undefined) return false;
  if (v.saleStartsAt && v.saleStartsAt > at) return false;
  if (v.saleEndsAt && v.saleEndsAt < at) return false;
  return v.salePrice < v.price;
}

/**
 * Precio unitario efectivo (por unidad base):
 * 1) precio de la lista asignada al cliente (mayorista, VIP) si existe para la variante;
 * 2) oferta vigente;
 * 3) precio base.
 */
export function unitPrice(v: PricedVariant, listPrice?: number | null, at = new Date()) {
  if (listPrice !== undefined && listPrice !== null) return listPrice;
  return saleActive(v, at) ? v.salePrice! : v.price;
}

/** Precio de una unidad de venta (caja x24): precio propio o precio unitario × factor. */
export function saleUnitPrice(unit: number, saleUnit?: { factor: number; price: number | null } | null) {
  if (!saleUnit) return unit;
  return saleUnit.price ?? unit * saleUnit.factor;
}

/** IVA incluido en el precio (Colombia publica precios con IVA). */
export function taxIncluded(total: number, rate: number) {
  return rate ? Math.round(total - total / (1 + rate / 100)) : 0;
}

/** Genera las combinaciones de atributos (talla × color) → lista de mapas. */
export function variantMatrix(attributes: Array<{ name: string; values: string[] }>): Array<Record<string, string>> {
  const attrs = attributes.filter((a) => a.name && a.values.length);
  if (!attrs.length) return [{}];
  return attrs.reduce<Array<Record<string, string>>>(
    (acc, a) => acc.flatMap((combo) => a.values.map((v) => ({ ...combo, [a.name]: v }))),
    [{}],
  );
}

export function variantTitle(attrs: Record<string, string>) {
  const vals = Object.values(attrs);
  return vals.length ? vals.join(' / ') : 'Única';
}

export function attrsKey(attrs: Record<string, string>) {
  return Object.keys(attrs)
    .sort()
    .map((k) => `${k}=${attrs[k]}`)
    .join('|');
}
