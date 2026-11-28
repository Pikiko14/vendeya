import { defineStore } from 'pinia';
import { computed, ref, shallowRef, watch } from 'vue';
import { getMeta, META, setMeta, type QueueEntry, type SentEntry } from '@/db';
import { emitBackOnline, isOnline, onBackOnline } from '@/lib/network';
import type { PresaleOrderPayload, PresaleOrderSummary } from '@/lib/types';
import * as queue from '@/sync/queue';
import { sendEntry } from '@/sync/sender';
import { toast } from './toast';
import { onDataCleared, useAuthStore } from './auth';
import { useDataStore } from './data';

const INTERVAL_MS = 60_000;
const DATA_MAX_AGE_MS = 10 * 60_000;

/**
 * Orquesta la sincronización: cola de operaciones + refresco de datos.
 * Dispara al recuperar la conexión, cada 60 s con conexión y con el botón "Sincronizar".
 */
export const useSyncStore = defineStore('sync', () => {
  const entries = shallowRef<QueueEntry[]>([]);
  const sent = shallowRef<SentEntry[]>([]);
  const syncing = ref(false);
  const lastSyncAt = ref<number | null>(null);
  let inflight: Promise<void> | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let debounce: ReturnType<typeof setTimeout> | null = null;

  const pending = computed(() => entries.value.filter((e) => e.status === 'pending' || e.status === 'sending'));
  const failed = computed(() => entries.value.filter((e) => e.status === 'failed'));

  onDataCleared.add(() => {
    entries.value = [];
    sent.value = [];
    lastSyncAt.value = null;
  });

  async function reload() {
    entries.value = await queue.listQueue();
    sent.value = await queue.listSent();
  }

  async function init() {
    await queue.resetSending();
    lastSyncAt.value = (await getMeta<number>(META.lastSyncAt)) ?? null;
    await reload();
    if (!timer) {
      timer = setInterval(() => {
        if (isOnline.value) void sync();
      }, INTERVAL_MS);
    }
    onBackOnline(() => void sync({ notify: true }));
  }

  /** Single-flight: llamadas concurrentes comparten la misma ejecución. */
  function sync(opts: { notify?: boolean; forceData?: boolean } = {}): Promise<void> {
    if (!inflight) {
      inflight = run(opts).finally(() => {
        inflight = null;
      });
    }
    return inflight;
  }

  async function run({ notify = false, forceData = false }: { notify?: boolean; forceData?: boolean }) {
    if (!isOnline.value) {
      if (notify) toast.warning('Sin conexión', 'Los cambios quedan guardados y se enviarán al volver la señal.');
      return;
    }
    const auth = useAuthStore();
    const data = useDataStore();
    syncing.value = true;
    try {
      if (!auth.isAuthenticated && !(await auth.resume())) return;
      await reload();
      const hadPending = pending.value.length;
      const report = await queue.processQueue(sendEntry);
      await reload();
      if (!report.stoppedByNetwork) {
        lastSyncAt.value = Date.now();
        await setMeta(META.lastSyncAt, lastSyncAt.value);
      }
      if (report.sent && (notify || hadPending)) toast.success(report.sent === 1 ? '1 operación sincronizada' : `${report.sent} operaciones sincronizadas`);
      if (report.failed) toast.error('Hay operaciones con error', 'Revisa la cola para corregirlas y reintentar.');
      if (forceData || !data.dataAt || Date.now() - data.dataAt > DATA_MAX_AGE_MS) await data.refreshAll();
    } finally {
      syncing.value = false;
    }
  }

  async function addOrder(payload: PresaleOrderPayload, summary: PresaleOrderSummary, editingId?: string) {
    const e = editingId ? await queue.updateQueuedOrder(editingId, payload, summary) : await queue.enqueueOrder(payload, summary);
    await reload();
    if (isOnline.value) void sync();
    return e;
  }

  async function addCountItems(countId: string, items: Array<{ variantId: string; counted: number }>, label: string) {
    const e = await queue.enqueueCountItems(countId, items, label);
    await reload();
    // Agrupa toques seguidos en un solo envío.
    if (debounce) clearTimeout(debounce);
    debounce = setTimeout(() => {
      if (isOnline.value) void sync();
    }, 1500);
    return e;
  }

  async function retry(id: string) {
    await queue.retryEntry(id);
    await reload();
    await sync({ notify: true });
  }

  async function remove(id: string) {
    await queue.removeEntry(id);
    await reload();
  }

  return { entries, sent, pending, failed, syncing, lastSyncAt, init, reload, sync, addOrder, addCountItems, retry, remove };
});

/** Detecta la transición sin conexión → con conexión (real o simulada) y avisa a los suscriptores. */
export function watchConnectivity() {
  watch(isOnline, (now, before) => {
    if (now && !before) emitBackOnline();
  });
}
