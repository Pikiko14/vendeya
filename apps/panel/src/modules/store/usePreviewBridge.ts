import { PANEL_SOURCE, readPreviewMessage, storeMessageSchema, type PanelMessage, type PreviewSelection } from '@vendeya/shared';
import { onScopeDispose, ref, watch, type Ref } from 'vue';

/**
 * Puente con la vista previa real (iframe del catálogo con `?vy_preview=1`).
 * - Solo acepta mensajes del origen del catálogo y de la ventana del iframe (`readPreviewMessage`).
 * - Envía el diseño (con retardo corto) cada vez que cambia, siempre con `targetOrigin` explícito.
 * - Si el catálogo no responde `ready` a tiempo (p. ej. bloquea el iframe), activa `fallback`.
 */
export function usePreviewBridge(opts: {
  storeOrigin: string;
  frame: Ref<HTMLIFrameElement | null>;
  /** Huella serializada del diseño (para detectar cambios sin observar en profundidad). */
  version: () => string;
  /** Mensaje de diseño (objeto plano, sin proxies de Vue). */
  payload: () => Extract<PanelMessage, { type: 'design' }>;
  selection: () => PreviewSelection | null;
  onSelect: (sel: PreviewSelection) => void;
  readyTimeout?: number;
  debounce?: number;
  /** false en pruebas: no registra el listener global de `message`. */
  listen?: boolean;
}) {
  const ready = ref(false);
  const fallback = ref(false);
  const invalid = ref<string | null>(null);
  let readyTimer: ReturnType<typeof setTimeout> | undefined;
  let sendTimer: ReturnType<typeof setTimeout> | undefined;

  function post(msg: PanelMessage) {
    const win = opts.frame.value?.contentWindow;
    if (!win) return;
    win.postMessage(msg, opts.storeOrigin);
  }

  function sendDesign() {
    clearTimeout(sendTimer);
    if (ready.value) post(opts.payload());
  }

  function select(sel: PreviewSelection | null) {
    if (!ready.value) return;
    post({ source: PANEL_SOURCE, type: 'select', selected: sel });
    if (sel) post({ source: PANEL_SOURCE, type: 'scrollTo', sectionId: sel.sectionId });
  }

  /** Procesa un evento `message`. Ignora en silencio orígenes, ventanas o formatos no esperados. */
  function handleMessage(event: Pick<MessageEvent, 'origin' | 'data' | 'source'>) {
    const msg = readPreviewMessage(storeMessageSchema, event, [opts.storeOrigin]);
    if (!msg) return;
    const win = opts.frame.value?.contentWindow;
    if (win && event.source !== win) return;
    if (msg.type === 'ready') {
      ready.value = true;
      fallback.value = false;
      invalid.value = null;
      clearTimeout(readyTimer);
      sendDesign();
      const sel = opts.selection();
      if (sel) select(sel);
    } else if (msg.type === 'select') {
      opts.onSelect(msg.selected);
    } else if (msg.type === 'invalid') {
      invalid.value = msg.message;
    }
  }

  /** (Re)inicia la espera del `ready` (al montar o recargar el iframe). */
  function start() {
    ready.value = false;
    clearTimeout(readyTimer);
    readyTimer = setTimeout(() => {
      if (!ready.value) fallback.value = true;
    }, opts.readyTimeout ?? 5000);
  }

  watch(opts.version, () => {
    if (!ready.value) return;
    invalid.value = null;
    clearTimeout(sendTimer);
    sendTimer = setTimeout(sendDesign, opts.debounce ?? 100);
  });

  const listener = (e: MessageEvent) => handleMessage(e);
  if (opts.listen !== false && typeof window !== 'undefined') window.addEventListener('message', listener);
  onScopeDispose(() => {
    clearTimeout(readyTimer);
    clearTimeout(sendTimer);
    if (typeof window !== 'undefined') window.removeEventListener('message', listener);
  });

  return { ready, fallback, invalid, start, select, sendDesign, handleMessage };
}
