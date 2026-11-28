import type { QueueEntry } from '@/db';
import { http } from '@/lib/api';
import type { SendResult } from './queue';

interface CreatedOrder {
  id: string;
  number: number;
  total: number;
  status: string;
}

/** Envía una operación de la cola al API. El Idempotency-Key es el guardado en la operación. */
export async function sendEntry(entry: QueueEntry): Promise<SendResult> {
  if (entry.kind === 'order') {
    const o = await http.post<CreatedOrder>('/orders', entry.payload, { headers: { 'Idempotency-Key': entry.idempotencyKey } });
    return { orderId: o.id, number: o.number, total: o.total, status: o.status };
  }
  // PUT es idempotente por naturaleza (fija la cantidad contada; no suma).
  await http.put(`/inventory/counts/${entry.countId}/items`, entry.payload);
  return {};
}
