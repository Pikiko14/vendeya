import type { PlanFeature, Role } from '@vendeya/shared';
import { defineStore } from 'pinia';
import { computed, ref, shallowRef } from 'vue';
import { clearAll, getMeta, META, setMeta } from '@/db';
import { authApi } from '@/lib/auth-api';
import { toApiError } from '@/lib/errors';
import { isOnline } from '@/lib/network';
import type { CachedProfile, MeResponse, TokenResponse } from '@/lib/types';

export type LoginResult = { ok: true } | { ok: false; mfaToken: string };

/** Roles con acceso a la app operativa. */
export const OPS_ROLES: Role[] = ['OWNER', 'ADMIN', 'SELLER', 'WAREHOUSE', 'CASHIER'];

/**
 * Sesión. El token de acceso SOLO vive en memoria. Para abrir la app sin conexión se guarda en
 * IndexedDB un perfil mínimo (nombre, rol, comercio, funciones del plan), nunca credenciales:
 * sin conexión se trabaja con datos locales y la cola espera a que la sesión se renueve.
 */
export const useAuthStore = defineStore('auth', () => {
  const accessToken = shallowRef<string | null>(null);
  const me = ref<MeResponse | null>(null);
  const profile = ref<CachedProfile | null>(null);
  const booted = ref(false);
  /** Trabajando con el perfil guardado porque no se pudo renovar la sesión por falta de red. */
  const offlineSession = ref(false);
  let refreshInflight: Promise<string | null> | null = null;
  let lastRefreshNetworkError = false;

  const isAuthenticated = computed(() => !!accessToken.value && !!me.value);
  const canUseApp = computed(() => isAuthenticated.value || (offlineSession.value && !!profile.value));
  const role = computed<Role | null>(() => me.value?.role ?? profile.value?.role ?? null);
  const features = computed<PlanFeature[]>(() => me.value?.plan?.features ?? profile.value?.features ?? []);
  const userName = computed(() => me.value?.user.name ?? profile.value?.userName ?? '');
  const merchantName = computed(() => profile.value?.merchantName ?? '');
  const isSeller = computed(() => !!role.value && ['OWNER', 'ADMIN', 'SELLER'].includes(role.value));
  const isWarehouse = computed(() => !!role.value && ['OWNER', 'ADMIN', 'WAREHOUSE'].includes(role.value));
  const hasOpsAccess = computed(() => !!role.value && OPS_ROLES.includes(role.value));
  /** Punto de venta: los roles que venden (el plan se valida aparte con `can('pos')`). */
  const isPosUser = computed(() => !!role.value && ['OWNER', 'ADMIN', 'SELLER', 'CASHIER'].includes(role.value));

  function can(f: PlanFeature) {
    return features.value.includes(f);
  }

  function refresh(): Promise<string | null> {
    if (!refreshInflight) {
      refreshInflight = authApi
        .refresh()
        .then((r) => {
          lastRefreshNetworkError = false;
          accessToken.value = r.accessToken;
          return r.accessToken;
        })
        .catch((e) => {
          const err = toApiError(e);
          lastRefreshNetworkError = err.status === 0 || err.status >= 500;
          accessToken.value = null;
          return null;
        })
        .finally(() => {
          refreshInflight = null;
        });
    }
    return refreshInflight;
  }

  /** Guarda el perfil y borra los datos locales si cambió el usuario o el comercio. */
  async function persistProfile(m: MeResponse) {
    if (!m.currentMerchantId || !m.role) return;
    const merchant = m.merchants.find((x) => x.id === m.currentMerchantId);
    const next: CachedProfile = {
      userId: m.user.id,
      userName: m.user.name,
      email: m.user.email,
      merchantId: m.currentMerchantId,
      merchantName: merchant?.name ?? '',
      role: m.role,
      planCode: m.plan?.code ?? null,
      features: m.plan?.features ?? [],
    };
    const prev = profile.value ?? (await getMeta<CachedProfile>(META.profile)) ?? null;
    if (prev && (prev.merchantId !== next.merchantId || prev.userId !== next.userId)) {
      await clearAll();
      onDataCleared.forEach((fn) => fn());
    }
    profile.value = next;
    await setMeta(META.profile, next);
  }

  async function loadMe() {
    let m = await authApi.me();
    if (!m.currentMerchantId && m.merchants.length > 0) {
      const r = await authApi.switchMerchant(m.merchants[0]!.id);
      accessToken.value = r.accessToken;
      m = await authApi.me();
    }
    me.value = m;
    await persistProfile(m);
  }

  /** Arranque: intenta renovar la sesión; si no hay red y existe perfil guardado, modo sin conexión. */
  async function bootstrap() {
    if (booted.value) return;
    try {
      profile.value = (await getMeta<CachedProfile>(META.profile)) ?? null;
      await resume();
    } finally {
      booted.value = true;
    }
  }

  /** Renueva la sesión (arranque o regreso de la conexión). Devuelve true si quedó autenticado. */
  async function resume(): Promise<boolean> {
    if (!isOnline.value) {
      offlineSession.value = !!profile.value && !isAuthenticated.value;
      return isAuthenticated.value;
    }
    const token = accessToken.value ?? (await refresh());
    if (token) {
      try {
        await loadMe();
        offlineSession.value = false;
        return true;
      } catch (e) {
        const err = toApiError(e);
        if (err.status === 0 || err.status >= 500) {
          offlineSession.value = !!profile.value;
          return false;
        }
        clearSession();
        return false;
      }
    }
    // Sin token: si fue por la red, seguimos con el perfil guardado; si fue 401, hay que iniciar sesión.
    offlineSession.value = lastRefreshNetworkError && !!profile.value;
    return false;
  }

  async function startSession(t: TokenResponse) {
    accessToken.value = t.accessToken;
    await loadMe();
    offlineSession.value = false;
    booted.value = true;
  }

  async function login(email: string, password: string): Promise<LoginResult> {
    const r = await authApi.login(email, password);
    if ('mfaRequired' in r) return { ok: false, mfaToken: r.mfaToken };
    await startSession(r);
    return { ok: true };
  }

  async function verifyMfa(mfaToken: string, code: string) {
    await startSession(await authApi.verifyMfa(mfaToken, code));
  }

  /** Cierra sesión y borra TODOS los datos locales (incluida la cola). */
  async function logout() {
    try {
      if (isOnline.value) await authApi.logout();
    } catch {
      /* la sesión local se cierra igual */
    }
    await clearAll();
    onDataCleared.forEach((fn) => fn());
    profile.value = null;
    offlineSession.value = false;
    clearSession();
  }

  /** Pierde el token (p. ej. 401 sin refresh) pero conserva datos locales del mismo usuario. */
  function clearSession() {
    accessToken.value = null;
    me.value = null;
  }

  return {
    accessToken,
    me,
    profile,
    booted,
    offlineSession,
    isAuthenticated,
    canUseApp,
    role,
    features,
    userName,
    merchantName,
    isSeller,
    isWarehouse,
    hasOpsAccess,
    isPosUser,
    can,
    refresh,
    loadMe,
    bootstrap,
    resume,
    login,
    verifyMfa,
    logout,
    clearSession,
  };
});

/** Suscriptores que reinician su estado en memoria cuando se borran los datos locales. */
export const onDataCleared = new Set<() => void>();
