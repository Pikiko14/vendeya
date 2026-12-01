import { getDb } from '@/db';
import { toApiError } from '@/lib/errors';
import { isTransient } from '@/sync/queue';
import type { PosMovementRecord, PosOpEntry, PosOpKind, PosSaleRecord, PosSessionRecord, PosSyncOpResult } from './types';

/**
 * Cola del punto de venta en IndexedDB (`posOps`, llave = `seq`).
 *
 * - Todo se guarda localmente ANTES de hablar con el servidor (venta, movimiento, apertura, cierre).
 * - Se envía en orden de `seq` a POST /pos/sync; el servidor es idempotente por `clientId`, así que
 *   reenviar un lote (p. ej. si se cortó la red tras enviarlo) nunca duplica nada.
 * - Error de red/5xx/401/429 → sigue pendiente; error de negocio por operación → `failed` con el
 *   mensaje y botón de reintentar. Lo sincronizado se conserva como historial hasta cerrar sesión.
 */

export type PosSyncSender = (ops: Array<{ seq: number; kind: PosOpKind; payload: Record<string, unknown> }>) => Promise<PosSyncOpResult[]>;

const BATCH = 25;
const SYNCED_KEEP = 500;

type NewOp = Omit<PosOpEntry, 'seq' | 'status' | 'attempts' | 'createdAt' | 'updatedAt'>;

function buildOp(seq: number, op: NewOp): PosOpEntry {
  const now = Date.now();
  return { ...op, seq, status: 'pending', attempts: 0, createdAt: now, updatedAt: now };
}

async function lastSeq(store: { openCursor: (q?: null, dir?: IDBCursorDirection) => Promise<{ key: unknown } | null> }): Promise<number> {
  const cur = await store.openCursor(null, 'prev');
  return cur ? Number(cur.key) : 0;
}

/** Encola una operación suelta (apertura de caja, cierre…). */
export async function enqueuePosOp(op: NewOp): Promise<PosOpEntry> {
  const db = await getDb();
  const tx = db.transaction('posOps', 'readwrite');
  const entry = buildOp((await lastSeq(tx.store)) + 1, op);
  await tx.store.put(entry);
  await tx.done;
  return entry;
}

/** Guarda la sesión abierta y su operación `openSession` en una sola transacción. */
export async function recordOpenSession(session: PosSessionRecord, op: NewOp): Promise<PosOpEntry> {
  const db = await getDb();
  const tx = db.transaction(['posOps', 'posSessions'], 'readwrite');
  const ops = tx.objectStore('posOps');
  const entry = buildOp((await lastSeq(ops)) + 1, op);
  await tx.objectStore('posSessions').put(session);
  await ops.put(entry);
  await tx.done;
  return entry;
}

/**
 * Registra una venta de forma atómica: incrementa el contador de la sesión, asigna el número
 * provisional (callback), guarda la venta y la encola. Si algo falla no queda nada a medias.
 */
export async function recordSale(
  sessionClientId: string,
  build: (counter: number, session: PosSessionRecord) => { sale: PosSaleRecord; op: NewOp },
): Promise<{ sale: PosSaleRecord; op: PosOpEntry; session: PosSessionRecord }> {
  const db = await getDb();
  const tx = db.transaction(['posOps', 'posSessions', 'posSales'], 'readwrite');
  const sessions = tx.objectStore('posSessions');
  const session = await sessions.get(sessionClientId);
  if (!session || session.status !== 'OPEN') {
    tx.abort();
    await tx.done.catch(() => undefined);
    throw new Error('La caja no está abierta');
  }
  const counter = session.saleCounter + 1;
  const { sale, op } = build(counter, session);
  const ops = tx.objectStore('posOps');
  const entry = buildOp((await lastSeq(ops)) + 1, op);
  const nextSession = { ...session, saleCounter: counter };
  await sessions.put(nextSession);
  await tx.objectStore('posSales').put(sale);
  await ops.put(entry);
  await tx.done;
  return { sale, op: entry, session: nextSession };
}

export async function recordMovement(movement: PosMovementRecord, op: NewOp): Promise<PosOpEntry> {
  const db = await getDb();
  const tx = db.transaction(['posOps', 'posMovements'], 'readwrite');
  const ops = tx.objectStore('posOps');
  const entry = buildOp((await lastSeq(ops)) + 1, op);
  await tx.objectStore('posMovements').put(movement);
  await ops.put(entry);
  await tx.done;
  return entry;
}

export async function listPosOps(): Promise<PosOpEntry[]> {
  return (await getDb()).getAll('posOps');
}

/** Al arrancar: lo que quedó "enviando" (app cerrada a mitad) vuelve a pendiente. */
export async function resetPosSending() {
  const db = await getDb();
  const tx = db.transaction('posOps', 'readwrite');
  for (const e of await tx.store.getAll()) if (e.status === 'sending') await tx.store.put({ ...e, status: 'pending' });
  await tx.done;
}

export async function retryPosOp(seq: number) {
  const db = await getDb();
  const e = await db.get('posOps', seq);
  if (!e || e.status !== 'failed') return;
  await db.put('posOps', { ...e, status: 'pending', updatedAt: Date.now() });
}

/** Reintenta TODO lo fallido (se reenvía en orden). */
export async function retryAllFailed() {
  const db = await getDb();
  const tx = db.transaction('posOps', 'readwrite');
  for (const e of await tx.store.getAll()) if (e.status === 'failed') await tx.store.put({ ...e, status: 'pending', updatedAt: Date.now() });
  await tx.done;
}

export interface PosSyncReport {
  sent: number;
  failed: number;
  stoppedByNetwork: boolean;
  error?: string;
}

function opErrorMessage(err: PosSyncOpResult['error']): { message: string; code?: string } {
  if (!err) return { message: 'Error al sincronizar' };
  if (typeof err === 'string') return { message: err };
  const m = Array.isArray(err.message) ? err.message.join('. ') : err.message;
  return { message: m || 'Error al sincronizar', code: err.code };
}

/**
 * Envía la cola en orden de `seq` por lotes. `onSynced` aplica el resultado a la entidad local
 * (número real de la venta, CUFE, resumen del cierre…). No llamar en paralelo (single-flight en el store).
 */
export async function processPosQueue(send: PosSyncSender, onSynced?: (op: PosOpEntry, result: unknown) => Promise<void>, onFailed?: (op: PosOpEntry, message: string) => Promise<void>): Promise<PosSyncReport> {
  const db = await getDb();
  const report: PosSyncReport = { sent: 0, failed: 0, stoppedByNetwork: false };
  const pending = (await db.getAll('posOps')).filter((e) => e.status === 'pending').sort((a, b) => a.seq - b.seq);
  for (let i = 0; i < pending.length; i += BATCH) {
    const chunk = pending.slice(i, i + BATCH).map((e) => ({ ...e, status: 'sending' as const, attempts: e.attempts + 1, updatedAt: Date.now() }));
    {
      const tx = db.transaction('posOps', 'readwrite');
      for (const e of chunk) await tx.store.put(e);
      await tx.done;
    }
    let results: PosSyncOpResult[];
    try {
      results = await send(chunk.map((e) => ({ seq: e.seq, kind: e.kind, payload: e.payload })));
    } catch (e) {
      const err = toApiError(e);
      const transient = isTransient(err.status, err.code);
      const tx = db.transaction('posOps', 'readwrite');
      for (const op of chunk) await tx.store.put({ ...op, status: transient ? 'pending' : 'failed', lastError: err.messages.join('. '), errorCode: err.code });
      await tx.done;
      report.error = err.messages.join('. ');
      if (transient) {
        report.stoppedByNetwork = true;
        break;
      }
      report.failed += chunk.length;
      continue;
    }
    const bySeq = new Map(results.map((r) => [r.seq, r]));
    for (const op of chunk) {
      const r = bySeq.get(op.seq);
      if (!r) {
        // El servidor no la procesó (p. ej. cortó el lote): vuelve a pendiente, mismo clientId.
        await db.put('posOps', { ...op, status: 'pending' });
        continue;
      }
      if (r.ok) {
        const done: PosOpEntry = { ...op, status: 'synced', syncedAt: Date.now(), result: r.result, lastError: undefined, errorCode: undefined };
        await db.put('posOps', done);
        report.sent++;
        if (onSynced) await onSynced(done, r.result);
      } else {
        const { message, code } = opErrorMessage(r.error);
        // Transitorio según el servidor (5xx, 429, PIN bloqueado…): queda pendiente con el mismo clientId.
        // "Omitida porque una anterior del turno falló" sí se marca: se reintenta junto con esa.
        const retryable = typeof r.error === 'object' && !!r.error?.retryable && code !== 'SKIPPED_PREVIOUS_FAILED';
        if (retryable) {
          await db.put('posOps', { ...op, status: 'pending', lastError: message, errorCode: code });
          report.stoppedByNetwork = true;
          continue;
        }
        const errorDetails = typeof r.error === 'object' ? r.error?.details : undefined;
        await db.put('posOps', { ...op, status: 'failed', lastError: message, errorCode: code, ...(errorDetails !== undefined ? { errorDetails } : {}) });
        report.failed++;
        if (onFailed) await onFailed(op, message);
      }
    }
  }
  await pruneSynced();
  return report;
}

async function pruneSynced() {
  const db = await getDb();
  const synced = (await db.getAllFromIndex('posOps', 'byStatus', 'synced')).sort((a, b) => a.seq - b.seq);
  if (synced.length <= SYNCED_KEEP) return;
  const tx = db.transaction('posOps', 'readwrite');
  for (const e of synced.slice(0, synced.length - SYNCED_KEEP)) await tx.store.delete(e.seq);
  await tx.done;
}
