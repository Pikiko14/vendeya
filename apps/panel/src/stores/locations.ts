import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import type { Location } from '@/lib/types';
import { locationsApi } from '@/modules/settings/api';

/** Sedes del comercio (caché compartida para filtros y selectores). */
export const useLocationsStore = defineStore('locations', () => {
  const list = ref<Location[]>([]);
  const loaded = ref(false);
  let inflight: Promise<void> | null = null;

  function ensure(force = false) {
    if (loaded.value && !force) return Promise.resolve();
    inflight ??= locationsApi
      .list()
      .then((l) => {
        list.value = l;
        loaded.value = true;
      })
      .catch(() => undefined)
      .finally(() => (inflight = null));
    return inflight;
  }

  const options = computed(() => list.value.map((l) => ({ value: l.id as string, label: l.name })));
  const name = (id: string | null | undefined) => (id ? (list.value.find((l) => l.id === id)?.name ?? 'Sede') : '—');

  function reset() {
    list.value = [];
    loaded.value = false;
  }

  return { list, loaded, options, ensure, name, reset };
});
