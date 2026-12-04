/**
 * Ventana oficial de Meta (Embedded Signup) para conectar el número de WhatsApp del comercio a la app
 * de VendeYa. Carga el SDK de Facebook solo cuando se necesita y junta:
 *  - el código de autorización (callback de FB.login), y
 *  - los IDs del número y de la cuenta (mensaje `WA_EMBEDDED_SIGNUP` que envía la ventana de Meta).
 */

export type SignupResult = { code: string; phoneNumberId: string; wabaId: string };
export type SignupConfig = { appId: string; configId: string; graphVersion: string };

type FbLoginResponse = { authResponse?: { code?: string } | null; status?: string };
type FbSdk = {
  init(o: { appId: string; autoLogAppEvents?: boolean; xfbml?: boolean; version: string }): void;
  login(cb: (r: FbLoginResponse) => void, o: Record<string, unknown>): void;
};
declare global {
  interface Window {
    FB?: FbSdk;
    fbAsyncInit?: () => void;
  }
}

const SDK_SRC = 'https://connect.facebook.net/es_LA/sdk.js';
let sdkPromise: Promise<FbSdk> | null = null;
let sdkReady: FbSdk | null = null;

/** Carga el SDK por adelantado (al abrir el diálogo) para que el clic abra la ventana sin que el navegador la bloquee. */
export function preloadMetaSdk(cfg: SignupConfig): Promise<FbSdk> {
  return loadSdk(cfg);
}

function loadSdk(cfg: SignupConfig): Promise<FbSdk> {
  if (sdkPromise) return sdkPromise;
  sdkPromise = new Promise<FbSdk>((resolve, reject) => {
    const init = () => {
      window.FB!.init({ appId: cfg.appId, autoLogAppEvents: false, xfbml: false, version: cfg.graphVersion });
      sdkReady = window.FB!;
      resolve(window.FB!);
    };
    if (window.FB) return init();
    window.fbAsyncInit = init;
    const s = document.createElement('script');
    s.src = SDK_SRC;
    s.async = true;
    s.crossOrigin = 'anonymous';
    s.onerror = () => {
      sdkPromise = null;
      reject(new Error('Tu navegador bloqueó la ventana de Meta. Si usas Brave, baja los escudos (ícono del león) para app.vendeloya.tech; si tienes bloqueador de anuncios, desactívalo aquí, y vuelve a intentarlo.'));
    };
    document.head.appendChild(s);
  });
  return sdkPromise;
}

const isMetaOrigin = (o: string) => /^https:\/\/([a-z0-9-]+\.)*facebook\.com$/.test(o);

/** Interpreta el mensaje de la ventana de Meta. Exportada para pruebas. */
export function parseSignupMessage(origin: string, data: unknown): { kind: 'finish'; phoneNumberId: string; wabaId: string } | { kind: 'cancel'; step?: string } | { kind: 'error'; message?: string } | null {
  if (!isMetaOrigin(origin)) return null;
  let d: any = data;
  if (typeof d === 'string') {
    try {
      d = JSON.parse(d);
    } catch {
      return null;
    }
  }
  if (!d || d.type !== 'WA_EMBEDDED_SIGNUP') return null;
  const ev = String(d.event ?? '');
  if (ev.startsWith('FINISH')) {
    const phoneNumberId = String(d.data?.phone_number_id ?? '');
    const wabaId = String(d.data?.waba_id ?? '');
    if (/^\d{5,25}$/.test(phoneNumberId) && /^\d{5,25}$/.test(wabaId)) return { kind: 'finish', phoneNumberId, wabaId };
    return { kind: 'error', message: 'Meta no envió el número. Asegúrate de elegir o crear un número de WhatsApp en la ventana.' };
  }
  if (ev === 'CANCEL') return { kind: 'cancel', step: d.data?.current_step };
  if (ev === 'ERROR') return { kind: 'error', message: d.data?.error_message };
  return null;
}

/**
 * Abre la ventana de Meta y resuelve con el código y los IDs. Rechaza si el comercio cancela.
 * Llamar directamente desde el clic: si el SDK ya cargó, FB.login se ejecuta en el mismo gesto y el
 * navegador no bloquea la ventana emergente.
 */
export function launchMetaSignup(cfg: SignupConfig): Promise<SignupResult> {
  if (!sdkReady) {
    return loadSdk(cfg).then(() => {
      throw new Error('La ventana de Meta ya está lista. Toca de nuevo "Abrir ventana de Meta".');
    });
  }
  const FB = sdkReady;
  return new Promise<SignupResult>((resolve, reject) => {
    let code = '';
    let ids: { phoneNumberId: string; wabaId: string } | null = null;
    let done = false;
    const finish = (err?: Error) => {
      if (done) return;
      if (!err && !(code && ids)) return;
      done = true;
      window.removeEventListener('message', onMessage);
      clearTimeout(timer);
      if (err) reject(err);
      else resolve({ code, ...ids! });
    };
    const onMessage = (e: MessageEvent) => {
      const m = parseSignupMessage(e.origin, e.data);
      if (!m) return;
      if (m.kind === 'finish') {
        ids = { phoneNumberId: m.phoneNumberId, wabaId: m.wabaId };
        finish();
      } else if (m.kind === 'cancel') finish(new Error('Cerraste la ventana de Meta antes de terminar. Puedes intentarlo de nuevo cuando quieras.'));
      else finish(new Error(m.message || 'Meta no pudo completar la conexión. Inténtalo de nuevo.'));
    };
    window.addEventListener('message', onMessage);
    // Si pasan 30 minutos sin terminar, se libera el escucha.
    const timer = setTimeout(() => finish(new Error('La conexión con Meta tardó demasiado. Inténtalo de nuevo.')), 30 * 60_000);
    // El SDK no acepta funciones async como callback.
    FB.login(
      (r) => {
        if (r.authResponse?.code) {
          code = r.authResponse.code;
          // El mensaje con los IDs puede llegar justo después del callback.
          setTimeout(() => {
            if (!ids) finish(new Error('Meta no envió los datos del número. Asegúrate de terminar todos los pasos de la ventana.'));
          }, 4000);
          finish();
        } else finish(new Error('Cerraste la ventana de Meta antes de terminar. Puedes intentarlo de nuevo cuando quieras.'));
      },
      { config_id: cfg.configId, response_type: 'code', override_default_response_type: true, extras: { setup: {}, sessionInfoVersion: '3' } },
    );
  });
}
