import { defineStore } from 'pinia';
import { shallowRef } from 'vue';

/**
 * Borradores en memoria para pasar datos entre pantallas (p. ej. sugerencias de IA) sin
 * ponerlos en la URL ni en el almacenamiento del navegador.
 */
export interface ProductDraft {
  name: string;
  brand?: string | null;
  description?: string | null;
  category?: string | null;
  attributes?: { name: string; values: string[] }[];
  barcode?: string;
  source: 'ai';
}

export interface OrderDraft {
  items: { productId: string; quantity: number; note?: string | null }[];
  source: 'ai';
}

export const useDraftsStore = defineStore('drafts', () => {
  const product = shallowRef<ProductDraft | null>(null);
  const order = shallowRef<OrderDraft | null>(null);

  function takeProduct() {
    const p = product.value;
    product.value = null;
    return p;
  }
  function takeOrder() {
    const o = order.value;
    order.value = null;
    return o;
  }
  return { product, order, takeProduct, takeOrder };
});
