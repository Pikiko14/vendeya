import { http } from '@/lib/api';
import { toApiError } from '@/lib/errors';
import type { PosCatalogResponse, PosCloseResult, PosRegister, PosSaleResult, PosServerSession, PosSyncOpResult } from './types';
import type { PosSyncSender } from './queue';

/** Llamadas al API del POS (`/api/pos`). Dinero en pesos enteros. */
export const posApi = {
  registers: () => http.get<PosRegister[] | { items: PosRegister[] }>('/pos/registers').then((r) => (Array.isArray(r) ? r : r.items)),
  catalog: (locationId: string) => http.get<PosCatalogResponse>('/pos/catalog', { params: { locationId }, timeout: 60_000 }),
  /** Turno abierto de este usuario en este dispositivo; 404 NO_OPEN_SESSION → null. */
  currentSession: (deviceId: string) =>
    http
      .get<PosServerSession | null | ''>('/pos/sessions/current', { params: { deviceId } })
      .then((r) => (r ? r : null))
      .catch((e) => {
        if (toApiError(e).status === 404) return null;
        throw e;
      }),
  zReport: (sessionId: string) => http.get<{ url: string }>(`/pos/sessions/${sessionId}/z-report`),
  sync: (deviceId: string, ops: Parameters<PosSyncSender>[0]) =>
    http.post<PosSyncOpResult[] | { results: PosSyncOpResult[] }>('/pos/sync', { deviceId, ops }, { timeout: 45_000 }).then((r) => (Array.isArray(r) ? r : r.results)),
  /** Venta en línea (inmediata): el servidor valida precios y emite el documento al instante. */
  createSale: (payload: Record<string, unknown>) => http.post<PosSaleResult>('/pos/sales', payload, { timeout: 30_000 }),
  approve: (body: { userEmail: string; pin: string; action: 'discount' | 'void'; amount: number; saleClientId?: string }) => http.post<{ token: string }>('/pos/supervisor/approve', body),
  voidSale: (saleId: string, body: { reason: string; supervisorApproval: string }) => http.post<unknown>(`/pos/sales/${saleId}/void`, body),
  receipt: (saleId: string) => http.get<PosSaleResult['receipt'] & { document?: PosSaleResult['document'] }>(`/pos/sales/${saleId}/receipt`),
  send: (saleId: string, body: { email?: string; chat?: boolean }) => http.post<unknown>(`/pos/sales/${saleId}/send`, body),
  /** Foto del soporte de un movimiento de caja (opcional, solo en línea). Devuelve la llave del archivo. */
  uploadReceipt: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return http.post<{ key: string }>('/pos/uploads', fd, { timeout: 60_000 });
  },
  /** Búsqueda liviana de clientes del POS (también para el cajero). */
  searchCustomers: (q: string) =>
    http.get<Array<{ id: string; name: string; phone?: string | null; email?: string | null; document?: string | null; hasFiscalData?: boolean }>>('/pos/customers', { params: { q } }),
  customers: (page: number, pageSize: number) =>
    http.get<{ items: Array<{ id: string; name: string; phone?: string | null; document?: string | null; email?: string | null }>; pages: number }>('/customers', { params: { page, pageSize } }),
  /** Alta rápida: primero el endpoint del POS (cajero) y, si no existe, el de clientes. */
  createCustomer: async (body: { name: string; phone: string; document?: string; email?: string }) => {
    type C = { id: string; name: string; phone?: string | null; document?: string | null; email?: string | null; hasFiscalData?: boolean };
    try {
      return await http.post<C>('/pos/customers', body);
    } catch (e) {
      const st = toApiError(e).status;
      if (st !== 404 && st !== 405) throw e;
      return http.post<C>('/customers', body);
    }
  },
};

export type { PosCloseResult };
