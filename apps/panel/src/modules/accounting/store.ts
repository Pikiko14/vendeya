import { defineStore } from 'pinia';
import { computed, ref, shallowRef, watch } from 'vue';
import { useAuthStore } from '@/stores/auth';
import { ACC_REOPENERS, accountantModeKey, accountingAccess, accountingApi, defaultAccountantMode, type Account, type AccountingSettings, type CostCenter } from './api';
import { accountHint, accountLabel, termLabel } from './labels';

function readMode(key: string): boolean | null {
  try {
    const v = localStorage.getItem(key);
    return v === '1' ? true : v === '0' ? false : null;
  } catch {
    return null;
  }
}
function writeMode(key: string, on: boolean) {
  try {
    localStorage.setItem(key, on ? '1' : '0');
  } catch {
    /* almacenamiento bloqueado: la preferencia vive solo en esta sesión */
  }
}

/** Estado compartido de Contabilidad: acceso, configuración, cuentas y centros de costo en caché por comercio. */
export const useAccountingStore = defineStore('accounting', () => {
  const auth = useAuthStore();
  const settings = shallowRef<AccountingSettings | null>(null);
  const settingsError = ref(false);
  const accounts = shallowRef<Account[]>([]);
  const costCenters = shallowRef<CostCenter[]>([]);
  const accountsLoaded = ref(false);
  const loadedFor = ref<string | null>(null);
  let inflight: Promise<void> | null = null;
  let accountsInflight: Promise<void> | null = null;

  const access = computed(() => accountingAccess(auth.role, auth.plan?.features));
  const enabled = computed(() => access.value === 'manage' || access.value === 'view');
  const canManage = computed(() => access.value === 'manage');
  const canReopen = computed(() => canManage.value && auth.hasRole(...ACC_REOPENERS));
  const configured = computed(() => !!settings.value?.configured);

  // ── Modo contador (preferencia por usuario en este navegador) ──
  const modeKey = computed(() => accountantModeKey(auth.user?.id));
  const accountantMode = ref(defaultAccountantMode(auth.role));
  watch(
    [modeKey, () => auth.role, () => settings.value?.accountantMode],
    () => {
      accountantMode.value = readMode(modeKey.value) ?? settings.value?.accountantMode ?? defaultAccountantMode(auth.role);
    },
    { immediate: true },
  );
  function setAccountantMode(on: boolean) {
    accountantMode.value = on;
    writeMode(modeKey.value, on);
    // Best effort: también queda en el servidor (preferencia por usuario; solo lectura también puede).
    if (enabled.value && settings.value) void Promise.resolve(accountingApi.saveAccountantMode(on)).catch(() => undefined);
  }

  const accountById = computed(() => new Map(accounts.value.map((a) => [a.id, a])));
  const label = (a: Parameters<typeof accountLabel>[0]) => accountLabel(a, accountantMode.value);
  const hint = (a: Parameters<typeof accountHint>[0]) => accountHint(a, accountantMode.value);
  const term = (friendly: string, technical: string) => termLabel(friendly, technical, accountantMode.value);

  async function loadSettings() {
    try {
      settings.value = await accountingApi.settings();
      settingsError.value = false;
    } catch {
      settingsError.value = true;
    }
  }

  /** Carga la configuración una vez por comercio; `force` vuelve a consultar. */
  function ensure(force = false): Promise<void> {
    if (!enabled.value) return Promise.resolve();
    if (!force && loadedFor.value === auth.currentMerchantId) return inflight ?? Promise.resolve();
    if (loadedFor.value !== auth.currentMerchantId) {
      accounts.value = [];
      costCenters.value = [];
      accountsLoaded.value = false;
    }
    loadedFor.value = auth.currentMerchantId;
    inflight = loadSettings().finally(() => (inflight = null));
    return inflight;
  }

  /** Plan de cuentas y centros de costo para los selectores (una vez; `force` recarga). */
  function ensureAccounts(force = false): Promise<void> {
    if (!enabled.value) return Promise.resolve();
    if (accountsLoaded.value && !force) return accountsInflight ?? Promise.resolve();
    accountsInflight ??= Promise.all([accountingApi.accounts().catch(() => null), accountingApi.costCenters().catch(() => null)])
      .then(([a, c]) => {
        if (a) accounts.value = a;
        if (c) costCenters.value = c;
        accountsLoaded.value = !!a;
      })
      .finally(() => (accountsInflight = null));
    return accountsInflight;
  }

  function setSettings(s: AccountingSettings) {
    settings.value = s;
    settingsError.value = false;
  }
  function upsertAccount(a: Account) {
    const i = accounts.value.findIndex((x) => x.id === a.id);
    accounts.value = i === -1 ? [...accounts.value, a] : accounts.value.map((x) => (x.id === a.id ? { ...x, ...a } : x));
  }
  function removeAccount(id: string) {
    accounts.value = accounts.value.filter((a) => a.id !== id);
  }
  function setCostCenters(list: CostCenter[]) {
    costCenters.value = list;
  }

  return {
    settings,
    settingsError,
    accounts,
    costCenters,
    accountsLoaded,
    access,
    enabled,
    canManage,
    canReopen,
    configured,
    accountantMode,
    accountById,
    setAccountantMode,
    label,
    hint,
    term,
    ensure,
    ensureAccounts,
    setSettings,
    upsertAccount,
    removeAccount,
    setCostCenters,
  };
});
