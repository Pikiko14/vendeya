import { PREVIEW_QUERY, type PreviewSelection } from '@vendeya/shared';

/**
 * Vista previa en vivo del editor visual del panel.
 *
 * Solo se activa con `?vy_preview=1` DENTRO de un iframe. Protocolo (packages/shared/src/preview.ts):
 *  - catálogo → panel: {source:'vendeya-store', type:'ready'} al hidratar; 'select' al hacer clic;
 *    'invalid' si el borrador no pasa el esquema (se conserva el último válido) o si su CSS
 *    personalizado no pasa el saneador (no se inyecta nada).
 *  - panel → catálogo: 'design' (borrador + URLs firmadas), 'select' (resaltar), 'scrollTo'.
 * Seguridad: se aceptan mensajes SOLO de window.parent y de un origen en la lista blanca
 * (runtimeConfig.public.panelOrigins; por defecto el propio origen), validados con Zod. El
 * borrador vive en memoria (usePreviewState) y nunca se guarda. Los clics no navegan, no agregan
 * al carrito ni envían formularios: solo seleccionan.
 */
export default defineNuxtPlugin({
  name: 'vy:preview',
  setup() {
    const router = useRouter();
    if (router.currentRoute.value.query[PREVIEW_QUERY] !== '1' || window.parent === window) return;

    const config = useRuntimeConfig();
    const allowed = parseOrigins(String(config.public.panelOrigins ?? ''), window.location.origin);
    const state = usePreviewState();
    let panelOrigin: string | null = null;

    /** Destino de los mensajes: el origen del panel ya confirmado o, al inicio, el del documento padre si está permitido. */
    const targets = (): string[] => {
      if (panelOrigin) return [panelOrigin];
      const ancestors = (window.location as Location & { ancestorOrigins?: DOMStringList }).ancestorOrigins;
      let parent: string | null = ancestors && ancestors.length ? ancestors[0]! : null;
      if (!parent && document.referrer) {
        try {
          parent = new URL(document.referrer).origin;
        } catch {
          parent = null;
        }
      }
      return parent && allowed.includes(parent) ? [parent] : allowed;
    };
    const post = (m: StoreMessageBody) => {
      const msg = storeMessage(m);
      for (const t of targets()) {
        try {
          window.parent.postMessage(msg, t);
        } catch {
          /* origen del padre distinto: el navegador descarta el mensaje */
        }
      }
    };

    // ── Resaltado del elemento seleccionado ──
    const escapeCss = (s: string) => (typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(s) : s.replace(/[^a-zA-Z0-9@._-]/g, ''));
    const find = (sel: PreviewSelection): Element | null => {
      const esc = escapeCss;
      const attempts: PreviewSelection[] = [sel];
      if (sel.item !== undefined && sel.field) attempts.push({ sectionId: sel.sectionId, item: sel.item }, { sectionId: sel.sectionId, field: sel.field });
      if (sel.item !== undefined || sel.field) attempts.push({ sectionId: sel.sectionId });
      for (const a of attempts) {
        const el = document.querySelector(selectionSelector(a, esc));
        if (el) return el;
      }
      return null;
    };
    const paint = () => {
      document.querySelectorAll('[data-vy-selected]').forEach((el) => el.removeAttribute('data-vy-selected'));
      const sel = state.value.selected;
      if (sel) find(sel)?.setAttribute('data-vy-selected', '');
    };
    watch(() => [state.value.selected, state.value.design], () => nextTick(() => requestAnimationFrame(paint)), { deep: false });

    // ── CSS personalizado del borrador: se re-sanea aquí (el saneador se carga solo en la vista previa) ──
    let cssSeq = 0;
    let lastCssSource: string | null = null;
    const applyCustomCss = async (design: NonNullable<typeof state.value.design>) => {
      const source = previewCssSource(design);
      if (source === lastCssSource) return;
      lastCssSource = source;
      const seq = ++cssSeq;
      let css = '';
      let error: string | null = null;
      if (source.trim()) {
        try {
          const mod = await import('~/utils/custom-css');
          ({ css, error } = mod.resolveCustomCss(source, config.public.assetsOrigin));
        } catch {
          error = 'No se pudo validar el CSS personalizado';
        }
      }
      if (seq !== cssSeq) return; // llegó un borrador más nuevo
      // Si falla el saneado no se inyecta nada y se avisa al editor con el primer error.
      state.value = { ...state.value, customCss: error ? '' : css };
      if (error) post({ type: 'invalid', message: error });
    };

    // ── Mensajes del panel ──
    window.addEventListener('message', (event: MessageEvent) => {
      if (event.source !== window.parent) return;
      const action = handlePanelMessage({ origin: event.origin, data: event.data }, allowed);
      if (!action) return;
      panelOrigin = event.origin;
      switch (action.kind) {
        case 'design':
          state.value = { ...state.value, design: action.design, media: action.media };
          void applyCustomCss(action.design);
          break;
        case 'invalid':
          post({ type: 'invalid', message: action.message });
          break;
        case 'select':
          state.value = { ...state.value, selected: action.selected };
          if (action.selected) nextTick(() => find(action.selected!)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
          break;
        case 'scrollTo': {
          document.querySelector(selectionSelector({ sectionId: action.sectionId }, escapeCss))?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          break;
        }
      }
    });

    // ── Clics: seleccionar en lugar de navegar / comprar ──
    document.addEventListener(
      'click',
      (e) => {
        const target = e.target instanceof Element ? e.target : null;
        if (!target) return;
        e.preventDefault();
        e.stopPropagation();
        const selected = selectionFromElement(target);
        if (!selected) return;
        state.value = { ...state.value, selected };
        post({ type: 'select', selected });
      },
      true,
    );
    document.addEventListener('submit', (e) => {
      e.preventDefault();
      e.stopPropagation();
    }, true);

    onNuxtReady(() => post({ type: 'ready' }));
  },
});
