import type { Role } from '@vendeya/shared';
import { describe, expect, it } from 'vitest';
import type { RouteMeta } from 'vue-router';
import { resolveGuard, safeRedirect, type GuardAuth } from './guards';

const route = (meta: RouteMeta, fullPath = '/x', name = 'x') => ({ meta, fullPath, name });
const session = (over: Partial<GuardAuth> & { role?: Role } = {}): GuardAuth => {
  const role = over.role ?? 'OWNER';
  return { isAuthenticated: true, onboardingPending: false, hasMerchant: true, hasRole: (...r: Role[]) => r.includes(role), ...over };
};
const guest: GuardAuth = { isAuthenticated: false, onboardingPending: false, hasMerchant: false, hasRole: () => false };

describe('resolveGuard', () => {
  it('permite rutas públicas sin sesión', () => {
    expect(resolveGuard(route({ public: true }), guest)).toBe(true);
  });

  it('envía al login con redirect cuando no hay sesión', () => {
    expect(resolveGuard(route({}, '/configuracion/sedes'), guest)).toEqual({ name: 'login', query: { redirect: '/configuracion/sedes' } });
  });

  it('saca del login a quien ya inició sesión', () => {
    expect(resolveGuard(route({ public: true, guestOnly: true }), session())).toEqual({ name: 'dashboard' });
    expect(resolveGuard(route({ public: true, guestOnly: true }), session({ onboardingPending: true }))).toEqual({ name: 'onboarding' });
  });

  it('obliga a terminar el onboarding y no deja volver a él después', () => {
    const pending = session({ onboardingPending: true });
    expect(resolveGuard(route({}, '/', 'dashboard'), pending)).toEqual({ name: 'onboarding' });
    expect(resolveGuard(route({ allowDuringOnboarding: true }, '/bienvenida', 'onboarding'), pending)).toBe(true);
    expect(resolveGuard(route({ allowDuringOnboarding: true }, '/bienvenida', 'onboarding'), session())).toEqual({ name: 'dashboard' });
  });

  it('filtra por rol', () => {
    const meta: RouteMeta = { roles: ['OWNER', 'ADMIN'] };
    expect(resolveGuard(route(meta), session({ role: 'ADMIN' }))).toBe(true);
    expect(resolveGuard(route(meta), session({ role: 'SELLER' }))).toEqual({ name: 'forbidden' });
  });

  it('usuarios sin comercio van a la página sin comercio', () => {
    expect(resolveGuard(route({}, '/'), session({ hasMerchant: false }))).toEqual({ name: 'no-merchant' });
  });
});

describe('safeRedirect', () => {
  it('solo acepta rutas internas', () => {
    expect(safeRedirect('/configuracion')).toBe('/configuracion');
    expect(safeRedirect('//evil.com')).toBe('/');
    expect(safeRedirect('https://evil.com')).toBe('/');
    expect(safeRedirect('/\\evil.com')).toBe('/');
    expect(safeRedirect(undefined)).toBe('/');
    expect(safeRedirect(['/a'])).toBe('/');
  });
});

describe('plataforma', () => {
  it('lleva al administrador sin comercio al panel de plataforma', () => {
    const admin = session({ hasMerchant: false, isPlatformAdmin: true });
    expect(resolveGuard(route({}, '/', 'dashboard'), admin)).toEqual({ name: 'platform' });
    expect(resolveGuard(route({ platformAdmin: true }, '/plataforma', 'platform'), admin)).toBe(true);
    expect(resolveGuard(route({ platformAdmin: true }, '/plataforma', 'platform'), session())).toEqual({ name: 'forbidden' });
  });
});
