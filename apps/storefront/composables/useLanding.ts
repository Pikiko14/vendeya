import { contactEmail, panelOrigin } from '~/utils/landing';

/** Enlaces de la página promocional (registro e ingreso en el panel, correo de contacto). */
export function useLandingLinks() {
  const config = useRuntimeConfig().public;
  const siteUrl = String(config.siteUrl || '');
  const panel = panelOrigin(String(config.panelOrigins || ''), siteUrl);
  let siteOrigin = '';
  try {
    siteOrigin = new URL(siteUrl).origin;
  } catch {
    siteOrigin = '';
  }
  return {
    siteOrigin,
    panelHost: panel.replace(/^https?:\/\//, ''),
    register: `${panel}/registro`,
    login: `${panel}/login`,
    email: contactEmail(siteUrl),
  };
}

export type LandingTheme = 'auto' | 'light' | 'dark';

/**
 * Tema de la página promocional: cookie (la lee el SSR, sin parpadeo) → data-lp-theme en <html>.
 * "auto" = preferencia del sistema.
 */
export function useLandingTheme() {
  const cookie = useCookie<LandingTheme>('lp-theme', { default: () => 'auto', maxAge: 60 * 60 * 24 * 365, sameSite: 'lax', path: '/' });
  if (!['auto', 'light', 'dark'].includes(cookie.value)) cookie.value = 'auto';
  useHead({ htmlAttrs: { 'data-lp-theme': computed(() => (cookie.value === 'auto' ? undefined : cookie.value)) } });
  function toggle() {
    const systemDark = import.meta.client && window.matchMedia('(prefers-color-scheme: dark)').matches;
    const current = cookie.value === 'auto' ? (systemDark ? 'dark' : 'light') : cookie.value;
    cookie.value = current === 'dark' ? 'light' : 'dark';
  }
  const isDark = computed(() => cookie.value === 'dark');
  return { theme: cookie, toggle, isDark };
}
