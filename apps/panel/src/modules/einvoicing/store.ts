import { defineStore } from 'pinia';
import { computed, ref, shallowRef } from 'vue';
import { useAuthStore } from '@/stores/auth';
import { einvoiceAccess, einvoicingApi, resolutionAlerts, type EInvoicingSettings, type Resolution } from './api';

/**
 * Estado compartido del módulo (configuración y resoluciones), con caché por comercio.
 * Si el backend falla, el módulo sigue usable y muestra el error donde corresponde.
 */
export const useEInvoicingStore = defineStore('einvoicing', () => {
  const auth = useAuthStore();
  const settings = shallowRef<EInvoicingSettings | null>(null);
  const resolutions = shallowRef<Resolution[]>([]);
  const settingsError = ref(false);
  const resolutionsError = ref(false);
  const loadedFor = ref<string | null>(null);
  let inflight: Promise<void> | null = null;

  const access = computed(() => einvoiceAccess(auth.role, auth.plan?.features));
  const canEmit = computed(() => access.value === 'emit');
  const enabled = computed(() => access.value === 'emit' || access.value === 'view');
  const alerts = computed(() => resolutionAlerts(resolutions.value));

  async function loadSettings() {
    try {
      settings.value = await einvoicingApi.settings(true);
      settingsError.value = false;
    } catch {
      settingsError.value = true;
    }
  }

  async function loadResolutions() {
    try {
      resolutions.value = await einvoicingApi.resolutions(true);
      resolutionsError.value = false;
    } catch {
      resolutionsError.value = true;
    }
  }

  /** Carga (una vez por comercio) configuración y resoluciones. `force` vuelve a consultar. */
  function ensure(force = false): Promise<void> {
    if (!enabled.value) return Promise.resolve();
    if (!force && loadedFor.value === auth.currentMerchantId) return inflight ?? Promise.resolve();
    loadedFor.value = auth.currentMerchantId;
    inflight = Promise.all([loadSettings(), loadResolutions()]).then(() => {
      inflight = null;
    });
    return inflight;
  }

  function setSettings(s: EInvoicingSettings) {
    settings.value = s;
    settingsError.value = false;
  }

  return { settings, resolutions, settingsError, resolutionsError, access, canEmit, enabled, alerts, ensure, loadSettings, loadResolutions, setSettings };
});
