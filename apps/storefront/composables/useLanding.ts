import { contactEmail, panelOrigin } from '~/utils/landing';
import { waLink } from '~/utils/whatsapp';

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
    email: /^[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}$/i.test(String(config.contactEmail || '')) ? String(config.contactEmail) : contactEmail(siteUrl),
    /** WhatsApp de ventas con mensaje prellenado (null si no está configurado). */
    whatsapp: waLink(String(config.contactWhatsapp || ''), 'Hola, quiero saber más sobre VendeYa para mi negocio.'),
    whatsappLabel: formatWhatsapp(String(config.contactWhatsapp || '')),
  };
}

/** +573225361689 → +57 322 536 1689 (solo para mostrar). */
function formatWhatsapp(raw: string): string {
  const d = raw.replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('57')) return `+57 ${d.slice(2, 5)} ${d.slice(5, 8)} ${d.slice(8)}`;
  return d ? `+${d}` : '';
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
