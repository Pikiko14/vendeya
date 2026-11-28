/**
 * Cloudflare Turnstile invisible (si NUXT_PUBLIC_TURNSTILE_SITE_KEY está definida).
 * Sin llave → token 'simulated-ok' (el backend corre en modo simulado en desarrollo).
 */
interface TurnstileApi {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string;
  execute: (id: string) => void;
  reset: (id: string) => void;
  remove: (id: string) => void;
}
declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let scriptPromise: Promise<void> | null = null;
function loadScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  scriptPromise ??= new Promise<void>((resolve, reject) => {
    // Insertado por un script con nonce → permitido por 'strict-dynamic'.
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      scriptPromise = null;
      reject(new Error('turnstile'));
    };
    document.head.appendChild(s);
  });
  return scriptPromise;
}

export function useTurnstile(container: Ref<HTMLElement | null>) {
  const siteKey = String(useRuntimeConfig().public.turnstileSiteKey || '');
  const enabled = !!siteKey;
  let widgetId: string | null = null;
  let pending: { resolve: (t: string) => void; reject: (e: Error) => void } | null = null;

  onMounted(async () => {
    if (!enabled || !container.value) return;
    try {
      await loadScript();
      widgetId = window.turnstile!.render(container.value, {
        sitekey: siteKey,
        execution: 'execute',
        appearance: 'interaction-only',
        language: 'es',
        callback: (token: string) => {
          pending?.resolve(token);
          pending = null;
        },
        'error-callback': () => {
          pending?.reject(new Error('turnstile'));
          pending = null;
        },
      });
    } catch {
      /* se informa al enviar */
    }
  });
  onBeforeUnmount(() => {
    if (widgetId && window.turnstile) window.turnstile.remove(widgetId);
  });

  async function getToken(): Promise<string> {
    if (!enabled) return 'simulated-ok';
    if (!widgetId || !window.turnstile) throw new Error('No pudimos cargar la verificación de seguridad. Recarga la página.');
    window.turnstile.reset(widgetId);
    return new Promise<string>((resolve, reject) => {
      pending = { resolve, reject };
      window.turnstile!.execute(widgetId!);
      setTimeout(() => {
        if (pending) {
          pending.reject(new Error('La verificación de seguridad tardó demasiado. Intenta de nuevo.'));
          pending = null;
        }
      }, 30_000);
    });
  }

  return { enabled, getToken };
}
