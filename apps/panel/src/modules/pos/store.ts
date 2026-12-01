import { defineStore } from 'pinia';
import { computed, ref, shallowRef } from 'vue';
import { useAuthStore } from '@/stores/auth';
import { posAccess, posApi, POS_SELLERS, type CashRegister } from './api';

/** Estado compartido del módulo POS (cajas en caché por comercio). */
export const usePosStore = defineStore('pos', () => {
  const auth = useAuthStore();
  const registers = shallowRef<CashRegister[]>([]);
  const registersError = ref(false);
  const loaded = ref(false);
  const loadedFor = ref<string | null>(null);
  let inflight: Promise<void> | null = null;

  const access = computed(() => posAccess(auth.role, auth.plan?.features));
  const enabled = computed(() => access.value === 'manage' || access.value === 'view' || access.value === 'sell');
  const canManage = computed(() => access.value === 'manage');
  const canViewReports = computed(() => access.value === 'manage' || access.value === 'view');
  const canSell = computed(() => enabled.value && auth.hasRole(...POS_SELLERS));

  function loadRegisters(): Promise<void> {
    inflight ??= posApi
      .registers()
      .then((r) => {
        registers.value = r;
        registersError.value = false;
      })
      .catch(() => {
        registersError.value = true;
      })
      .finally(() => {
        loaded.value = true;
        inflight = null;
      });
    return inflight;
  }

  /** Carga las cajas una vez por comercio; `force` vuelve a consultar. */
  function ensure(force = false): Promise<void> {
    if (!enabled.value) return Promise.resolve();
    if (!force && loadedFor.value === auth.currentMerchantId) return inflight ?? Promise.resolve();
    loadedFor.value = auth.currentMerchantId;
    return loadRegisters();
  }

  function upsert(r: CashRegister) {
    const i = registers.value.findIndex((x) => x.id === r.id);
    registers.value = i === -1 ? [...registers.value, r] : registers.value.map((x) => (x.id === r.id ? { ...x, ...r } : x));
  }

  return { registers, registersError, loaded, access, enabled, canManage, canViewReports, canSell, ensure, loadRegisters, upsert };
});
