import { mount } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';
import { navItems } from '@/modules';
import { clampCreditQty, createIdempotencyKeeper, creditNoteEstimate, einvoiceAccess, formatCents, pesosToCents, remainingQty, resolutionAlerts, searchDaneCities, type EDocLine, type Resolution } from './api';
import FiscalPartyForm from './components/FiscalPartyForm.vue';
import { dvLabel, emptyDraft, formatIdNumber, toFiscalParty, validateDraft } from './fiscal';
import { blankLine, lineErrors, toDraftLine } from './lines';
import { resolutionErrors } from './resolutionForm';
import { einvoicingModule } from './routes';

describe('dinero en centavos', () => {
  it('formatea centavos como pesos colombianos', () => {
    expect(formatCents(1_234_550)).toBe('$12.345,50');
    expect(formatCents(100)).toBe('$1');
    expect(formatCents(1_190_000)).toBe('$11.900');
    expect(formatCents(5)).toBe('$0,05');
    expect(formatCents(-5_000)).toBe('-$50');
    expect(formatCents(null)).toBe('$0');
  });

  it('convierte pesos escritos a centavos enteros', () => {
    expect(pesosToCents(11900)).toBe(1_190_000);
    expect(pesosToCents(12.5)).toBe(1250);
    expect(pesosToCents('12.345,5')).toBe(1_234_550);
    expect(pesosToCents('')).toBe(0);
    expect(pesosToCents(null)).toBe(0);
  });
});

describe('NIT y datos fiscales', () => {
  it('muestra el DV en vivo solo para NIT válidos', () => {
    expect(dvLabel('NIT', '800197268')).toBe('-4');
    expect(dvLabel('NIT', '8001')).toBe('');
    expect(dvLabel('CC', '800197268')).toBe('');
    expect(formatIdNumber({ idType: 'NIT', idNumber: '800197268' })).toBe('800197268-4');
    expect(formatIdNumber({ idType: 'CC', idNumber: '1020304050' })).toBe('1020304050');
  });

  it('el formulario pinta el DV calculado junto al NIT', async () => {
    const draft = ref(emptyDraft({ idType: 'NIT', idNumber: '800197268' }));
    const w = mount(FiscalPartyForm, { props: { modelValue: draft.value, 'onUpdate:modelValue': (v: typeof draft.value) => (draft.value = v) } });
    expect(w.text()).toContain('-4');
    expect(w.text()).toContain('Dígito de verificación calculado: 4');
    await w.setProps({ modelValue: { ...draft.value, idNumber: '900123456' } });
    expect(w.text()).toContain('Dígito de verificación calculado: 8');
  });

  it('valida con el esquema compartido y envía el DV calculado', () => {
    const bad = validateDraft(emptyDraft({ idType: 'NIT', idNumber: '80019A268', name: 'Moda SAS', email: 'f@moda.co' }));
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors.idNumber).toMatch(/solo dígitos/);
    const badEmail = validateDraft(emptyDraft({ idType: 'CC', idNumber: '1020304050', name: 'Ana', email: 'no-es-correo' }));
    expect(badEmail.ok).toBe(false);
    if (!badEmail.ok) expect(badEmail.errors.email).toBe('Escribe un correo válido');
    const ok = validateDraft(emptyDraft({ personType: 'JURIDICA', idType: 'NIT', idNumber: '800197268', name: 'Moda SAS', email: 'facturas@moda.co', cityCode: '05001' }));
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.data.dv).toBe(4);
    expect(toFiscalParty(emptyDraft({ idType: 'CC', idNumber: '123', name: 'Ana', email: 'a@b.co' }))).not.toHaveProperty('dv');
  });

  it('exige dirección y municipio DANE de 5 dígitos para el emisor', () => {
    const r = validateDraft(emptyDraft({ idType: 'NIT', idNumber: '800197268', name: 'Moda', email: 'f@moda.co', cityCode: '5001' }), { requireAddress: true });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors.cityCode).toMatch(/DANE/);
      expect(r.errors.address).toBeTruthy();
    }
  });

  it('busca municipios por nombre sin tildes o por código', () => {
    expect(searchDaneCities('bogota')[0]?.code).toBe('11001');
    expect(searchDaneCities('050').map((c) => c.name)).toContain('Medellín');
  });
});

describe('resoluciones', () => {
  const base = { documentType: 'INVOICE' as const, resolutionNumber: '18760000001', prefix: 'fe', rangeFrom: 1, rangeTo: 1000, validFrom: '2026-01-01', validTo: '2027-01-01', technicalKey: '' };

  it('la factura exige clave técnica y rangos/fechas coherentes', () => {
    const r = resolutionErrors({ ...base, rangeFrom: 500, rangeTo: 10, validTo: '2025-01-01' });
    expect(r.ok).toBe(false);
    expect(r.errors.technicalKey).toMatch(/clave técnica/);
    expect(r.errors.rangeTo).toMatch(/rango final/);
    expect(r.errors.validTo).toMatch(/posterior/);
    const ok = resolutionErrors({ ...base, technicalKey: 'fc8eac422eba16e22ffd8c6f94b3f40a6e38162c' });
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.data.prefix).toBe('FE');
  });

  it('alerta rangos ≥ 90 % y vigencias ≤ 30 días solo en resoluciones activas', () => {
    const r = (o: Partial<Resolution>): Resolution => ({
      id: 'r',
      documentType: 'INVOICE',
      resolutionNumber: '1',
      prefix: 'FE',
      rangeFrom: 1,
      rangeTo: 100,
      nextNumber: 10,
      validFrom: '2026-01-01',
      validTo: '2027-01-01',
      active: true,
      usedPct: 10,
      daysToExpire: 200,
      technicalKeyConfigured: true,
      ...o,
    });
    expect(resolutionAlerts([r({})])).toEqual([]);
    expect(resolutionAlerts([r({ usedPct: 90 })]).map((a) => a.kind)).toEqual(['range']);
    expect(resolutionAlerts([r({ daysToExpire: 30 })]).map((a) => a.kind)).toEqual(['expiry']);
    expect(resolutionAlerts([r({ daysToExpire: -1 })]).map((a) => a.kind)).toEqual(['expired']);
    expect(resolutionAlerts([r({ usedPct: 99, daysToExpire: 1, active: false })])).toEqual([]);
  });
});

describe('emisión idempotente', () => {
  it('reutiliza la clave en los reintentos del mismo envío y la renueva después', () => {
    const gen = vi.fn().mockReturnValueOnce('k1').mockReturnValueOnce('k2').mockReturnValueOnce('k3');
    const keeper = createIdempotencyKeeper(gen);
    const body = { orderIds: ['o1'], paymentMeans: 'CASH' };
    expect(keeper.keyFor(body)).toBe('k1');
    // Falla de red → reintento con el mismo cuerpo: misma clave.
    expect(keeper.keyFor({ ...body })).toBe('k1');
    // Si la persona cambia algo, es otro envío.
    expect(keeper.keyFor({ ...body, paymentMeans: 'TRANSFER' })).toBe('k2');
    // Tras el éxito, la siguiente factura usa una clave nueva aunque el cuerpo sea igual.
    keeper.done();
    expect(keeper.keyFor({ ...body, paymentMeans: 'TRANSFER' })).toBe('k3');
    expect(gen).toHaveBeenCalledTimes(3);
  });
});

describe('notas crédito', () => {
  const line = (o: Partial<EDocLine>): EDocLine => ({ lineNumber: 1, description: 'Camiseta', quantity: 3, unitPriceGross: 119_000_00, taxCode: 'IVA_19', base: 0, tax: 0, ...o });

  it('acota las cantidades entre 0 y lo que queda por devolver', () => {
    const l = line({ creditedQuantity: 1 });
    expect(remainingQty(l)).toBe(2);
    expect(clampCreditQty(5, l)).toBe(2);
    expect(clampCreditQty(-3, l)).toBe(0);
    expect(clampCreditQty(1.7, l)).toBe(1);
    expect(clampCreditQty(null, l)).toBe(0);
    expect(remainingQty(line({ creditedQuantity: 9 }))).toBe(0);
  });

  it('estima los totales de la nota con descuento prorrateado', () => {
    const lines = [line({ quantity: 2, unitPriceGross: 11_900_00, discountGross: 2_380_00 }), line({ lineNumber: 2, description: 'Bolsa', quantity: 1, unitPriceGross: 1_000_00, taxCode: 'EXCLUIDO' })];
    const est = creditNoteEstimate(lines, { 1: 1, 2: 5 });
    expect(est).not.toBeNull();
    // 11.900 − 1.190 (mitad del descuento) = 10.710 con IVA; + bolsa 1.000 (acotada a 1 unidad).
    expect(est!.payable).toBe(10_710_00 + 1_000_00);
    expect(est!.ivaTotal).toBe(1_710_00);
    expect(creditNoteEstimate(lines, {})).toBeNull();
  });
});

describe('líneas manuales', () => {
  it('convierte pesos a centavos y reporta errores legibles', () => {
    const l = { ...blankLine(), description: ' Asesoría ', quantity: 2, unitPrice: 50_000, discount: 0 };
    expect(toDraftLine(l)).toEqual({ description: 'Asesoría', quantity: 2, unitPriceGross: 5_000_000, taxCode: 'IVA_19' });
    expect(lineErrors([{ ...blankLine(), quantity: 0 }])).toEqual(expect.arrayContaining(['Línea 1: escribe la descripción.', 'Línea 1: la cantidad debe ser un entero mayor que 0.']));
    expect(lineErrors([{ ...l, discount: 200_000 }])).toEqual(['Línea 1: el descuento supera el valor de la línea.']);
  });
});

describe('acceso por rol y plan', () => {
  it('Propietario, Administrador y Contador emiten; Solo lectura consulta; el resto no ve el módulo', () => {
    const pro = ['eInvoicing'] as const;
    expect(einvoiceAccess('OWNER', [...pro])).toBe('emit');
    expect(einvoiceAccess('ADMIN', [...pro])).toBe('emit');
    expect(einvoiceAccess('ACCOUNTANT', [...pro])).toBe('emit');
    expect(einvoiceAccess('READONLY', [...pro])).toBe('view');
    expect(einvoiceAccess('SELLER', [...pro])).toBe('hidden');
    expect(einvoiceAccess('WAREHOUSE', [...pro])).toBe('hidden');
    expect(einvoiceAccess(null, [...pro])).toBe('hidden');
  });

  it('en planes sin la función muestra la invitación a mejorar', () => {
    expect(einvoiceAccess('OWNER', ['bot'])).toBe('locked');
    expect(einvoiceAccess('ACCOUNTANT', undefined)).toBe('locked');
  });

  it('la navegación y las rutas quedan protegidas por rol y por plan', () => {
    const nav = navItems.find((n) => n.id === 'einvoicing')!;
    expect(nav.feature).toBe('eInvoicing');
    expect(nav.roles).toEqual(['OWNER', 'ADMIN', 'ACCOUNTANT', 'READONLY']);
    const children = einvoicingModule.routes[0]!.children!;
    expect(children.find((r) => r.name === 'einvoice-new')!.meta!.roles).toEqual(['OWNER', 'ADMIN', 'ACCOUNTANT']);
    expect(children.find((r) => r.name === 'einvoicing')!.meta!.roles).toContain('READONLY');
  });
});
