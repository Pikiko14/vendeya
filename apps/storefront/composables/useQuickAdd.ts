import type { ProductCard } from '~/types/api';

/** "Agregar" desde una tarjeta: si el producto tiene una sola variante se agrega directo; si no, abre el detalle. */
export function useQuickAdd() {
  const load = useProductDetailLoader();
  const cart = useCart();
  const { to } = useStoreLinks();
  const { push } = useToast();
  const busy = ref(false);

  async function quickAdd(p: ProductCard, quantity = 1, saleUnitId: string | null = null) {
    if (p.hasVariants) return navigateTo(to(`/p/${p.slug}`));
    busy.value = true;
    try {
      const d = await load(p.slug);
      const v = d.variants[0];
      if (d.variants.length !== 1 || !v || v.availability === 'SOLD_OUT') return navigateTo(to(`/p/${p.slug}`));
      const unit = saleUnitId ? d.saleUnits.find((u) => u.id === saleUnitId) : null;
      const isDefault = !unit || (unit.isDefault && unit.factor === 1);
      const label = isDefault ? p.name : `${p.name} (${unit!.name})`;
      if (cart.add({ variantId: v.id, saleUnitId: isDefault ? null : unit!.id, quantity }, label)) {
        push(`${label} agregado`, { label: 'Ver carrito', onClick: () => (cart.open.value = true) });
      }
    } catch {
      push('No pudimos agregar el producto. Intenta de nuevo.');
    } finally {
      busy.value = false;
    }
  }

  return { quickAdd, busy };
}
