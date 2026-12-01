import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { CachedProfile, Customer, LocationLite, PresaleOrderPayload, PresaleOrderSummary, PriceList, Product, StockCount } from '@/lib/types';
import type { PosCatalog, PosCustomer, PosMovementRecord, PosOpEntry, PosSaleRecord, PosSessionRecord } from '@/pos/types';

/**
 * IndexedDB de la app operativa. Contiene SOLO datos del comercio activo del usuario que inició
 * sesión (catálogo, clientes de la ruta, conteos y la cola de operaciones). Se borra completa al
 * cerrar sesión o si cambia el comercio/usuario. Nunca se guardan tokens aquí.
 */
export type QueueStatus = 'pending' | 'sending' | 'failed';

export interface OrderOp {
  kind: 'order';
  payload: PresaleOrderPayload;
  summary: PresaleOrderSummary;
}
export interface CountItemsOp {
  kind: 'countItems';
  countId: string;
  payload: { items: Array<{ variantId: string; counted: number }> };
  summary: { label: string };
}
export type QueueOp = OrderOp | CountItemsOp;

export type QueueEntry = QueueOp & {
  id: string;
  /** Generada UNA vez al crear la operación; se reutiliza en todos los reintentos. */
  idempotencyKey: string;
  status: QueueStatus;
  attempts: number;
  createdAt: number;
  updatedAt: number;
  lastError?: string;
  errorCode?: string;
  errorMessages?: string[];
};

export type SentEntry = QueueOp & {
  id: string;
  idempotencyKey: string;
  createdAt: number;
  sentAt: number;
  result?: { orderId?: string; number?: number; total?: number; status?: string };
};

export interface OpsDB extends DBSchema {
  meta: { key: string; value: unknown };
  products: { key: string; value: Product };
  priceLists: { key: string; value: PriceList };
  customers: { key: string; value: Customer };
  locations: { key: string; value: LocationLite };
  counts: { key: string; value: StockCount };
  queue: { key: string; value: QueueEntry; indexes: { byCreated: number } };
  sent: { key: string; value: SentEntry; indexes: { bySent: number } };
  // ── Punto de venta (v2) ──
  /** Cola POS ordenada por `seq` (se envía en ese orden a POST /pos/sync). */
  posOps: { key: number; value: PosOpEntry; indexes: { byStatus: string } };
  posSessions: { key: string; value: PosSessionRecord };
  posSales: { key: string; value: PosSaleRecord; indexes: { bySession: string } };
  posMovements: { key: string; value: PosMovementRecord; indexes: { bySession: string } };
  posCatalog: { key: string; value: PosCatalog };
  posCustomers: { key: string; value: PosCustomer };
  /** Identidad de la instalación (deviceId). NO se borra al cerrar sesión: no es un secreto. */
  device: { key: string; value: string };
}

export const DB_NAME = 'vendeya-ops';
export const POS_STORES = ['posOps', 'posSessions', 'posSales', 'posMovements', 'posCatalog', 'posCustomers'] as const;
const STORES = ['meta', 'products', 'priceLists', 'customers', 'locations', 'counts', 'queue', 'sent', ...POS_STORES] as const;

let dbp: Promise<IDBPDatabase<OpsDB>> | null = null;

export function getDb(): Promise<IDBPDatabase<OpsDB>> {
  if (!dbp) {
    dbp = openDB<OpsDB>(DB_NAME, 2, {
      upgrade(db, oldVersion) {
        if (oldVersion < 1) {
          db.createObjectStore('meta');
          db.createObjectStore('products', { keyPath: 'id' });
          db.createObjectStore('priceLists', { keyPath: 'id' });
          db.createObjectStore('customers', { keyPath: 'id' });
          db.createObjectStore('locations', { keyPath: 'id' });
          db.createObjectStore('counts', { keyPath: 'id' });
          db.createObjectStore('queue', { keyPath: 'id' }).createIndex('byCreated', 'createdAt');
          db.createObjectStore('sent', { keyPath: 'id' }).createIndex('bySent', 'sentAt');
        }
        if (oldVersion < 2) {
          db.createObjectStore('posOps', { keyPath: 'seq' }).createIndex('byStatus', 'status');
          db.createObjectStore('posSessions', { keyPath: 'clientId' });
          db.createObjectStore('posSales', { keyPath: 'clientId' }).createIndex('bySession', 'sessionClientId');
          db.createObjectStore('posMovements', { keyPath: 'clientId' }).createIndex('bySession', 'sessionClientId');
          db.createObjectStore('posCatalog', { keyPath: 'locationId' });
          db.createObjectStore('posCustomers', { keyPath: 'id' });
          db.createObjectStore('device');
        }
      },
      // Otra pestaña con una versión vieja abierta: se cierra para no bloquear la actualización.
      blocking() {
        void dbp?.then((d) => d.close());
        dbp = null;
      },
    });
  }
  return dbp;
}

/** Solo para pruebas: cierra y olvida la conexión. */
export async function resetDbConnection() {
  if (dbp) (await dbp).close();
  dbp = null;
}

export async function getMeta<T>(key: string): Promise<T | undefined> {
  return (await (await getDb()).get('meta', key)) as T | undefined;
}

export async function setMeta(key: string, value: unknown) {
  await (await getDb()).put('meta', value, key);
}

/** Borra todos los datos de negocio (logout o cambio de comercio), incluidos los del POS. */
export async function clearAll() {
  const db = await getDb();
  const tx = db.transaction(STORES, 'readwrite');
  await Promise.all([...STORES.map((s) => tx.objectStore(s).clear()), tx.done]);
}

/** Reemplaza todo el contenido de un store en una sola transacción. */
export async function replaceAll<S extends 'products' | 'priceLists' | 'customers' | 'locations'>(store: S, rows: OpsDB[S]['value'][]) {
  const db = await getDb();
  const tx = db.transaction(store, 'readwrite');
  await tx.store.clear();
  for (const r of rows) await tx.store.put(r as never);
  await tx.done;
}

export const META = {
  profile: 'profile',
  catalogAt: 'catalogSyncedAt',
  customersAt: 'customersSyncedAt',
  lastSyncAt: 'lastSyncAt',
} as const;

export type { CachedProfile };
