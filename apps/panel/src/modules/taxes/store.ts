import { defineStore } from 'pinia';
import { computed, ref, shallowRef } from 'vue';
import { useAuthStore } from '@/stores/auth';
import { useAccountingStore } from '@/modules/accounting/store';
import { taxesAccess, taxesApi, type TaxProfile } from './api';

/** Estado compartido de Impuestos: acceso por rol y plan, perfil tributario en caché y «Modo contador». */
export const useTaxesStore = defineStore('taxes', () => {
  const auth = useAuthStore();
  const accounting = useAccountingStore();
  const profile = shallowRef<TaxProfile | null>(null);
  const profileError = ref(false);
  const loadedFor = ref<string | null>(null);
  let inflight: Promise<void> | null = null;

  const access = computed(() => taxesAccess(auth.role, auth.plan?.features));
  /** Presentan, pagan, configuran y envían certificados (OWNER, ADMIN, ACCOUNTANT). */
  const canManage = computed(() => access.value === 'manage');
  const canView = computed(() => access.value === 'manage' || access.value === 'view');

  /** «Modo contador» compartido con Contabilidad y Compras. */
  const accountantMode = computed(() => accounting.accountantMode);
  const term = (friendly: string, technical: string) => (accounting.accountantMode ? technical : friendly);
  const setAccountantMode = (on: boolean) => accounting.setAccountantMode(on);

  /** Perfil tributario (una vez por comercio; `force` vuelve a consultar). */
  function ensureProfile(force = false): Promise<void> {
    if (!canView.value) return Promise.resolve();
    if (!force && loadedFor.value === auth.currentMerchantId && (profile.value || inflight)) return inflight ?? Promise.resolve();
    loadedFor.value = auth.currentMerchantId;
    inflight = taxesApi
      .profile()
      .then((p) => {
        profile.value = p;
        profileError.value = false;
      })
      .catch(() => {
        profileError.value = true;
      })
      .finally(() => (inflight = null));
    return inflight;
  }
  function setProfile(p: TaxProfile) {
    profile.value = p;
    profileError.value = false;
    loadedFor.value = auth.currentMerchantId;
  }

  return { profile, profileError, access, canManage, canView, accountantMode, term, setAccountantMode, ensureProfile, setProfile };
});
