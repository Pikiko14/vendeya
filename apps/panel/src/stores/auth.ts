import type { PlanFeature, Role } from '@vendeya/shared';
import { defineStore } from 'pinia';
import { computed, ref, shallowRef } from 'vue';
import { authApi, type RegisterInput } from '@/modules/auth/api';
import type { MeResponse, TokenResponse, TourStatus } from '@/lib/types';
import { decodeJwtPayload } from '@/lib/utils';

/**
 * Serializa el refresh entre pestañas (Web Locks API): el refresh token rota en cada uso y el
 * backend detecta reutilización, así que dos pestañas no deben refrescar a la vez con la misma cookie.
 */
function withCrossTabLock<T>(fn: () => Promise<T>): Promise<T> {
  const locks = typeof navigator !== 'undefined' ? (navigator as Navigator & { locks?: LockManager }).locks : undefined;
  return locks ? (locks.request('vendeya-refresh', fn) as Promise<T>) : fn();
}

export type LoginResult = { ok: true } | { ok: false; mfaToken: string };

/**
 * Sesión del usuario. El token de acceso SOLO vive aquí (memoria): nunca en localStorage
 * ni sessionStorage. Al recargar la página se recupera con la cookie httpOnly de refresh.
 */
export const useAuthStore = defineStore('auth', () => {
  const accessToken = shallowRef<string | null>(null);
  const me = ref<MeResponse | null>(null);
  const booted = ref(false);
  let refreshInflight: Promise<string | null> | null = null;
  let bootInflight: Promise<void> | null = null;

  const isAuthenticated = computed(() => !!accessToken.value && !!me.value);
  const user = computed(() => me.value?.user ?? null);
  const role = computed<Role | null>(() => me.value?.role ?? null);
  const plan = computed(() => me.value?.plan ?? null);
  const merchants = computed(() => me.value?.merchants ?? []);
  const currentMerchantId = computed(() => me.value?.currentMerchantId ?? null);
  const currentMerchant = computed(() => merchants.value.find((m) => m.id === currentMerchantId.value) ?? null);
  const emailVerified = computed(() => !!me.value?.user.emailVerifiedAt);
  const sessionId = computed(() => (decodeJwtPayload(accessToken.value)?.sid as string | undefined) ?? null);
  const onboardingPending = computed(
    () => !!currentMerchant.value && !currentMerchant.value.onboardingDone && hasRole('OWNER', 'ADMIN'),
  );

  function can(feature: PlanFeature): boolean {
    return !!plan.value?.features.includes(feature);
  }

  function hasRole(...roles: Role[]): boolean {
    return !!role.value && roles.includes(role.value);
  }

  function setToken(t: TokenResponse | string | null) {
    accessToken.value = typeof t === 'string' || t === null ? t : t.accessToken;
  }

  /** Refresh single-flight: llamadas concurrentes comparten la misma promesa. */
  function refresh(): Promise<string | null> {
    if (!refreshInflight) {
      refreshInflight = withCrossTabLock(() => authApi.refresh())
        .then((r) => {
          setToken(r.accessToken);
          return r.accessToken;
        })
        .catch(() => {
          clear();
          return null;
        })
        .finally(() => {
          refreshInflight = null;
        });
    }
    return refreshInflight;
  }

  async function loadMe() {
    me.value = await authApi.me();
    // Si la sesión no tiene comercio activo pero el usuario pertenece a alguno, se activa el primero.
    if (!me.value.currentMerchantId && me.value.merchants.length > 0) {
      await switchMerchant(me.value.merchants[0]!.id);
    }
  }

  /** Al arrancar la app: intenta restaurar la sesión con la cookie de refresh. */
  function bootstrap(): Promise<void> {
    if (booted.value) return Promise.resolve();
    if (!bootInflight) {
      bootInflight = (async () => {
        try {
          const token = await refresh();
          if (token) await loadMe();
        } catch {
          clear();
        } finally {
          booted.value = true;
          bootInflight = null;
        }
      })();
    }
    return bootInflight;
  }

  async function startSession(t: TokenResponse) {
    setToken(t);
    await loadMe();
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

  async function register(input: RegisterInput) {
    await startSession(await authApi.register(input));
  }

  async function switchMerchant(merchantId: string) {
    const r = await authApi.switchMerchant(merchantId);
    setToken(r.accessToken);
    me.value = await authApi.me();
  }

  /** Marca localmente el onboarding como terminado (tras PATCH /merchant). */
  function markOnboardingDone() {
    const m = me.value?.merchants.find((x) => x.id === me.value?.currentMerchantId);
    if (m) m.onboardingDone = true;
  }

  /** Guarda que el usuario terminó o saltó el recorrido guiado (no se vuelve a ofrecer solo). */
  async function setTourStatus(status: TourStatus) {
    if (me.value) me.value.user.tourStatus = status;
    const r = await authApi.setTour(status);
    if (me.value) Object.assign(me.value.user, r);
  }

  async function logout() {
    try {
      await authApi.logout();
    } catch {
      /* la sesión local se cierra igual */
    } finally {
      clear();
    }
  }

  function clear() {
    accessToken.value = null;
    me.value = null;
  }

  return {
    accessToken,
    me,
    booted,
    isAuthenticated,
    user,
    role,
    plan,
    merchants,
    currentMerchantId,
    currentMerchant,
    emailVerified,
    sessionId,
    onboardingPending,
    can,
    hasRole,
    setToken,
    refresh,
    loadMe,
    bootstrap,
    startSession,
    login,
    verifyMfa,
    register,
    switchMerchant,
    markOnboardingDone,
    setTourStatus,
    logout,
    clear,
  };
});
