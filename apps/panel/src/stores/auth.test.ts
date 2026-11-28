import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const refreshMock = vi.fn();
const meMock = vi.fn();

vi.mock('@/modules/auth/api', () => ({
  authApi: {
    refresh: (...a: unknown[]) => refreshMock(...a),
    me: (...a: unknown[]) => meMock(...a),
    switchMerchant: vi.fn(),
    logout: vi.fn().mockResolvedValue(undefined),
  },
}));

import { useAuthStore } from './auth';

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const ME = {
  user: { id: 'u1', email: 'a@b.co', name: 'Ana', emailVerifiedAt: null, mfaEnabled: false, isPlatformAdmin: false },
  merchants: [{ id: 'm1', name: 'Moda', slug: 'moda', role: 'OWNER', onboardingDone: false }],
  currentMerchantId: 'm1',
  role: 'OWNER',
  plan: { code: 'PRO', name: 'Pro', features: ['onlinePayments'] },
  mfaRecommended: true,
  mfaEnforced: false,
};

describe('auth store', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    refreshMock.mockReset();
    meMock.mockReset();
  });

  it('comparte un único refresh entre llamadas concurrentes (single-flight)', async () => {
    const d = deferred<{ accessToken: string; expiresIn: number }>();
    refreshMock.mockReturnValue(d.promise);
    const auth = useAuthStore();

    const p1 = auth.refresh();
    const p2 = auth.refresh();
    const p3 = auth.refresh();
    expect(refreshMock).toHaveBeenCalledTimes(1);

    d.resolve({ accessToken: 'tok-1', expiresIn: 900 });
    await expect(Promise.all([p1, p2, p3])).resolves.toEqual(['tok-1', 'tok-1', 'tok-1']);
    expect(auth.accessToken).toBe('tok-1');

    // Terminado el vuelo anterior, un nuevo refresh vuelve a llamar al API.
    refreshMock.mockResolvedValueOnce({ accessToken: 'tok-2', expiresIn: 900 });
    await auth.refresh();
    expect(refreshMock).toHaveBeenCalledTimes(2);
    expect(auth.accessToken).toBe('tok-2');
  });

  it('si el refresh falla, limpia la sesión y devuelve null', async () => {
    refreshMock.mockRejectedValue(new Error('401'));
    const auth = useAuthStore();
    auth.setToken('viejo');
    await expect(auth.refresh()).resolves.toBeNull();
    expect(auth.accessToken).toBeNull();
    expect(auth.isAuthenticated).toBe(false);
  });

  it('bootstrap restaura la sesión con la cookie de refresh y carga /auth/me', async () => {
    refreshMock.mockResolvedValue({ accessToken: 'tok', expiresIn: 900 });
    meMock.mockResolvedValue(ME);
    const auth = useAuthStore();
    await Promise.all([auth.bootstrap(), auth.bootstrap()]);
    expect(refreshMock).toHaveBeenCalledTimes(1);
    expect(auth.booted).toBe(true);
    expect(auth.isAuthenticated).toBe(true);
    expect(auth.onboardingPending).toBe(true);
    expect(auth.can('onlinePayments')).toBe(true);
    expect(auth.can('ai')).toBe(false);
    expect(auth.hasRole('OWNER', 'ADMIN')).toBe(true);
    expect(auth.hasRole('SELLER')).toBe(false);
  });

  it('nunca guarda el token en localStorage ni sessionStorage', async () => {
    refreshMock.mockResolvedValue({ accessToken: 'secreto', expiresIn: 900 });
    const auth = useAuthStore();
    await auth.refresh();
    const dump = JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage });
    expect(dump).not.toContain('secreto');
  });
});
