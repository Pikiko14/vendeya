import { defineStore } from 'pinia';
import { computed, ref, shallowRef } from 'vue';
import { getDb, getMeta, META, replaceAll, setMeta } from '@/db';
import { http } from '@/lib/api';
import { normalize } from '@/lib/text';
import type { Customer, LocationLite, Paged, PriceList, Product, SaleUnit, Variant } from '@/lib/types';
import { onDataCleared, useAuthStore } from './auth';

type ApiProduct = Omit<Product, 'search' | 'saleUnits' | 'detailAt'> & { saleUnits?: SaleUnit[] };
type ApiCustomer = Omit<Customer, 'search' | 'visitDays'> & { visitDays?: number[] };

const PAGE = 100;
const MAX_PAGES = 100;

async function fetchAll<T>(url: string, params: Record<string, string | number> = {}): Promise<T[]> {
  const out: T[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const r = await http.get<Paged<T>>(url, { params: { ...params, page, pageSize: PAGE } });
    out.push(...r.items);
    if (page >= r.pages || r.items.length === 0) break;
  }
  return out;
}

function productSearch(p: Pick<Product, 'name' | 'brand' | 'category' | 'variants'>) {
  return normalize([p.name, p.brand, p.category?.name, ...p.variants.flatMap((v) => [v.sku, v.barcode, v.title])].filter(Boolean).join(' '));
}

/**
 * Datos de negocio cacheados (catálogo, listas de precios, clientes, sedes). Se leen de IndexedDB al
 * arrancar (funciona sin conexión) y se refrescan en segundo plano cuando hay red.
 */
export const useDataStore = defineStore('data', () => {
  const products = shallowRef<Product[]>([]);
  const priceLists = shallowRef<PriceList[]>([]);
  const customers = shallowRef<Customer[]>([]);
  const locations = shallowRef<LocationLite[]>([]);
  const catalogAt = ref<number | null>(null);
  const customersAt = ref<number | null>(null);
  const loaded = ref(false);
  const refreshing = ref(false);
  const lastError = ref<string | null>(null);

  const variantIndex = computed(() => {
    const m = new Map<string, { product: Product; variant: Variant }>();
    for (const p of products.value) for (const v of p.variants) m.set(v.id, { product: p, variant: v });
    return m;
  });
  const priceListById = computed(() => new Map(priceLists.value.map((l) => [l.id, l])));
  const locationById = computed(() => new Map(locations.value.map((l) => [l.id, l])));
  /** Fecha del dato más viejo (para "datos de hace X min"). */
  const dataAt = computed(() => {
    const xs = [catalogAt.value, customersAt.value].filter((x): x is number => !!x);
    return xs.length ? Math.min(...xs) : null;
  });

  function reset() {
    products.value = [];
    priceLists.value = [];
    customers.value = [];
    locations.value = [];
    catalogAt.value = null;
    customersAt.value = null;
    loaded.value = false;
  }
  onDataCleared.add(reset);

  async function loadFromDb() {
    const db = await getDb();
    const [p, l, c, loc] = await Promise.all([db.getAll('products'), db.getAll('priceLists'), db.getAll('customers'), db.getAll('locations')]);
    products.value = p.sort((a, b) => a.name.localeCompare(b.name, 'es'));
    priceLists.value = l;
    customers.value = c.sort((a, b) => a.name.localeCompare(b.name, 'es'));
    locations.value = loc;
    catalogAt.value = (await getMeta<number>(META.catalogAt)) ?? null;
    customersAt.value = (await getMeta<number>(META.customersAt)) ?? null;
    loaded.value = true;
  }

  async function refreshCatalog(withDetails: boolean) {
    const prev = new Map(products.value.map((p) => [p.id, p]));
    const list = await fetchAll<ApiProduct>('/products');
    const next: Product[] = list
      .filter((p) => p.status !== 'HIDDEN' && p.status !== 'ARCHIVED')
      .map((p) => {
        const old = prev.get(p.id);
        const keepDetail = old?.detailAt && old.updatedAt === p.updatedAt;
        const variants = p.variants.filter((v) => v.active !== false);
        return {
          id: p.id,
          name: p.name,
          brand: p.brand ?? null,
          status: p.status,
          updatedAt: p.updatedAt,
          category: p.category ? { id: p.category.id, name: p.category.name } : null,
          thumbUrl: p.thumbUrl ?? null,
          variants,
          saleUnits: keepDetail ? old!.saleUnits : [],
          detailAt: keepDetail ? old!.detailAt : undefined,
          search: productSearch({ ...p, variants }),
        };
      });
    if (withDetails) {
      // Unidades de venta (Paca x25…) de TODOS los productos en una sola petición. Antes se pedía el
      // detalle producto por producto y con catálogos grandes se superaba el límite de peticiones.
      try {
        const units = await http.get<Array<{ id: string; productId: string; name: string; factor: number; price: number | null; barcode: string | null; isDefault: boolean }>>('/products/sale-units');
        const byProduct = new Map<string, typeof units>();
        for (const u of units) byProduct.set(u.productId, [...(byProduct.get(u.productId) ?? []), u]);
        const now = new Date().toISOString();
        for (const p of next) {
          p.saleUnits = (byProduct.get(p.id) ?? []).map((s) => ({ id: s.id, name: s.name, factor: s.factor, price: s.price ?? null, barcode: s.barcode ?? null, isDefault: !!s.isDefault }));
          p.detailAt = now;
        }
      } catch {
        /* se reintenta en la próxima actualización; se conservan las unidades guardadas */
      }
      const lists = await http.get<Array<Omit<PriceList, 'prices'>>>('/price-lists');
      const withPrices: PriceList[] = [];
      for (const l of lists) {
        const rows = await http.get<Array<{ variantId: string; price: number }>>(`/price-lists/${l.id}/prices`);
        withPrices.push({ id: l.id, name: l.name, code: l.code, isDefault: l.isDefault, prices: Object.fromEntries(rows.map((r) => [r.variantId, r.price])) });
      }
      await replaceAll('priceLists', withPrices);
      priceLists.value = withPrices;
    }
    next.sort((a, b) => a.name.localeCompare(b.name, 'es'));
    await replaceAll('products', next);
    products.value = next;
    const locs = await http.get<LocationLite[]>('/locations');
    const lite = locs.filter((l) => l.active !== false).map((l) => ({ id: l.id, name: l.name, type: l.type, active: l.active, neighborhood: l.neighborhood ?? null }));
    await replaceAll('locations', lite);
    locations.value = lite;
    catalogAt.value = Date.now();
    await setMeta(META.catalogAt, catalogAt.value);
  }

  async function refreshCustomers() {
    const list = await fetchAll<ApiCustomer>('/customers');
    // El listado puede no traer visitDays: se reconstruyen consultando la ruta de cada día.
    const days = new Map<string, number[]>();
    if (list.some((c) => !Array.isArray(c.visitDays))) {
      for (let d = 0; d < 7; d++) {
        const ids = await fetchAll<{ id: string }>('/customers', { visitDay: d });
        for (const { id } of ids) days.set(id, [...(days.get(id) ?? []), d]);
      }
    }
    const next: Customer[] = list.map((c) => ({
      id: c.id,
      name: c.name,
      phone: c.phone,
      neighborhood: c.neighborhood ?? null,
      tags: c.tags ?? [],
      ordersCount: c.ordersCount ?? 0,
      totalSpent: c.totalSpent ?? 0,
      lastOrderAt: c.lastOrderAt ?? null,
      priceListId: c.priceListId ?? null,
      avgTicket: c.avgTicket ?? 0,
      visitDays: Array.isArray(c.visitDays) ? c.visitDays : (days.get(c.id) ?? []),
      search: normalize([c.name, c.phone, c.neighborhood, ...(c.tags ?? [])].filter(Boolean).join(' ')),
    }));
    next.sort((a, b) => a.name.localeCompare(b.name, 'es'));
    await replaceAll('customers', next);
    customers.value = next;
    customersAt.value = Date.now();
    await setMeta(META.customersAt, customersAt.value);
  }

  /** Inserta/actualiza un cliente en la caché local (p. ej. tras crearlo). */
  async function upsertCustomer(c: Customer) {
    await (await getDb()).put('customers', c);
    customers.value = [...customers.value.filter((x) => x.id !== c.id), c].sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }

  /** Refresco en segundo plano según el rol. Errores silenciosos (se muestra la antigüedad del dato). */
  async function refreshAll() {
    if (refreshing.value) return;
    const auth = useAuthStore();
    if (!auth.isAuthenticated) return;
    // El cajero usa el catálogo propio del POS (por sede); no descarga el de preventa/bodega.
    if (!auth.isSeller && !auth.isWarehouse) return;
    refreshing.value = true;
    lastError.value = null;
    try {
      await refreshCatalog(auth.isSeller);
      if (auth.isSeller) await refreshCustomers();
    } catch (e) {
      lastError.value = e instanceof Error ? e.message : 'Error al actualizar';
    } finally {
      refreshing.value = false;
    }
  }

  return {
    products,
    priceLists,
    customers,
    locations,
    catalogAt,
    customersAt,
    dataAt,
    loaded,
    refreshing,
    lastError,
    variantIndex,
    priceListById,
    locationById,
    loadFromDb,
    refreshCatalog,
    refreshCustomers,
    refreshAll,
    upsertCustomer,
    reset,
  };
});
