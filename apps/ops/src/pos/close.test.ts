import 'fake-indexeddb/auto';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { clearAll } from '@/db';
import { network } from '@/lib/network';
import { setPosSyncSender, usePosStore } from '@/stores/pos';
import { closeBlocker, closeCheck, isCloseApprovalError, type CloseState } from './close';
import { listPosOps, type PosSyncSender } from './queue';
import type { PosRegister, PosSyncOpResult } from './types';

const ok: CloseState = { zeroCashConfirmed: false, reason: '', supervisorApproval: null, online: true };

describe('cierre de caja: mensaje de la diferencia', () => {
  it('sin diferencia no pide confirmación especial', () => {
    const c = closeCheck({ expectedCash: 120_000, countedCash: 120_000, threshold: 50_000 });
    expect(c).toMatchObject({ kind: 'exact', difference: 0, needsConfirmation: false, zeroCash: false, needsSupervisor: false, confirmLabel: 'Cerrar caja' });
    expect(closeBlocker(c, ok)).toBeNull();
  });

  it('faltante: mensaje claro con el monto y botón "Sí, cerrar con faltante"', () => {
    const c = closeCheck({ expectedCash: 1_500_500, countedCash: 30_000, threshold: 2_000_000 });
    expect(c.kind).toBe('shortage');
    expect(c.difference).toBe(-1_470_500);
    expect(c.message).toBe('Vas a registrar un faltante de $1.470.500 (esperado $1.500.500, contado $30.000). ¿Contaste bien los billetes y monedas?');
    expect(c.confirmLabel).toBe('Sí, cerrar con faltante');
    expect(c.title).toBe('Falta efectivo en la caja');
    expect(c.needsConfirmation).toBe(true);
  });

  it('sobrante: mismo flujo con la palabra "sobrante"', () => {
    const c = closeCheck({ expectedCash: 100_000, countedCash: 120_000, threshold: 50_000 });
    expect(c).toMatchObject({ kind: 'surplus', difference: 20_000, absDifference: 20_000, needsSupervisor: false, confirmLabel: 'Sí, cerrar con sobrante' });
    expect(c.message).toMatch(/sobrante de \$20\.000/);
  });
});

describe('cierre de caja: caja en $0', () => {
  it('contar $0 con efectivo esperado exige marcar "la caja quedó sin efectivo"', () => {
    const c = closeCheck({ expectedCash: 40_000, countedCash: 0, threshold: 50_000 });
    expect(c.zeroCash).toBe(true);
    expect(c.needsSupervisor).toBe(false);
    expect(c.message).toMatch(/cerrar la caja en \$0, pero deberían quedar \$40\.000/);
    expect(closeBlocker(c, ok)).toMatch(/quedó sin efectivo/);
    expect(closeBlocker(c, { ...ok, zeroCashConfirmed: true })).toBeNull();
  });

  it('$0 sin efectivo esperado no es un caso especial', () => {
    const c = closeCheck({ expectedCash: 0, countedCash: 0, threshold: 50_000 });
    expect(c.zeroCash).toBe(false);
    expect(c.needsConfirmation).toBe(false);
  });
});

describe('cierre de caja: umbral → supervisor', () => {
  it('sobre el umbral pide motivo (mín. 5) y aprobación; en el umbral exacto no', () => {
    expect(closeCheck({ expectedCash: 100_000, countedCash: 50_000, threshold: 50_000 }).needsSupervisor).toBe(false);
    const c = closeCheck({ expectedCash: 100_000, countedCash: 49_900, threshold: 50_000 });
    expect(c.needsSupervisor).toBe(true);
    expect(closeBlocker(c, ok)).toMatch(/motivo/);
    expect(closeBlocker(c, { ...ok, reason: 'mal' })).toMatch(/motivo/);
    expect(closeBlocker(c, { ...ok, reason: 'Pago a proveedor' })).toMatch(/supervisor/);
    expect(closeBlocker(c, { ...ok, reason: 'Pago a proveedor', supervisorApproval: 'token' })).toBeNull();
  });

  it('sin conexión no se puede pedir el PIN: se permite cerrar con motivo (queda marcado en el servidor)', () => {
    const c = closeCheck({ expectedCash: 300_000, countedCash: 0, threshold: 50_000 });
    expect(closeBlocker(c, { ...ok, online: false, zeroCashConfirmed: true, reason: 'Robo en la tienda' })).toBeNull();
    // La casilla de $0 se exige también sin conexión.
    expect(closeBlocker(c, { ...ok, online: false, reason: 'Robo en la tienda' })).toMatch(/sin efectivo/);
  });

  it('umbral 0 = cualquier diferencia exige supervisor; umbral por defecto $50.000', () => {
    expect(closeCheck({ expectedCash: 10_000, countedCash: 9_900, threshold: 0 }).needsSupervisor).toBe(true);
    expect(closeCheck({ expectedCash: 10_000, countedCash: 10_000, threshold: 0 }).needsSupervisor).toBe(false);
    expect(closeCheck({ expectedCash: 100_000, countedCash: 0 }).threshold).toBe(50_000);
    expect(closeCheck({ expectedCash: 100_000, countedCash: 0, threshold: null }).needsSupervisor).toBe(true);
  });

  it('reconoce los códigos de rechazo del servidor', () => {
    expect(isCloseApprovalError('CLOSE_APPROVAL_REQUIRED')).toBe(true);
    expect(isCloseApprovalError('CLOSE_REASON_REQUIRED')).toBe(true);
    expect(isCloseApprovalError('SESSION_NOT_FOUND')).toBe(false);
    expect(isCloseApprovalError(undefined)).toBe(false);
  });
});

describe('cierre de caja en la tienda (store)', () => {
  const register: PosRegister = { id: '33333333-3333-4333-8333-333333333333', name: 'Caja 1', code: '1', locationId: '55555555-5555-4555-8555-555555555555', location: { id: 'l', name: 'Principal' } };
  /** Servidor falso: rechaza el cierre sin aprobación (como el API) y acepta lo demás. */
  const server = (): PosSyncSender => async (ops) =>
    ops.map((o): PosSyncOpResult => {
      if (o.kind === 'openSession') return { seq: o.seq, ok: true, result: { id: 'srv-1' } };
      if (o.kind === 'closeSession' && !o.payload.supervisorApproval && !o.payload.offline) {
        return { seq: o.seq, ok: false, error: { status: 403, code: 'CLOSE_APPROVAL_REQUIRED', message: 'El faltante de $100.000 supera el límite de $50.000', retryable: false } };
      }
      return { seq: o.seq, ok: true, result: { sessionId: 'srv-1', cashExpected: 100_000, cashCounted: 0, cashDifference: -100_000 } };
    });

  beforeEach(async () => {
    await clearAll();
    network.simulatedOffline = false;
    network.browserOnline = true;
    setActivePinia(createPinia());
    setPosSyncSender(server());
  });
  afterEach(() => {
    usePosStore().stopTimers();
    setPosSyncSender(null);
  });

  it('en línea: si el servidor exige aprobación, la caja sigue abierta en el equipo y no queda nada en cola', async () => {
    const pos = usePosStore();
    await pos.init();
    await pos.openSession({ register, openingFloat: 100_000 });
    await pos.sync();
    const clientId = pos.session!.clientId;
    await expect(pos.closeSession({ counted: { bills: {}, coins: {} }, countedOther: {}, forceWithPending: false })).rejects.toThrow(/supera el límite/);
    expect(pos.session?.clientId).toBe(clientId);
    expect(pos.session?.status).toBe('OPEN');
    expect(pos.lastClosed).toBeNull();
    expect((await listPosOps()).some((o) => o.kind === 'closeSession')).toBe(false);
    // Con aprobación y motivo el cierre pasa y viaja con ambos.
    const closed = await pos.closeSession({ counted: { bills: {}, coins: {} }, countedOther: {}, forceWithPending: false, reason: 'Pago a proveedor', supervisorApproval: 'x'.repeat(30) });
    expect(closed?.status).toBe('CLOSED');
    const op = (await listPosOps()).find((o) => o.kind === 'closeSession')!;
    expect(op.payload).toMatchObject({ reason: 'Pago a proveedor', supervisorApproval: 'x'.repeat(30), offline: false });
    expect(pos.session).toBeNull();
  });

  it('sin conexión: el cierre se guarda marcado como offline (el servidor lo acepta y alerta)', async () => {
    network.simulatedOffline = true;
    const pos = usePosStore();
    await pos.init();
    await pos.openSession({ register, openingFloat: 100_000 });
    const closed = await pos.closeSession({ counted: { bills: {}, coins: {} }, countedOther: {}, forceWithPending: true, reason: 'Robo en la tienda' });
    expect(closed?.status).toBe('CLOSED');
    const op = (await listPosOps()).find((o) => o.kind === 'closeSession')!;
    expect(op.payload).toMatchObject({ offline: true, reason: 'Robo en la tienda' });
    expect(op.payload.supervisorApproval).toBeUndefined();
  });
});
