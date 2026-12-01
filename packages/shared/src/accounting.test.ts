import { describe, expect, it } from 'vitest';
import {
  ACCOUNTING_CSV_COLUMNS,
  ACCOUNTING_EVENTS,
  accountLevel,
  defaultRuleAccount,
  friendlyAccountName,
  natureForCode,
  normalizeAccountingMethod,
  parentAccountCode,
  paymentFee,
  PUC_SEED,
  thirdPartyDv,
  validateDoubleEntry,
  voucherDisplayNumber,
  voucherSchema,
} from './index';

describe('Contabilidad: PUC', () => {
  it('niveles y padres según la longitud del código', () => {
    expect(accountLevel('1')).toBe(1);
    expect(accountLevel('11')).toBe(2);
    expect(accountLevel('1105')).toBe(3);
    expect(accountLevel('110505')).toBe(4);
    expect(accountLevel('11050501')).toBe(5);
    expect(accountLevel('110')).toBeNull();
    expect(accountLevel('11a5')).toBeNull();
    expect(parentAccountCode('11050501')).toBe('110505');
    expect(parentAccountCode('110505')).toBe('1105');
    expect(parentAccountCode('1105')).toBe('11');
    expect(parentAccountCode('11')).toBe('1');
    expect(parentAccountCode('1')).toBeNull();
    expect(natureForCode('4135')).toBe('CREDIT');
    expect(natureForCode('6135')).toBe('DEBIT');
  });

  it('la semilla es un árbol válido: códigos únicos, todos con padre y nombre amigable', () => {
    const codes = new Set(PUC_SEED.map((a) => a.code));
    expect(codes.size).toBe(PUC_SEED.length);
    for (const a of PUC_SEED) {
      expect(accountLevel(a.code)).not.toBeNull();
      const p = parentAccountCode(a.code);
      if (p) expect(codes.has(p)).toBe(true);
      expect(a.friendlyName.length).toBeGreaterThan(2);
    }
    expect(friendlyAccountName('1305')).toBe('Dinero que te deben tus clientes');
    expect(friendlyAccountName('6135')).toMatch(/vendiste|mercancía/);
  });

  it('todas las cuentas por defecto de las reglas existen en la semilla y son auxiliares', () => {
    const codes = new Set(PUC_SEED.map((a) => a.code));
    for (const ev of Object.values(ACCOUNTING_EVENTS)) {
      for (const r of Object.values(ev.roles)) {
        expect(codes.has(r.default)).toBe(true);
        expect(accountLevel(r.default)).toBe(5);
      }
    }
    expect(defaultRuleAccount('RECEIPT', 'payment', 'NEQUI')).toBe('11200501');
    expect(defaultRuleAccount('RECEIPT', 'payment', 'CASH')).toBe('11050501');
    expect(defaultRuleAccount('SALE', 'iva')).toBe('24080101');
    expect(normalizeAccountingMethod('BREB')).toBe('BRE_B');
  });
});

describe('Contabilidad: partida doble', () => {
  it('acepta un asiento cuadrado', () => {
    const r = validateDoubleEntry([
      { debit: 119_000, credit: 0 },
      { debit: 0, credit: 100_000 },
      { debit: 0, credit: 19_000 },
    ]);
    expect(r.ok).toBe(true);
    expect(r.totalDebit).toBe(119_000);
  });
  it('rechaza descuadres, líneas con ambos valores, decimales y asientos en cero', () => {
    expect(validateDoubleEntry([{ debit: 100, credit: 0 }, { debit: 0, credit: 90 }]).errors.join(' ')).toMatch(/no cuadra/);
    expect(validateDoubleEntry([{ debit: 100, credit: 100 }, { debit: 0, credit: 0 }]).ok).toBe(false);
    expect(validateDoubleEntry([{ debit: 10.5, credit: 0 }, { debit: 0, credit: 10.5 }]).ok).toBe(false);
    expect(validateDoubleEntry([{ debit: 100, credit: 0 }]).ok).toBe(false);
    expect(validateDoubleEntry([{ debit: -5, credit: 0 }, { debit: 0, credit: -5 }]).ok).toBe(false);
  });
});

describe('Contabilidad: utilidades', () => {
  it('DV del NIT (módulo 11 DIAN)', () => {
    expect(thirdPartyDv('NIT', '860034313')).toBe(7);
    expect(thirdPartyDv('NIT', '800197268')).toBe(4);
    expect(thirdPartyDv('CC', '1020304050')).toBeNull();
  });
  it('comisión por porcentaje con dos decimales + fijo, en pesos enteros', () => {
    expect(paymentFee(100_000, { pct: 2.99, fixed: 900 })).toBe(2_990 + 900);
    expect(paymentFee(100_000, { pct: 0, fixed: 0 })).toBe(0);
    expect(paymentFee(1_000, { pct: 0, fixed: 5_000 })).toBe(1_000);
    expect(paymentFee(0, { pct: 3 })).toBe(0);
  });
  it('número visible y columnas del CSV', () => {
    expect(voucherDisplayNumber('RECEIPT', 12)).toBe('RC-000012');
    expect(voucherDisplayNumber('SALE', null)).toBe('Borrador');
    expect(ACCOUNTING_CSV_COLUMNS.join(',')).toBe('fecha,comprobante,cuenta,tercero,centro_costo,debito,credito,detalle');
  });
  it('esquema de comprobante manual: mínimo dos líneas y pesos enteros', () => {
    const base = { type: 'ADJUSTMENT', date: '2026-12-01', description: 'Ajuste' };
    expect(voucherSchema.safeParse({ ...base, lines: [{ accountId: '00000000-0000-4000-8000-000000000000', debit: 1 }] }).success).toBe(false);
    expect(
      voucherSchema.safeParse({
        ...base,
        lines: [
          { accountId: '00000000-0000-4000-8000-000000000000', debit: 1.5 },
          { accountId: '00000000-0000-4000-8000-000000000001', credit: 1.5 },
        ],
      }).success,
    ).toBe(false);
  });
});
