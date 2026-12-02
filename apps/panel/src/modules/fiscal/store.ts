import { defineStore } from 'pinia';
import { computed, ref, shallowRef } from 'vue';
import { useAuthStore } from '@/stores/auth';
import { fiscalAccess, fiscalApi, wizardDismissKey, type FiscalSummary } from './api';

function readDismissed(key: string): boolean {
  try {
    return sessionStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

/** Estado compartido de los datos fiscales: acceso por rol, resumen en caché por comercio e invitación al asistente. */
export const useFiscalStore = defineStore('fiscal', () => {
  const auth = useAuthStore();
  const summary = shallowRef<FiscalSummary | null>(null);
  const summaryError = ref(false);
  const loadedFor = ref<string | null>(null);
  const dismissedFor = ref<string | null>(null);
  let inflight: Promise<void> | null = null;

  const access = computed(() => fiscalAccess(auth.role));
  const canEdit = computed(() => access.value === 'edit');
  const canView = computed(() => access.value !== 'hidden');

  /** Resumen de solo lectura (una vez por comercio; `force` vuelve a consultar). */
  function ensureSummary(force = false): Promise<void> {
    if (!force && loadedFor.value === auth.currentMerchantId && (summary.value || inflight)) return inflight ?? Promise.resolve();
    loadedFor.value = auth.currentMerchantId;
    inflight = Promise.resolve()
      .then(() => fiscalApi.summary())
      .then((s) => {
        summary.value = s && typeof s === 'object' && 'business' in s ? s : null;
        summaryError.value = !summary.value;
      })
      .catch(() => {
        summaryError.value = true;
      })
      .finally(() => (inflight = null));
    return inflight;
  }

  function invalidate() {
    loadedFor.value = null;
  }

  /** La invitación al asistente se muestra hasta completarlo (una vez para todos los módulos) o hasta «Ahora no» en la sesión. */
  const offerDismissed = computed(() => dismissedFor.value === auth.currentMerchantId || readDismissed(wizardDismissKey(auth.currentMerchantId)));
  const showWizardOffer = computed(() => canEdit.value && !!summary.value && !summary.value.wizardCompletedAt && !summary.value.complete && !offerDismissed.value);
  function dismissOffer() {
    dismissedFor.value = auth.currentMerchantId;
    try {
      sessionStorage.setItem(wizardDismissKey(auth.currentMerchantId), '1');
    } catch {
      /* almacenamiento bloqueado: vale solo para esta vista */
    }
  }

  return { summary, summaryError, access, canEdit, canView, ensureSummary, invalidate, showWizardOffer, offerDismissed, dismissOffer };
});
