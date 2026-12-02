import { defineStore } from 'pinia';
import { computed, ref, shallowRef } from 'vue';
import { useAuthStore } from '@/stores/auth';
import { useAccountingStore } from '@/modules/accounting/store';
import { purchasesAccess, purchasesApi, type PurchaseSettings } from './api';

/** Estado compartido de Compras y gastos: acceso por rol y plan, y la configuración (en caché por comercio). */
export const usePurchasesStore = defineStore('purchases', () => {
  const auth = useAuthStore();
  const settings = shallowRef<PurchaseSettings | null>(null);
  const settingsError = ref(false);
  const loadedFor = ref<string | null>(null);
  let inflight: Promise<void> | null = null;

  const access = computed(() => purchasesAccess(auth.role, auth.plan?.features));
  /** Registran compras, gastos y pagos. */
  const canManage = computed(() => access.value === 'manage');
  /** Consultan compras con costos (incluye solo lectura). */
  const canView = computed(() => access.value === 'manage' || access.value === 'view');
  /** Pueden confirmar la recepción de mercancía. */
  const canReceive = computed(() => access.value === 'manage' || access.value === 'receive');
  /** Solo ven el flujo de recepción (sin costos). */
  const receiveOnly = computed(() => access.value === 'receive');
  const enabled = computed(() => access.value !== 'hidden' && access.value !== 'locked');
  /** Eventos RADIAN y documento soporte (se transmiten a la DIAN). */
  const hasEInvoicing = computed(() => !!auth.plan?.features.includes('eInvoicing'));
  const hasAi = computed(() => !!auth.plan?.features.includes('ai'));
  const userId = computed(() => auth.user?.id ?? null);

  /** «Modo contador» compartido con Contabilidad (códigos PUC y nombres técnicos). */
  const accounting = useAccountingStore();
  const accountantMode = computed(() => accounting.accountantMode);
  const term = (friendly: string, technical: string) => (accounting.accountantMode ? technical : friendly);

  function ensure(force = false): Promise<void> {
    if (!canView.value) return Promise.resolve();
    if (!force && loadedFor.value === auth.currentMerchantId) return inflight ?? Promise.resolve();
    loadedFor.value = auth.currentMerchantId;
    inflight = purchasesApi
      .settings()
      .then((s) => {
        settings.value = s;
        settingsError.value = false;
      })
      .catch(() => {
        settingsError.value = true;
      })
      .finally(() => (inflight = null));
    return inflight;
  }
  function setSettings(s: PurchaseSettings) {
    settings.value = s;
    settingsError.value = false;
  }

  return { settings, settingsError, access, canManage, canView, canReceive, receiveOnly, enabled, hasEInvoicing, hasAi, userId, accountantMode, term, ensure, setSettings };
});
