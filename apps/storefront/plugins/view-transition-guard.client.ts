/**
 * Salvaguarda para la View Transitions API: si el navegador no pinta (pestaña en segundo plano,
 * WebView con renderizado pausado) la transición puede quedarse esperando y bloquear la
 * navegación. Si en 1,2 s no se ejecutó la actualización, se omite la animación.
 */
type VT = { updateCallbackDone: Promise<void>; skipTransition: () => void };

export default defineNuxtPlugin({
  name: 'vy:view-transition-guard',
  enforce: 'pre',
  setup() {
    const doc = document as unknown as { startViewTransition?: (cb: () => unknown) => VT };
    const original = doc.startViewTransition?.bind(document);
    if (!original) return;
    doc.startViewTransition = (cb: () => unknown) => {
      if (document.visibilityState !== 'visible') {
        // Sin animación: ejecutar el cambio directamente pero devolver un objeto compatible.
        const done = Promise.resolve().then(() => cb()).then(() => undefined);
        return { updateCallbackDone: done, ready: done, finished: done, skipTransition: () => undefined } as unknown as VT;
      }
      const t = original(cb);
      let ran = false;
      t.updateCallbackDone.then(() => (ran = true)).catch(() => (ran = true));
      setTimeout(() => {
        if (!ran) t.skipTransition();
      }, 1200);
      return t;
    };
  },
});
