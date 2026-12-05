import { ref } from 'vue';
import { storeApi, type SavedTemplate } from './api';

/** Estado compartido de "Mis plantillas" (la galería y el asistente de IA ven la misma lista). */
const list = ref<SavedTemplate[]>([]);
const loading = ref(false);
const loaded = ref(false);
const failed = ref(false);

export function useSavedTemplates() {
  async function load(force = false) {
    if (loading.value || (loaded.value && !force)) return;
    loading.value = true;
    failed.value = false;
    try {
      list.value = await storeApi.savedTemplates();
      loaded.value = true;
    } catch {
      failed.value = true;
    } finally {
      loading.value = false;
    }
  }
  function add(t: SavedTemplate) {
    list.value = [t, ...list.value.filter((x) => x.id !== t.id)];
  }
  function renamed(id: string, name: string) {
    list.value = list.value.map((t) => (t.id === id ? { ...t, name } : t));
  }
  function removed(id: string) {
    list.value = list.value.filter((t) => t.id !== id);
  }
  return { list, loading, loaded, failed, load, add, renamed, removed };
}
