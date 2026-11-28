import { getDb, type CountItemsOp, type OrderOp, type QueueEntry, type SentEntry } from '@/db';
import { toApiError } from '@/lib/errors';
import type { PresaleOrderPayload, PresaleOrderSummary } from '@/lib/types';
import { uuid } from '@/lib/uuid';

/**
 * Cola de sincronización persistida en IndexedDB.
 *
 * Semántica:
 * - Cada operación recibe un Idempotency-Key al crearse y lo conserva en todos los reintentos
 *   (también si el usuario la edita tras un error): el servidor nunca crea un pedido duplicado.
 * - Éxito → la operación sale de la cola y pasa al historial `sent`.
 * - Error de red, 5xx, 401, 408 o 429 → sigue `pending` y se detiene el ciclo (se reintenta luego).
 * - Error de negocio 4xx (p. ej. 409 ORDER_NOT_AVAILABLE, 403 PLAN_FEATURE_REQUIRED) → `failed`
 *   con el mensaje del servidor; el usuario puede editarla y reintentar.
 */

export type SendResult = SentEntry['result'];
export type Sender = (entry: QueueEntry) => Promise<SendResult>;

const SENT_KEEP = 100;

export async function enqueueOrder(payload: PresaleOrderPayload, summary: PresaleOrderSummary): Promise<QueueEntry> {
  const now = Date.now();
  const entry: QueueEntry = {
    kind: 'order',
    payload,
    summary,
    id: uuid(),
    idempotencyKey: uuid(),
    status: 'pending',
    attempts: 0,
    createdAt: now,
    updatedAt: now,
  };
  await (await getDb()).put('queue', entry);
  return entry;
}

/** Edita un pedido en cola (normalmente uno fallido). Conserva id e Idempotency-Key. */
export async function updateQueuedOrder(id: string, payload: PresaleOrderPayload, summary: PresaleOrderSummary): Promise<QueueEntry> {
  const db = await getDb();
  const prev = await db.get('queue', id);
  if (!prev || prev.kind !== 'order') throw new Error('Operación no encontrada');
  if (prev.status === 'sending') throw new Error('La operación se está enviando');
  const next: QueueEntry = {
    ...(prev as OrderOp & QueueEntry),
    payload,
    summary,
    status: 'pending',
    updatedAt: Date.now(),
    lastError: undefined,
    errorCode: undefined,
    errorMessages: undefined,
  };
  await db.put('queue', next);
  return next;
}

/** Encola cantidades contadas; fusiona con una operación pendiente del mismo conteo (última gana). */
export async function enqueueCountItems(countId: string, items: Array<{ variantId: string; counted: number }>, label: string): Promise<QueueEntry> {
  const db = await getDb();
  const tx = db.transaction('queue', 'readwrite');
  const all = await tx.store.getAll();
  const existing = all.find((e): e is CountItemsOp & QueueEntry => e.kind === 'countItems' && e.countId === countId && e.status === 'pending');
  const now = Date.now();
  let entry: QueueEntry;
  if (existing) {
    const merged = new Map(existing.payload.items.map((i) => [i.variantId, i.counted]));
    for (const i of items) merged.set(i.variantId, i.counted);
    entry = { ...existing, payload: { items: [...merged].map(([variantId, counted]) => ({ variantId, counted })) }, updatedAt: now };
  } else {
    entry = {
      kind: 'countItems',
      countId,
      payload: { items },
      summary: { label },
      id: uuid(),
      idempotencyKey: uuid(),
      status: 'pending',
      attempts: 0,
      createdAt: now,
      updatedAt: now,
    };
  }
  await tx.store.put(entry);
  await tx.done;
  return entry;
}

export async function listQueue(): Promise<QueueEntry[]> {
  return (await getDb()).getAllFromIndex('queue', 'byCreated');
}

export async function listSent(): Promise<SentEntry[]> {
  return (await (await getDb()).getAllFromIndex('sent', 'bySent')).reverse();
}

export async function getEntry(id: string) {
  return (await getDb()).get('queue', id);
}

export async function removeEntry(id: string) {
  await (await getDb()).delete('queue', id);
}

/** Vuelve a poner en pendiente una operación fallida (mismo Idempotency-Key). */
export async function retryEntry(id: string) {
  const db = await getDb();
  const e = await db.get('queue', id);
  if (!e || e.status === 'sending') return;
  await db.put('queue', { ...e, status: 'pending', updatedAt: Date.now() });
}

/** Al arrancar: lo que quedó "enviando" (app cerrada a mitad) vuelve a pendiente. */
export async function resetSending() {
  const db = await getDb();
  const tx = db.transaction('queue', 'readwrite');
  for (const e of await tx.store.getAll()) {
    if (e.status === 'sending') await tx.store.put({ ...e, status: 'pending' });
  }
  await tx.done;
}

/** Errores transitorios: la operación se reintenta más tarde sin marcarse como fallida. */
export function isTransient(status: number, code?: string): boolean {
  return status === 0 || code === 'NETWORK_ERROR' || status === 401 || status === 408 || status === 429 || status >= 500;
}

export interface ProcessReport {
  sent: number;
  failed: number;
  pending: number;
  stoppedByNetwork: boolean;
}

/** Procesa la cola en orden de creación. No llamar en paralelo (ver engine.ts: single-flight). */
export async function processQueue(send: Sender): Promise<ProcessReport> {
  const db = await getDb();
  const report: ProcessReport = { sent: 0, failed: 0, pending: 0, stoppedByNetwork: false };
  const entries = (await db.getAllFromIndex('queue', 'byCreated')).filter((e) => e.status === 'pending');
  for (let idx = 0; idx < entries.length; idx++) {
    const entry = entries[idx]!;
    const sending: QueueEntry = { ...entry, status: 'sending', attempts: entry.attempts + 1, updatedAt: Date.now() };
    await db.put('queue', sending);
    try {
      const result = await send(sending);
      const tx = db.transaction(['queue', 'sent'], 'readwrite');
      await tx.objectStore('queue').delete(entry.id);
      const { status: _s, attempts: _a, updatedAt: _u, lastError: _l, errorCode: _c, errorMessages: _m, ...rest } = sending;
      await tx.objectStore('sent').put({ ...rest, sentAt: Date.now(), result } as SentEntry);
      await tx.done;
      report.sent++;
    } catch (e) {
      const err = toApiError(e);
      if (isTransient(err.status, err.code)) {
        await db.put('queue', { ...sending, status: 'pending', lastError: err.messages.join('. '), errorCode: err.code });
        report.stoppedByNetwork = true;
        report.pending = entries.length - idx;
        break;
      }
      await db.put('queue', {
        ...sending,
        status: 'failed',
        lastError: err.messages.join('. '),
        errorCode: err.code,
        errorMessages: err.messages,
      });
      report.failed++;
    }
  }
  await pruneSent();
  return report;
}

async function pruneSent() {
  const db = await getDb();
  const all = await db.getAllFromIndex('sent', 'bySent');
  if (all.length <= SENT_KEEP) return;
  const tx = db.transaction('sent', 'readwrite');
  for (const e of all.slice(0, all.length - SENT_KEEP)) await tx.store.delete(e.id);
  await tx.done;
}
