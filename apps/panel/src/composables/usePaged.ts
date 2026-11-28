import { reactive, ref, shallowRef, watch } from 'vue';
import { notifyError } from '@/lib/notify';
import type { Paged } from '@/lib/types';
import { debounce } from '@/lib/utils';

/**
 * Lista paginada con filtros reactivos y búsqueda con debounce.
 * `filters` vacíos ('' / null / undefined) no se envían al API.
 */
export function usePaged<T, F extends Record<string, unknown>>(
  fetcher: (params: Record<string, unknown>) => Promise<Paged<T>>,
  initialFilters: F,
  opts: { pageSize?: number; immediate?: boolean; errorTitle?: string } = {},
) {
  const filters = reactive({ ...initialFilters }) as F;
  const q = ref('');
  const page = ref(1);
  const pageSize = opts.pageSize ?? 20;
  const items = shallowRef<T[]>([]);
  const total = ref(0);
  const pages = ref(1);
  const loading = ref(false);
  const loaded = ref(false);
  let seq = 0;

  async function load() {
    const id = ++seq;
    loading.value = true;
    try {
      const params: Record<string, unknown> = { page: page.value, pageSize };
      if (q.value.trim()) params.q = q.value.trim();
      for (const [k, v] of Object.entries(filters)) if (v !== '' && v !== null && v !== undefined && v !== false) params[k] = v;
      const r = await fetcher(params);
      if (id !== seq) return;
      items.value = r.items;
      total.value = r.total;
      pages.value = r.pages;
    } catch (e) {
      if (id === seq) notifyError(e, opts.errorTitle ?? 'No pudimos cargar la información');
    } finally {
      if (id === seq) {
        loading.value = false;
        loaded.value = true;
      }
    }
  }

  const reset = () => {
    if (page.value !== 1) page.value = 1;
    else void load();
  };
  watch(page, load);
  watch(q, debounce(reset, 350));
  watch(() => ({ ...filters }), reset, { deep: true });
  if (opts.immediate !== false) void load();

  return { filters, q, page, pageSize, items, total, pages, loading, loaded, load, reset };
}
