import {
  cashMovementSchema,
  cashSessionCloseSchema,
  cashSessionOpenSchema,
  countCash,
  POS_CASH_DIFF_SUPERVISOR_THRESHOLD,
  posSaleSchema,
  settlePayments,
  type CashMovementType,
  type DenominationCount,
  type PosPaymentInput,
  type PosPaymentMethod,
} from '@vendeya/shared';
import { defineStore } from 'pinia';
import { computed, ref, shallowRef } from 'vue';
import { getDb, getMeta, setMeta } from '@/db';
import { errorMessage, toApiError } from '@/lib/errors';
import { isTransient } from '@/sync/queue';
import { isOnline, onBackOnline } from '@/lib/network';
import { normalize } from '@/lib/text';
import { uuid } from '@/lib/uuid';
import { posApi, type PosVoidResult } from '@/pos/api';
import { applyStockDelta, baseQtyByVariant, checkStock, PosStockError, setAvailable, type InsufficientStockDetails } from '@/pos/stock';
import { mergeShiftSales, receiptToRecord, type ServerShiftItem, type ShiftItem } from '@/pos/shift';
import { isCloseApprovalError } from '@/pos/close';
import { BAGS_DEVICE_KEY, bagRateFor, bagsCounterVisible, cartTotals, clampBags, closeSummary, computeExpected, provisionalNumber, registerShortCode, taxSummary } from '@/pos/logic';
import { enqueuePosOp, listPosOps, processPosQueue, recordMovement, recordOpenSession, recordSale, resetPosSending, retryAllFailed, retryPosOp, type PosSyncSender } from '@/pos/queue';
import type {
  CartLine,
  PosCatalog,
  PosCloseResult,
  PosCustomer,
  PosMovementRecord,
  PosOpEntry,
  PosRegister,
  PosSaleRecord,
  PosSaleResult,
  PosSessionRecord,
} from '@/pos/types';
import { onDataCleared, useAuthStore } from './auth';
import { toast } from './toast';

const DEVICE_KEY = 'deviceId';
const REGISTERS_KEY = 'pos:registers';
const CUSTOMERS_AT_KEY = 'pos:customersAt';
const SYNC_EVERY_MS = 20_000;
const CATALOG_EVERY_MS = 5 * 60_000;

/** Roles que venden en el POS (los mismos SELL_ROLES del API). */
export const POS_ROLES = ['OWNER', 'ADMIN', 'SELLER', 'CASHIER'] as const;

/** Identificador estable de esta instalación (UUID en IndexedDB; sobrevive al cierre de sesión). */
export async function getDeviceId(): Promise<string> {
  const db = await getDb();
  const existing = await db.get('device', DEVICE_KEY);
  if (existing) return existing;
  const id = uuid();
  await db.put('device', id, DEVICE_KEY);
  return id;
}

/** Copia plana para IndexedDB: el clonado estructurado falla con los proxies reactivos de Vue. */
function plain<T>(x: T): T {
  return JSON.parse(JSON.stringify(x)) as T;
}

let syncSender: PosSyncSender | null = null;
/** Solo pruebas: reemplaza el envío a POST /pos/sync. */
export function setPosSyncSender(s: PosSyncSender | null) {
  syncSender = s;
}

export interface CheckoutInput {
  lines: CartLine[];
  globalDiscount: number;
  payments: PosPaymentInput[];
  customer: PosCustomer | null;
  document: 'NONE' | 'POS' | 'INVOICE';
  supervisorApproval?: string;
  /** Bolsas plásticas entregadas (opcional; no cambia el total, el API separa el impuesto al contabilizar). */
  plasticBags?: number;
}

function readBagsPref(): boolean {
  try {
    return localStorage.getItem(BAGS_DEVICE_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * Estado del punto de venta. Fuente de verdad: IndexedDB (sesión, ventas, movimientos, cola,
 * catálogo). La UI siempre trabaja con lo local; la sincronización corre en segundo plano.
 */
export const usePosStore = defineStore('pos', () => {
  const deviceId = ref<string>('');
  const ready = ref(false);
  const registers = shallowRef<PosRegister[]>([]);
  const session = ref<PosSessionRecord | null>(null);
  const catalog = shallowRef<PosCatalog | null>(null);
  const customers = shallowRef<PosCustomer[]>([]);
  const sales = shallowRef<PosSaleRecord[]>([]);
  const movements = shallowRef<PosMovementRecord[]>([]);
  const ops = shallowRef<PosOpEntry[]>([]);
  const syncing = ref(false);
  const lastSyncAt = ref<number | null>(null);
  const lastSyncError = ref<string | null>(null);
  const catalogLoading = ref(false);
  const catalogError = ref<string | null>(null);
  const lastClosed = ref<PosSessionRecord | null>(null);
  let inflight: Promise<void> | null = null;
  let syncTimer: ReturnType<typeof setInterval> | null = null;
  let catalogTimer: ReturnType<typeof setInterval> | null = null;
  let offBackOnline: (() => void) | null = null;

  const pendingOps = computed(() => ops.value.filter((o) => o.status === 'pending' || o.status === 'sending'));
  const failedOps = computed(() => ops.value.filter((o) => o.status === 'failed'));
  const unsyncedCount = computed(() => pendingOps.value.length + failedOps.value.length);
  const settings = computed(() => ({
    discountSupervisorPct: 10,
    defaultDocument: 'POS' as const,
    einvoicingReady: false,
    receiptFooter: null as string | null,
    ...(catalog.value?.settings ?? {}),
    allowOversell: !!catalog.value?.settings?.allowOversell,
    cashDiffSupervisorThreshold: catalog.value?.settings?.cashDiffSupervisorThreshold ?? POS_CASH_DIFF_SUPERVISOR_THRESHOLD,
  }));
  const stockRules = computed(() => ({ allowOversell: settings.value.allowOversell }));
  /** Contador «Bolsas»: lo decide el comercio (catálogo) o, si el catálogo no trae el dato, este dispositivo. */
  const bagsDevicePref = ref(readBagsPref());
  const bagsFlagFromServer = computed(() => (typeof catalog.value?.settings?.plasticBagsEnabled === 'boolean' ? catalog.value.settings.plasticBagsEnabled : null));
  const bagsEnabled = computed(() => bagsCounterVisible(catalog.value?.settings, bagsDevicePref.value));
  const bagRate = computed(() => bagRateFor(catalog.value?.settings, new Date().toISOString().slice(0, 10)));
  function setBagsDevicePref(on: boolean) {
    bagsDevicePref.value = on;
    try {
      localStorage.setItem(BAGS_DEVICE_KEY, on ? '1' : '0');
    } catch {
      /* sin almacenamiento */
    }
  }
  const expected = computed(() => computeExpected(session.value?.openingFloat ?? 0, sales.value, movements.value));
  const sessionUnsynced = computed(() => (session.value ? ops.value.filter((o) => o.sessionClientId === session.value!.clientId && o.status !== 'synced').length : 0));

  function reset() {
    registers.value = [];
    session.value = null;
    catalog.value = null;
    customers.value = [];
    sales.value = [];
    movements.value = [];
    ops.value = [];
    lastSyncAt.value = null;
    lastSyncError.value = null;
    lastClosed.value = null;
    catalogError.value = null;
    ready.value = false;
  }
  onDataCleared.add(() => {
    reset();
    stopTimers();
  });

  function stopTimers() {
    if (syncTimer) clearInterval(syncTimer);
    if (catalogTimer) clearInterval(catalogTimer);
    syncTimer = catalogTimer = null;
    offBackOnline?.();
    offBackOnline = null;
  }

  async function reloadOps() {
    ops.value = (await listPosOps()).sort((a, b) => a.seq - b.seq);
  }

  async function loadSessionData(s: PosSessionRecord | null) {
    const db = await getDb();
    if (!s) {
      sales.value = [];
      movements.value = [];
      return;
    }
    sales.value = (await db.getAllFromIndex('posSales', 'bySession', s.clientId)).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    movements.value = (await db.getAllFromIndex('posMovements', 'bySession', s.clientId)).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    catalog.value = (await db.get('posCatalog', s.locationId)) ?? null;
  }

  /** Arranque (idempotente): datos locales, timers y sesión abierta del servidor si aplica. */
  let initPromise: Promise<void> | null = null;
  function init(): Promise<void> {
    if (ready.value) return Promise.resolve();
    if (!initPromise) initPromise = doInit().finally(() => (initPromise = null));
    return initPromise;
  }

  async function doInit() {
    deviceId.value = await getDeviceId();
    await resetPosSending();
    const db = await getDb();
    registers.value = (await getMeta<PosRegister[]>(REGISTERS_KEY)) ?? [];
    customers.value = (await db.getAll('posCustomers')).sort((a, b) => a.name.localeCompare(b.name, 'es'));
    const all = await db.getAll('posSessions');
    const open = all.filter((s) => s.status === 'OPEN').sort((a, b) => b.openedAt.localeCompare(a.openedAt))[0] ?? null;
    session.value = open;
    lastClosed.value = open ? null : (all.filter((s) => s.status === 'CLOSED').sort((a, b) => (b.closedAt ?? '').localeCompare(a.closedAt ?? ''))[0] ?? null);
    await loadSessionData(open);
    await reloadOps();
    ready.value = true;
    if (!syncTimer) {
      syncTimer = setInterval(() => {
        if (isOnline.value && (pendingOps.value.length || failedOps.value.some((o) => o.errorCode === 'NETWORK_ERROR'))) void sync();
      }, SYNC_EVERY_MS);
      catalogTimer = setInterval(() => {
        if (isOnline.value && session.value) void refreshCatalog();
      }, CATALOG_EVERY_MS);
      offBackOnline = onBackOnline(() => void sync({ notify: true }));
    }
    if (isOnline.value) {
      void (async () => {
        await loadRegisters().catch(() => undefined);
        if (!session.value) await adoptServerSession().catch(() => undefined);
        if (session.value) void refreshCatalog();
        void refreshCustomers();
        if (pendingOps.value.length) void sync();
      })();
    }
  }

  async function loadRegisters() {
    if (!isOnline.value) return registers.value;
    const list = await posApi.registers();
    registers.value = list;
    await setMeta(REGISTERS_KEY, list);
    return list;
  }

  function registerLocationName(r: PosRegister) {
    return r.location?.name ?? r.locationName ?? '';
  }

  /** Si el servidor tiene una sesión abierta para este dispositivo (p. ej. tras volver a ingresar), se retoma. */
  async function adoptServerSession() {
    if (!isOnline.value || session.value) return;
    const s = await posApi.currentSession(deviceId.value);
    if (!s || session.value) return;
    const reg = registers.value.find((r) => r.id === s.registerId) ?? s.register ?? null;
    const auth = useAuthStore();
    const regName = reg?.name ?? s.registerName ?? 'Caja';
    const rec: PosSessionRecord = {
      clientId: s.clientId,
      serverId: s.id,
      registerId: s.registerId,
      registerName: regName,
      registerShort: registerShortCode(reg ?? { name: regName }, Math.max(0, registers.value.findIndex((r) => r.id === s.registerId))),
      locationId: reg?.locationId ?? s.locationId ?? '',
      locationName: reg ? registerLocationName(reg) : '',
      openingFloat: s.openingFloat,
      openedAt: s.openedAt,
      cashierName: auth.userName,
      cashierEmail: auth.profile?.email ?? '',
      deviceId: deviceId.value,
      saleCounter: s.salesCount ?? 0,
      status: 'OPEN',
      adopted: true,
    };
    await (await getDb()).put('posSessions', plain(rec));
    session.value = rec;
    await loadSessionData(rec);
    toast.info('Caja retomada', `Seguía abierta en este equipo desde ${new Date(s.openedAt).toLocaleString('es-CO')}.`);
  }

  /** Abre la caja. Funciona sin conexión: la sesión se usa de inmediato y la apertura queda en cola. */
  async function openSession(input: { register: PosRegister; openingFloat: number; openingCount?: DenominationCount }) {
    if (session.value) throw new Error('Ya hay una caja abierta en este equipo');
    const auth = useAuthStore();
    const payload = cashSessionOpenSchema.parse({
      clientId: uuid(),
      registerId: input.register.id,
      openingFloat: input.openingFloat,
      openedAt: new Date().toISOString(),
      deviceId: deviceId.value,
    });
    const idx = registers.value.findIndex((r) => r.id === input.register.id);
    const rec: PosSessionRecord = {
      clientId: payload.clientId,
      registerId: input.register.id,
      registerName: input.register.name,
      registerShort: registerShortCode(input.register, Math.max(0, idx)),
      locationId: input.register.locationId,
      locationName: registerLocationName(input.register),
      openingFloat: payload.openingFloat,
      // Copia plana: IndexedDB no puede clonar proxies reactivos de Vue.
      ...(input.openingCount ? { openingCount: JSON.parse(JSON.stringify(input.openingCount)) as DenominationCount } : {}),
      openedAt: payload.openedAt,
      cashierName: auth.userName,
      cashierEmail: auth.profile?.email ?? '',
      deviceId: deviceId.value,
      saleCounter: 0,
      status: 'OPEN',
    };
    await recordOpenSession(plain(rec), { kind: 'openSession', refId: rec.clientId, sessionClientId: rec.clientId, payload, label: `Apertura ${rec.registerName}` });
    session.value = rec;
    lastClosed.value = null;
    await loadSessionData(rec);
    await reloadOps();
    if (isOnline.value) {
      void sync();
      await refreshCatalog();
    } else if (!catalog.value) {
      toast.warning('Sin catálogo de esta sede', 'Conéctate para descargar productos y precios.');
    }
  }

  /** Descarga la instantánea del catálogo de la sede (productos, precios, impuestos, stock). */
  async function refreshCatalog() {
    const s = session.value;
    if (!s || !isOnline.value || catalogLoading.value) return;
    catalogLoading.value = true;
    catalogError.value = null;
    try {
      const r = await posApi.catalog(s.locationId);
      // El servidor aún no conoce las ventas en cola del equipo: se siguen descontando localmente.
      const snap: PosCatalog = applyStockDelta({ ...r, locationId: s.locationId, savedAt: Date.now() }, await pendingSalesDelta(r));
      await (await getDb()).put('posCatalog', JSON.parse(JSON.stringify(snap)) as PosCatalog);
      if (session.value?.locationId === s.locationId) catalog.value = snap;
    } catch (e) {
      catalogError.value = errorMessage(e);
    } finally {
      catalogLoading.value = false;
    }
  }

  /** Clientes en caché para buscar sin conexión (silencioso si el rol no puede listarlos). */
  async function refreshCustomers() {
    if (!isOnline.value) return;
    // El cajero no lista /customers (solo el punto de venta): usa la búsqueda del POS y su caché.
    if (useAuthStore().role === 'CASHIER') return;
    const last = (await getMeta<number>(CUSTOMERS_AT_KEY)) ?? 0;
    if (Date.now() - last < 10 * 60_000 && customers.value.length) return;
    try {
      const out: PosCustomer[] = [];
      for (let page = 1; page <= 20; page++) {
        const r = await posApi.customers(page, 100);
        out.push(...r.items.map(toPosCustomer));
        if (page >= r.pages || !r.items.length) break;
      }
      const db = await getDb();
      const tx = db.transaction('posCustomers', 'readwrite');
      await tx.store.clear();
      for (const c of out) await tx.store.put(c);
      await tx.done;
      customers.value = out.sort((a, b) => a.name.localeCompare(b.name, 'es'));
      await setMeta(CUSTOMERS_AT_KEY, Date.now());
    } catch {
      /* sin permiso o sin red: se usa la caché */
    }
  }

  /** Búsqueda en línea (GET /pos/customers); los resultados quedan en caché para usarlos sin conexión. */
  async function searchCustomers(q: string) {
    if (!isOnline.value || q.trim().length < 2) return;
    try {
      const found = (await posApi.searchCustomers(q.trim())).map(toPosCustomer);
      if (!found.length) return;
      const db = await getDb();
      const tx = db.transaction('posCustomers', 'readwrite');
      for (const c of found) await tx.store.put({ ...((await tx.store.get(c.id)) ?? {}), ...c });
      await tx.done;
      const ids = new Set(found.map((c) => c.id));
      customers.value = [...customers.value.filter((c) => !ids.has(c.id)), ...found].sort((a, b) => a.name.localeCompare(b.name, 'es'));
    } catch {
      /* se usa la caché */
    }
  }

  function toPosCustomer(c: { id: string; name: string; phone?: string | null; document?: string | null; email?: string | null; hasFiscalData?: boolean }): PosCustomer {
    return {
      id: c.id,
      name: c.name,
      phone: c.phone ?? null,
      document: c.document ?? null,
      email: c.email ?? null,
      ...(c.hasFiscalData !== undefined ? { hasFiscalData: c.hasFiscalData } : {}),
      search: normalize([c.name, c.phone, c.document].filter(Boolean).join(' ')),
    };
  }

  async function addCustomer(input: { name: string; phone: string; document?: string; email?: string }) {
    if (!isOnline.value) throw new Error('Para crear clientes necesitas conexión. Busca uno guardado o vende sin cliente.');
    const c = toPosCustomer(await posApi.createCustomer(input));
    await (await getDb()).put('posCustomers', plain(c));
    customers.value = [...customers.value.filter((x) => x.id !== c.id), c].sort((a, b) => a.name.localeCompare(b.name, 'es'));
    return c;
  }

  async function requestApproval(input: { userEmail: string; pin: string; action: 'discount' | 'void' | 'cash_close_diff'; amount: number; saleClientId?: string }) {
    if (!isOnline.value) throw new Error('La aprobación del supervisor necesita conexión');
    return (await posApi.approve(input)).token;
  }

  /**
   * Cobra: valida con los esquemas compartidos, guarda la venta + operación en IndexedDB (atómico)
   * y después intenta sincronizar. Devuelve la venta local (con número provisional) para la tirilla.
   */
  async function checkout(input: CheckoutInput): Promise<PosSaleRecord> {
    const s = session.value;
    if (!s) throw new Error('Abre la caja para vender');
    if (input.document === 'INVOICE' && !isOnline.value) throw new Error('La factura electrónica con datos del cliente requiere conexión. Usa el documento POS.');
    if (input.document === 'INVOICE' && !input.customer?.document && !input.customer?.hasFiscalData) throw new Error('Para factura electrónica el cliente debe tener datos fiscales (NIT o cédula).');
    const totals = cartTotals(input.lines, input.globalDiscount);
    const settled = settlePayments(totals.total, input.payments);
    // Existencias: se valida contra la instantánea local (también sin conexión).
    const need = baseQtyByVariant(input.lines.map((l) => ({ variantId: l.variantId, saleUnitId: l.saleUnitId, quantity: l.quantity })), catalog.value);
    for (const [variantId, qty] of need) {
      const p = catalog.value?.products.find((x) => x.variantId === variantId);
      if (!p) continue;
      const c = checkStock(p, qty, stockRules.value);
      if (!c.ok) throw new PosStockError(c.message!, { variantId, name: p.name, requested: qty, available: c.available ?? 0 });
    }
    const auth = useAuthStore();
    const clientId = uuid();
    const createdAt = new Date().toISOString();
    const offline = !isOnline.value;
    const { sale } = await recordSale(s.clientId, (counter, sess) => {
      const number = provisionalNumber(sess.registerShort, counter);
      const payload = posSaleSchema.parse({
        clientId,
        sessionClientId: sess.clientId,
        provisionalNumber: number,
        createdAt,
        lines: input.lines.map((l) => ({
          variantId: l.variantId,
          ...(l.saleUnitId ? { saleUnitId: l.saleUnitId } : {}),
          quantity: l.quantity,
          unitPrice: l.unitPrice,
          discount: l.discount,
          taxCode: l.taxCode,
        })),
        globalDiscount: input.globalDiscount,
        payments: input.payments.map((p) => ({
          method: p.method,
          amount: p.amount,
          ...(p.method === 'CASH' && p.received !== undefined ? { received: p.received } : {}),
          ...(p.reference ? { reference: p.reference } : {}),
        })),
        ...(input.customer ? { customerId: input.customer.id } : {}),
        document: input.document,
        ...(input.supervisorApproval ? { supervisorApproval: input.supervisorApproval } : {}),
        offline,
        // Opcional y compatible: las ventas en cola sin este campo siguen siendo válidas.
        ...(clampBags(input.plasticBags) ? { plasticBags: clampBags(input.plasticBags) } : {}),
      });
      const record: PosSaleRecord = {
        clientId,
        sessionClientId: sess.clientId,
        provisionalNumber: number,
        createdAt,
        payload,
        lines: input.lines.map((l, i) => ({
          name: l.name,
          detail: [l.variantTitle, l.unitName].filter(Boolean).join(' · ') || null,
          quantity: l.quantity,
          unitPrice: l.unitPrice,
          discount: l.discount + totals.globalDiscountByLine[i]!,
          total: totals.lineTotals[i]!,
          taxCode: l.taxCode,
        })),
        totals,
        taxes: taxSummary(input.lines, totals.lineTotals),
        payments: payload.payments,
        byMethod: settled.byMethod,
        change: settled.change,
        customer: input.customer ? { id: input.customer.id, name: input.customer.name, document: input.customer.document } : null,
        document: input.document,
        cashierName: auth.userName,
        registerName: sess.registerName,
        status: 'queued',
      };
      return { sale: record, op: { kind: 'sale', refId: clientId, sessionClientId: sess.clientId, payload: payload as unknown as Record<string, unknown>, label: `Venta ${number} · ${totals.total}` } };
    });
    sales.value = [...sales.value, sale];
    session.value = { ...s, saleCounter: s.saleCounter + 1 };
    await adjustStock(negate(need));
    await reloadOps();
    if (isOnline.value) {
      // En línea se espera la respuesta: si el servidor rechaza por stock, la venta se deshace aquí
      // (nunca existió en el servidor) y el carrito se conserva.
      await sync();
      let op = ops.value.find((o) => o.kind === 'sale' && o.refId === clientId);
      if (op && op.status === 'pending' && isOnline.value) {
        await sync();
        op = ops.value.find((o) => o.kind === 'sale' && o.refId === clientId);
      }
      if (op?.status === 'failed' && op.errorCode === 'INSUFFICIENT_STOCK') {
        await rollbackSale(clientId, op.seq, need, op.errorDetails as InsufficientStockDetails | undefined);
        throw new PosStockError(op.lastError ?? 'No hay stock suficiente', (op.errorDetails as InsufficientStockDetails | undefined) ?? null);
      }
    }
    return sales.value.find((x) => x.clientId === clientId) ?? sale;
  }

  function negate(m: Map<string, number>) {
    return new Map([...m].map(([k, v]) => [k, -v]));
  }

  /** Delta de las ventas del equipo que el servidor aún no tiene (en cola o con error). */
  async function pendingSalesDelta(c: Pick<PosCatalog, 'products'> | null, exceptClientId?: string): Promise<Map<string, number>> {
    const db = await getDb();
    const out = new Map<string, number>();
    for (const o of await db.getAll('posOps')) {
      if (o.kind !== 'sale' || o.status === 'synced' || o.refId === exceptClientId) continue;
      const lines = (o.payload as { lines?: Array<{ variantId: string; saleUnitId?: string; quantity: number }> }).lines ?? [];
      for (const [k, v] of baseQtyByVariant(lines, c)) out.set(k, (out.get(k) ?? 0) - v);
    }
    return out;
  }

  /** Venta en línea rechazada por stock: se borra del equipo y se fija el disponible del servidor. */
  async function rollbackSale(clientId: string, seq: number, need: Map<string, number>, details?: InsufficientStockDetails) {
    const db = await getDb();
    const tx = db.transaction(['posOps', 'posSales'], 'readwrite');
    await tx.objectStore('posOps').delete(seq);
    await tx.objectStore('posSales').delete(clientId);
    await tx.done;
    sales.value = sales.value.filter((x) => x.clientId !== clientId);
    await adjustStock(need);
    if (details && catalog.value) {
      const others = (await pendingSalesDelta(catalog.value)).get(details.variantId) ?? 0;
      const next = setAvailable(catalog.value, details.variantId, details.available + others);
      catalog.value = next;
      await db.put('posCatalog', plain(next));
    }
    await reloadOps();
  }

  /** Descuenta el stock de la instantánea local (orientativo; el servidor manda en el próximo refresco). */
  /** Ajusta la instantánea local (− venta en cola, + anulación) para no vender dos veces la última unidad. */
  async function adjustStock(delta: Map<string, number>) {
    const c = catalog.value;
    if (!c || !delta.size) return;
    const next = applyStockDelta(c, delta);
    catalog.value = next;
    await (await getDb()).put('posCatalog', plain(next));
  }

  async function addMovement(input: { type: CashMovementType; amount: number; reason: string; file?: File | null }) {
    const s = session.value;
    if (!s) throw new Error('Abre la caja primero');
    let receiptMediaKey: string | undefined;
    if (input.file) {
      if (!isOnline.value) throw new Error('La foto del soporte solo se puede subir con conexión. Quítala para registrar sin conexión.');
      try {
        receiptMediaKey = (await posApi.uploadReceipt(input.file)).key;
      } catch (e) {
        const err = toApiError(e);
        if (err.status !== 404 && err.status !== 405) throw e;
        toast.warning('No se pudo adjuntar la foto', 'El servidor aún no recibe soportes de caja; el movimiento se registra sin foto.');
      }
    }
    const payload = cashMovementSchema.parse({
      clientId: uuid(),
      sessionClientId: s.clientId,
      type: input.type,
      amount: input.amount,
      reason: input.reason,
      ...(receiptMediaKey ? { receiptMediaKey } : {}),
      createdAt: new Date().toISOString(),
    });
    const rec: PosMovementRecord = { ...payload, status: 'queued' };
    await recordMovement(plain(rec), { kind: 'movement', refId: rec.clientId, sessionClientId: s.clientId, payload, label: `Movimiento ${input.type} · ${input.amount}` });
    movements.value = [...movements.value, rec];
    await reloadOps();
    if (isOnline.value) void sync();
    return rec;
  }

  /**
   * Cierra la caja. Con operaciones sin sincronizar exige `forceWithPending`. El esperado local se
   * calcula con `expectedCash`; el del servidor (si hay red) lo confirma y trae el informe Z.
   * Una diferencia sobre el umbral viaja con el token del supervisor y el motivo; sin conexión se
   * marca `offline` (el servidor la acepta, la marca y avisa al dueño). Si en línea el servidor la
   * rechaza por falta de aprobación, la caja vuelve a quedar abierta en el equipo para corregir.
   */
  async function closeSession(input: {
    counted: DenominationCount;
    countedOther: Partial<Record<PosPaymentMethod, number>>;
    notes?: string;
    forceWithPending: boolean;
    reason?: string;
    supervisorApproval?: string | null;
  }) {
    const s = session.value;
    if (!s) throw new Error('No hay caja abierta');
    // Primero se intenta vaciar la cola para cerrar con todo sincronizado.
    if (isOnline.value) await sync();
    const pendingOfSession = ops.value.filter((o) => o.sessionClientId === s.clientId && o.status !== 'synced').length;
    if (pendingOfSession && !input.forceWithPending) throw new Error(`Hay ${pendingOfSession} operaciones sin sincronizar. Confirma el cierre con pendientes o espera la conexión.`);
    const payload = cashSessionCloseSchema.parse({
      sessionClientId: s.clientId,
      counted: input.counted,
      countedOther: Object.fromEntries(Object.entries(input.countedOther).filter(([k, v]) => k !== 'CASH' && (v ?? 0) > 0)),
      ...(input.notes?.trim() ? { notes: input.notes.trim() } : {}),
      closedAt: new Date().toISOString(),
      forceWithPending: input.forceWithPending && pendingOfSession > 0,
      ...(input.reason?.trim() ? { reason: input.reason.trim() } : {}),
      ...(input.supervisorApproval ? { supervisorApproval: input.supervisorApproval } : {}),
      offline: !isOnline.value,
    });
    const local = closeSummary(expected.value, countCash(input.counted), input.countedOther);
    const closed = plain<PosSessionRecord>({ ...s, status: 'CLOSED', closedAt: payload.closedAt, closeLocal: local });
    const db = await getDb();
    await db.put('posSessions', closed);
    const op = await enqueuePosOp({ kind: 'closeSession', refId: s.clientId, sessionClientId: s.clientId, payload, label: `Cierre ${s.registerName}` });
    session.value = null;
    lastClosed.value = closed;
    sales.value = [];
    movements.value = [];
    await reloadOps();
    if (isOnline.value) await sync();
    const rejected = ops.value.find((o) => o.seq === op.seq && o.status === 'failed');
    if (rejected && isCloseApprovalError(rejected.errorCode)) {
      // El servidor exige aprobación/motivo: se descarta este intento y la caja sigue abierta aquí.
      await db.delete('posOps', op.seq);
      await db.put('posSessions', plain<PosSessionRecord>({ ...s }));
      session.value = s;
      lastClosed.value = null;
      await loadSessionData(s);
      await reloadOps();
      throw new Error(rejected.lastError || 'El servidor no aceptó el cierre: falta la aprobación del supervisor.');
    }
    return lastClosed.value;
  }

  async function zReportUrl(): Promise<string | null> {
    const c = lastClosed.value;
    if (!c) return null;
    if (c.closeServer?.zReportUrl) return c.closeServer.zReportUrl;
    if (!c.serverId || !isOnline.value) return null;
    try {
      return (await posApi.zReport(c.serverId)).url;
    } catch {
      return null;
    }
  }

  /** Aplica el resultado del servidor a la entidad local. */
  async function applyResult(op: PosOpEntry, result: unknown) {
    const db = await getDb();
    if (op.kind === 'sale') {
      const rec = await db.get('posSales', op.refId);
      if (!rec) return;
      const next: PosSaleRecord = { ...rec, status: rec.status === 'voided' ? 'voided' : 'synced', result: result as PosSaleResult, error: undefined };
      await db.put('posSales', next);
      sales.value = sales.value.map((s) => (s.clientId === next.clientId ? next : s));
      const warnings = (result as PosSaleResult | undefined)?.warnings;
      if (warnings?.length) toast.warning(`Venta ${rec.provisionalNumber}`, warnings.join('. '));
    } else if (op.kind === 'movement') {
      const rec = await db.get('posMovements', op.refId);
      if (!rec) return;
      const next = { ...rec, status: 'synced' as const };
      await db.put('posMovements', next);
      movements.value = movements.value.map((m) => (m.clientId === next.clientId ? next : m));
    } else if (op.kind === 'openSession') {
      const rec = await db.get('posSessions', op.refId);
      const serverId = (result as { id?: string; sessionId?: string } | undefined)?.id ?? (result as { sessionId?: string } | undefined)?.sessionId;
      if (!rec || !serverId) return;
      const next = { ...rec, serverId };
      await db.put('posSessions', next);
      if (session.value?.clientId === next.clientId) session.value = { ...session.value, serverId };
      if (lastClosed.value?.clientId === next.clientId) lastClosed.value = { ...lastClosed.value, serverId };
    } else if (op.kind === 'closeSession') {
      const rec = await db.get('posSessions', op.refId);
      if (!rec) return;
      const sid = (result as { sessionId?: string } | undefined)?.sessionId;
      const next = { ...rec, closeServer: result as PosCloseResult, ...(sid && !rec.serverId ? { serverId: sid } : {}) };
      await db.put('posSessions', next);
      if (lastClosed.value?.clientId === next.clientId) lastClosed.value = next;
    }
  }

  async function markFailed(op: PosOpEntry, message: string) {
    const db = await getDb();
    if (op.kind === 'sale') {
      const rec = await db.get('posSales', op.refId);
      if (!rec) return;
      const next: PosSaleRecord = { ...rec, status: 'failed', error: message };
      await db.put('posSales', next);
      sales.value = sales.value.map((s) => (s.clientId === next.clientId ? next : s));
    } else if (op.kind === 'movement') {
      const rec = await db.get('posMovements', op.refId);
      if (!rec) return;
      await db.put('posMovements', { ...rec, status: 'failed' });
      movements.value = movements.value.map((m) => (m.clientId === rec.clientId ? { ...rec, status: 'failed' } : m));
    }
  }

  /**
   * Envío real. Una venta recién hecha en línea (primer intento, < 2 min) va a POST /pos/sales para
   * que el servidor valide precios y emita el documento al instante; todo lo demás (lo hecho sin
   * conexión, reintentos, aperturas, movimientos y cierres) va en orden por POST /pos/sync, que lo
   * registra como ocurrido en la tienda. Ambos son idempotentes por clientId.
   */
  const defaultSender: PosSyncSender = async (batch) => {
    const results: Awaited<ReturnType<PosSyncSender>> = [];
    let group: typeof batch = [];
    const flush = async () => {
      if (!group.length) return;
      results.push(...(await posApi.sync(deviceId.value, group)));
      group = [];
    };
    for (const op of batch) {
      const entry = ops.value.find((o) => o.seq === op.seq);
      const fresh = op.kind === 'sale' && op.payload.offline === false && !!entry && entry.attempts <= 1 && Date.now() - entry.createdAt < 120_000;
      const blocked = results.some((r) => !r.ok) || group.length > 0;
      if (!fresh || blocked) {
        group.push(op);
        continue;
      }
      try {
        results.push({ seq: op.seq, ok: true, result: await posApi.createSale(op.payload) });
      } catch (e) {
        const err = toApiError(e);
        if (isTransient(err.status, err.code)) throw e;
        results.push({ seq: op.seq, ok: false, error: { code: err.code, message: err.messages, status: err.status, details: err.details } });
      }
    }
    await flush();
    return results;
  };

  /** Single-flight. Envía la cola en orden; idempotente (se puede reenviar sin duplicar). */
  function sync(opts: { notify?: boolean } = {}): Promise<void> {
    if (!inflight) inflight = runSync(opts).finally(() => (inflight = null));
    return inflight;
  }

  async function runSync({ notify = false }: { notify?: boolean }) {
    if (!isOnline.value) return;
    await reloadOps();
    if (!pendingOps.value.length) return;
    const auth = useAuthStore();
    if (!syncSender && !auth.isAuthenticated && !(await auth.resume())) return;
    syncing.value = true;
    try {
      const send: PosSyncSender = syncSender ?? defaultSender;
      const report = await processPosQueue(send, applyResult, markFailed);
      lastSyncError.value = report.error ?? null;
      if (!report.stoppedByNetwork) lastSyncAt.value = Date.now();
      if (report.sent && (notify || report.sent > 1)) toast.success(report.sent === 1 ? '1 operación de caja sincronizada' : `${report.sent} operaciones de caja sincronizadas`);
      if (report.failed) toast.error('Operaciones de caja con error', 'Abre el indicador de sincronización para ver el detalle y reintentar.');
    } catch (e) {
      lastSyncError.value = errorMessage(e);
    } finally {
      syncing.value = false;
      await reloadOps();
    }
  }

  async function retry(seq?: number) {
    if (seq === undefined) await retryAllFailed();
    else await retryPosOp(seq);
    const db = await getDb();
    // Las entidades vuelven a "en cola" mientras se reintenta.
    for (const o of await db.getAll('posOps')) {
      if (o.status !== 'pending' || o.kind !== 'sale') continue;
      const rec = await db.get('posSales', o.refId);
      if (rec?.status === 'failed') await db.put('posSales', { ...rec, status: 'queued', error: undefined });
    }
    if (session.value) await loadSessionData(session.value);
    await reloadOps();
    await sync({ notify: true });
  }

  async function voidSale(sale: PosSaleRecord, reason: string, supervisorApproval: string) {
    const saleId = sale.result?.saleId;
    if (!saleId) throw new Error('La venta aún no se ha sincronizado');
    return voidShiftSale({ saleId, clientId: sale.clientId }, reason, supervisorApproval);
  }

  // ───────── Ventas del turno (panel dentro de la pantalla de venta) ─────────
  const shiftServer = shallowRef<ServerShiftItem[] | null>(null);
  const shiftLoading = ref(false);
  const shiftError = ref<string | null>(null);
  const shiftFor = ref<string | null>(null);
  /** Resultado de la última anulación (el formulario se desmonta al quedar la venta anulada). */
  const lastVoid = shallowRef<{ clientId: string; result: PosVoidResult } | null>(null);
  /** Servidor + cola local, sin duplicados (más reciente primero). */
  const shiftItems = computed<ShiftItem[]>(() => mergeShiftSales(shiftFor.value === session.value?.clientId ? shiftServer.value : null, sales.value));

  async function loadShift() {
    const s = session.value;
    if (!s) return;
    const key = `pos:shift:${s.clientId}`;
    if (shiftFor.value !== s.clientId || !shiftServer.value) {
      shiftFor.value = s.clientId;
      // Último listado del servidor guardado: sin conexión se ven los estados DIAN conocidos.
      shiftServer.value = (await getMeta<ServerShiftItem[]>(key)) ?? null;
    }
    if (!isOnline.value) return;
    shiftLoading.value = true;
    shiftError.value = null;
    try {
      // Primero se envía lo pendiente para que el listado del servidor esté al día.
      if (pendingOps.value.length) await sync();
      const r = await posApi.sessionSales(s.clientId);
      if (session.value?.clientId === s.clientId) shiftServer.value = r.items;
      await setMeta(key, JSON.parse(JSON.stringify(r.items)));
    } catch (e) {
      const err = toApiError(e);
      // 404: el turno aún no llegó al servidor (apertura en cola) → solo lo local.
      shiftError.value = err.status === 404 ? null : errorMessage(e);
    } finally {
      shiftLoading.value = false;
    }
  }

  /**
   * Anula una venta del turno abierto (en línea, con token del supervisor). La venta local queda
   * "anulada" para que el efectivo esperado descuente la devolución (`cashRefunds`).
   */
  async function voidShiftSale(item: { saleId: string | null; clientId: string }, reason: string, supervisorApproval: string): Promise<PosVoidResult> {
    if (!isOnline.value) throw new Error('Necesitas conexión para anular');
    if (!item.saleId) throw new Error('La venta aún no se ha sincronizado: espera a que llegue al servidor para anularla');
    if (reason.trim().length < 3) throw new Error('Escribe el motivo de la anulación (mínimo 3 caracteres)');
    if (!supervisorApproval) throw new Error('Falta la aprobación del supervisor');
    const result = await posApi.voidSale(item.saleId, { reason: reason.trim(), supervisorApproval });
    lastVoid.value = { clientId: item.clientId, result };
    toast.success('Venta anulada', result.creditNote?.fullNumber ? `Se emitió la nota crédito ${result.creditNote.fullNumber}.` : 'El dinero y el inventario quedaron devueltos.');
    const db = await getDb();
    const rec = await db.get('posSales', item.clientId);
    if (rec && rec.status !== 'voided') {
      const next: PosSaleRecord = { ...rec, status: 'voided', voidedAt: result.voidedAt ?? new Date().toISOString() };
      await db.put('posSales', plain(next));
      sales.value = sales.value.map((s) => (s.clientId === next.clientId ? next : s));
      // La anulación reingresa el inventario: se devuelve también en la instantánea local.
      if (!result.replayed) await adjustStock(baseQtyByVariant(rec.payload.lines, catalog.value));
    }
    await loadShift();
    return result;
  }

  /** Tirilla de una venta del turno: la del servidor si ya sincronizó (y hay red); si no, la local. */
  async function shiftReceipt(item: ShiftItem): Promise<PosSaleRecord | null> {
    const local = sales.value.find((s) => s.clientId === item.clientId) ?? (await (await getDb()).get('posSales', item.clientId)) ?? null;
    if (item.saleId && isOnline.value) {
      try {
        return receiptToRecord(await posApi.receipt(item.saleId), local);
      } catch {
        /* se usa la copia local */
      }
    }
    return local;
  }

  async function sendShiftReceipt(item: Pick<ShiftItem, 'saleId'>, body: { email?: string; chat?: boolean }) {
    if (!isOnline.value) throw new Error('Necesitas conexión para reenviar');
    if (!item.saleId) throw new Error('La venta aún no se ha sincronizado');
    await posApi.send(item.saleId, body);
  }

  async function sendReceipt(sale: PosSaleRecord, body: { email?: string; chat?: boolean }) {
    if (!isOnline.value) throw new Error('Enviar la tirilla requiere conexión');
    const saleId = sale.result?.saleId;
    if (!saleId) throw new Error('La venta aún no se ha sincronizado');
    await posApi.send(saleId, body);
  }

  /** Actualiza el estado del documento electrónico (CUFE/QR) de una venta ya sincronizada. */
  async function refreshDocument(sale: PosSaleRecord) {
    const saleId = sale.result?.saleId;
    if (!saleId || !isOnline.value) return sale;
    try {
      const r = (await posApi.receipt(saleId)) as { document?: (PosSaleResult['document'] & { id?: string }) | null } | null;
      if (!r || !sale.result) return sale;
      const d = r.document;
      const document = d ? { ...(sale.result.document ?? { id: '', type: d.type }), ...d, id: d.id ?? sale.result.document?.id ?? '' } : sale.result.document;
      const next: PosSaleRecord = { ...sale, result: { ...sale.result, document, receipt: r } };
      await (await getDb()).put('posSales', plain(next));
      sales.value = sales.value.map((s) => (s.clientId === next.clientId ? next : s));
      return next;
    } catch (e) {
      if (toApiError(e).status === 0) return sale;
      return sale;
    }
  }

  /** Ventas de sesiones anteriores guardadas en el equipo (historial local). */
  async function allLocalSales(): Promise<PosSaleRecord[]> {
    return (await (await getDb()).getAll('posSales')).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  return {
    deviceId,
    ready,
    registers,
    session,
    catalog,
    customers,
    sales,
    movements,
    ops,
    syncing,
    lastSyncAt,
    lastSyncError,
    catalogLoading,
    catalogError,
    lastClosed,
    pendingOps,
    failedOps,
    unsyncedCount,
    sessionUnsynced,
    settings,
    bagsEnabled,
    bagsDevicePref,
    bagsFlagFromServer,
    bagRate,
    setBagsDevicePref,
    stockRules,
    expected,
    init,
    loadRegisters,
    openSession,
    refreshCatalog,
    refreshCustomers,
    searchCustomers,
    addCustomer,
    requestApproval,
    checkout,
    addMovement,
    closeSession,
    zReportUrl,
    sync,
    retry,
    voidSale,
    sendReceipt,
    shiftItems,
    lastVoid,
    shiftLoading,
    shiftError,
    loadShift,
    voidShiftSale,
    shiftReceipt,
    sendShiftReceipt,
    refreshDocument,
    allLocalSales,
    reloadOps,
    reset,
    stopTimers,
  };
});
