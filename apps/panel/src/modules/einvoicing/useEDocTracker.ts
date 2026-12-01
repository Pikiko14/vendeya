import { onBeforeUnmount, shallowRef } from 'vue';
import { useRealtime } from '@/stores/realtime';
import { einvoicingApi, isPending, type EDocument } from './api';

/**
 * Sigue el estado de un documento mientras está en cola o enviado: escucha el evento en tiempo real
 * `einvoice.status` (si el backend lo emite) y además consulta el detalle con espera creciente.
 */
export function useEDocTracker(opts: { maxMs?: number } = {}) {
  const doc = shallowRef<EDocument | null>(null);
  const maxMs = opts.maxMs ?? 3 * 60_000;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let startedAt = 0;
  let delay = 1500;

  async function refresh() {
    if (!doc.value) return;
    try {
      doc.value = await einvoicingApi.get(doc.value.id, true);
    } catch {
      /* se reintenta en el siguiente ciclo */
    }
  }

  function schedule() {
    clearTimeout(timer);
    if (!doc.value || !isPending(doc.value.status) || Date.now() - startedAt > maxMs) return;
    timer = setTimeout(async () => {
      await refresh();
      delay = Math.min(delay * 1.5, 10_000);
      schedule();
    }, delay);
  }

  function track(d: EDocument) {
    doc.value = d;
    startedAt = Date.now();
    delay = 1500;
    schedule();
  }

  function stop() {
    clearTimeout(timer);
  }

  useRealtime('einvoice.status', async (p) => {
    if (doc.value && (p.documentId === doc.value.id || p.id === doc.value.id)) {
      await refresh();
      schedule();
    }
  });
  onBeforeUnmount(stop);

  return { doc, track, refresh, stop };
}
