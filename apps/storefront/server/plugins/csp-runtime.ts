/**
 * Completa la CSP con orígenes que dependen del despliegue (variables de entorno en tiempo de
 * ejecución, no de compilación):
 *  - img-src: NUXT_PUBLIC_ASSETS_ORIGIN (imágenes firmadas de MinIO/S3).
 *  - Turnstile (si NUXT_PUBLIC_TURNSTILE_SITE_KEY): script-src y frame-src challenges.cloudflare.com.
 *  - connect-src: origen de NUXT_PUBLIC_API_URL si es absoluta.
 *  - frame-ancestors: 'self' + NUXT_PUBLIC_PANEL_ORIGINS (el panel incrusta el catálogo en su
 *    editor visual; ningún otro sitio puede enmarcarlo).
 *  - upgrade-insecure-requests cuando el sitio se sirve por HTTPS.
 */
type Csp = Record<string, string[] | boolean | string>;

const originOf = (url: string) => {
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.origin : null;
  } catch {
    return null;
  }
};

const addSources = (csp: Csp, directive: string, sources: string[], replaceNone = false) => {
  const current = Array.isArray(csp[directive]) ? (csp[directive] as string[]) : typeof csp[directive] === 'string' ? String(csp[directive]).split(' ') : [];
  const base = replaceNone ? current.filter((s) => s !== "'none'") : current;
  csp[directive] = [...new Set([...base, ...sources])];
};

export default defineNitroPlugin((nitroApp) => {
  const config = useRuntimeConfig();
  const assets = originOf(String(config.public.assetsOrigin || ''));
  const api = originOf(String(config.public.apiUrl || ''));
  const turnstile = !!config.public.turnstileSiteKey;
  const https = String(config.public.siteUrl || '').startsWith('https://');
  const panels = String(config.public.panelOrigins || '')
    .split(',')
    .map((o) => originOf(o.trim()))
    .filter((o): o is string => !!o);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (nitroApp.hooks as any).hook('nuxt-security:routeRules', (rules: Record<string, { headers?: { contentSecurityPolicy?: Csp | false } }>) => {
    const csp = rules['/**']?.headers?.contentSecurityPolicy;
    if (!csp) return;
    if (assets) {
      addSources(csp, 'img-src', [assets]);
      addSources(csp, 'media-src', ["'self'", assets]);
    }
    if (api) addSources(csp, 'connect-src', [api]);
    if (turnstile) {
      addSources(csp, 'script-src', ['https://challenges.cloudflare.com']);
      addSources(csp, 'frame-src', ['https://challenges.cloudflare.com'], true);
    }
    addSources(csp, 'frame-ancestors', ["'self'", ...panels], true);
    if (https) csp['upgrade-insecure-requests'] = true;
  });
  // Re-dispara la resolución de reglas por si nuxt-security ya se inicializó.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (nitroApp.hooks as any).callHook('nuxt-security:ready');
});
