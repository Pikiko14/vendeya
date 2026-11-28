import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearAll, getDb, type QueueEntry } from '@/db';
import { ApiError } from '@/lib/errors';
import type { PresaleOrderPayload, PresaleOrderSummary } from '@/lib/types';
import { enqueueCountItems, enqueueOrder, listQueue, listSent, processQueue, resetSending, retryEntry, updateQueuedOrder } from './queue';

const payload: PresaleOrderPayload = {
  items: [{ variantId: '11111111-1111-4111-8111-111111111111', quantity: 2 }],
  customerId: '22222222-2222-4222-8222-222222222222',
  delivery: { type: 'PICKUP' },
  channel: 'PRESALE',
};
const summary: PresaleOrderSummary = { customerName: 'Tienda Doña Rosa', lines: [], estimatedTotal: 6400 };

const netError = () => new ApiError({ statusCode: 0, code: 'NETWORK_ERROR', message: 'Sin conexión' });

beforeEach(async () => {
  await clearAll();
});

describe('cola de sincronización', () => {
  it('encola un pedido pendiente con Idempotency-Key UUID', async () => {
    const e = await enqueueOrder(payload, summary);
    expect(e.status).toBe('pending');
    expect(e.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
    expect(await listQueue()).toHaveLength(1);
  });

  it('reintenta con el MISMO Idempotency-Key tras errores de red', async () => {
    const e = await enqueueOrder(payload, summary);
    const keys: string[] = [];
    const send = vi.fn(async (entry: QueueEntry) => {
      keys.push(entry.idempotencyKey);
      if (keys.length < 3) throw netError();
      return { orderId: 'o1', number: 101, total: 6400 };
    });
    const r1 = await processQueue(send);
    expect(r1.stoppedByNetwork).toBe(true);
    expect((await listQueue())[0]).toMatchObject({ status: 'pending', attempts: 1 });
    await processQueue(send);
    await processQueue(send);
    expect(keys).toEqual([e.idempotencyKey, e.idempotencyKey, e.idempotencyKey]);
    expect(await listQueue()).toHaveLength(0);
  });

  it('el éxito saca la operación de la cola y la guarda en enviados', async () => {
    await enqueueOrder(payload, summary);
    const r = await processQueue(async () => ({ orderId: 'o1', number: 7, total: 6400 }));
    expect(r.sent).toBe(1);
    expect(await listQueue()).toEqual([]);
    const sent = await listSent();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.result).toMatchObject({ number: 7 });
  });

  it('un 409 ORDER_NOT_AVAILABLE marca la operación como fallida y sigue con las demás', async () => {
    const bad = await enqueueOrder(payload, summary);
    await enqueueOrder({ ...payload, notes: 'segunda' }, summary);
    const send = vi.fn(async (entry: QueueEntry) => {
      if (entry.id === bad.id) throw new ApiError({ statusCode: 409, code: 'ORDER_NOT_AVAILABLE', message: ['Arroz Diana 500 g: no hay suficientes unidades'] });
      return { orderId: 'o2' };
    });
    const r = await processQueue(send);
    expect(r).toMatchObject({ sent: 1, failed: 1 });
    const q = await listQueue();
    expect(q).toHaveLength(1);
    expect(q[0]).toMatchObject({ id: bad.id, status: 'failed', errorCode: 'ORDER_NOT_AVAILABLE', errorMessages: ['Arroz Diana 500 g: no hay suficientes unidades'] });
    // Las fallidas no se reenvían solas.
    send.mockClear();
    await processQueue(send);
    expect(send).not.toHaveBeenCalled();
  });

  it('editar y reintentar una fallida conserva el Idempotency-Key', async () => {
    const e = await enqueueOrder(payload, summary);
    await processQueue(async () => {
      throw new ApiError({ statusCode: 409, code: 'ORDER_NOT_AVAILABLE', message: ['sin stock'] });
    });
    const edited = await updateQueuedOrder(e.id, { ...payload, items: [{ ...payload.items[0]!, quantity: 1 }] }, summary);
    expect(edited).toMatchObject({ status: 'pending', idempotencyKey: e.idempotencyKey });
    expect(edited.errorCode).toBeUndefined();
    let usedKey = '';
    await processQueue(async (entry) => {
      usedKey = entry.idempotencyKey;
      return {};
    });
    expect(usedKey).toBe(e.idempotencyKey);
  });

  it('retryEntry vuelve a pendiente sin cambiar la clave', async () => {
    const e = await enqueueOrder(payload, summary);
    await processQueue(async () => {
      throw new ApiError({ statusCode: 403, code: 'PLAN_FEATURE_REQUIRED', message: 'Requiere plan Distribuidor' });
    });
    expect((await listQueue())[0]!.status).toBe('failed');
    await retryEntry(e.id);
    expect((await listQueue())[0]).toMatchObject({ status: 'pending', idempotencyKey: e.idempotencyKey });
  });

  it('5xx y 401 se tratan como transitorios (no fallan la operación)', async () => {
    await enqueueOrder(payload, summary);
    await processQueue(async () => {
      throw new ApiError({ statusCode: 503, code: 'ERROR', message: 'caído' });
    });
    expect((await listQueue())[0]!.status).toBe('pending');
    await processQueue(async () => {
      throw new ApiError({ statusCode: 401, code: 'UNAUTHORIZED', message: 'token' });
    });
    expect((await listQueue())[0]!.status).toBe('pending');
  });

  it('resetSending recupera operaciones que quedaron enviando', async () => {
    const e = await enqueueOrder(payload, summary);
    const db = await getDb();
    await db.put('queue', { ...e, status: 'sending' });
    await resetSending();
    expect((await listQueue())[0]!.status).toBe('pending');
  });

  it('las cantidades de un conteo se fusionan en una sola operación pendiente', async () => {
    await enqueueCountItems('c1', [{ variantId: 'a', counted: 3 }], 'Conteo');
    await enqueueCountItems('c1', [{ variantId: 'a', counted: 5 }, { variantId: 'b', counted: 1 }], 'Conteo');
    const q = await listQueue();
    expect(q).toHaveLength(1);
    expect(q[0]!.kind === 'countItems' && q[0]!.payload.items).toEqual([
      { variantId: 'a', counted: 5 },
      { variantId: 'b', counted: 1 },
    ]);
  });
});
