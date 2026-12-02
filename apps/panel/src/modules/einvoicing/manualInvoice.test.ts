import { flushPromises, mount } from '@vue/test-utils';
import { computeInvoice, nitCheckDigit, type RetentionInput, type TaxCode } from '@vendeya/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { pesosToCents } from './api';
import { blankLine, toDraftLine, type LineForm } from './lines';
import {
  addCatalogLine,
  addFreeLine,
  catalogOptions,
  duplicateLine,
  estimateInvoice,
  exactCodeMatch,
  lineGross,
  readinessSteps,
  resolveShortcut,
  summarize,
  summaryDiff,
  validateQuickCustomer,
  emptyQuickCustomer,
  type CatalogProduct,
} from './manualInvoice';

const list = vi.fn();
vi.mock('@/modules/products/api', () => ({ productsApi: { list: (...a: unknown[]) => list(...a) } }));

const line = (description: string, quantity: number | null, unitPrice: number | null, taxCode: TaxCode, discount: number | null = null): LineForm => ({
  ...blankLine(taxCode),
  description,
  quantity,
  unitPrice,
  discount,
});

/** El resumen debe ser exactamente lo que calcula el motor compartido (el mismo del servidor). */
function expectSummaryMatchesEngine(lines: LineForm[], retentions?: RetentionInput) {
  const est = estimateInvoice(lines, retentions);
  expect(est).not.toBeNull();
  const engine = computeInvoice(lines.map(toDraftLine), { retentions });
  expect(est!.totals).toEqual(engine);
  const s = summarize(est!.totals);
  expect(s.lineExtension).toBe(engine.lineExtension);
  expect(s.taxTotal).toBe(engine.taxTotal);
  expect(s.payable).toBe(engine.payable);
  expect(s.taxes.map((t) => [t.id, t.base, t.amount])).toEqual(engine.taxSubtotals.map((t) => [`${t.scheme}-${t.rate}`, t.base, t.tax]));
  expect(s.withholdings.map((w) => [w.id, w.base, w.amount])).toEqual(engine.withholdings.map((w) => [w.scheme, w.base, w.amount]));
  expect(s.withholdingTotal).toBe(engine.withholdingTotal);
  expect(s.netAfterWithholdings).toBe(engine.netAfterWithholdings);
  // Coherencia del resumen: productos − descuentos = total; subtotal + impuestos = total.
  expect(s.gross - s.discounts).toBe(engine.payable);
  expect(s.lineExtension + s.taxTotal).toBe(s.payable);
  // El total de cada línea en la tabla es el bruto del motor.
  lines.forEach((l, i) => expect(lineGross(l)).toBe(engine.lines[i]!.gross));
  return { est: est!, s, engine };
}

describe('estimado local = motor compartido (computeInvoice)', () => {
  it('canasta mixta IVA 19/5/0, excluido e INC 8 con cantidades y descuentos', () => {
    const { s } = expectSummaryMatchesEngine([
      line('Camiseta', 2, 59_900, 'IVA_19', 5_000),
      line('Arroz', 3, 4_200, 'IVA_5'),
      line('Cuaderno', 1, 3_500, 'IVA_0'),
      line('Domicilio', 1, 8_000, 'EXCLUIDO'),
      line('Almuerzo', 4, 18_500, 'INC_8', 2_000),
    ]);
    expect(s.taxes.map((t) => t.label)).toEqual(['IVA 19 %', 'IVA 5 %', 'IVA 0 % (exento)', 'INC 8 %']);
    expect(s.discounts).toBe(7_000_00);
    // Camiseta: 119.800 − 5.000 = 114.800 → base 96.470,59 → 9.647.059 c; IVA 1.832.941 c.
    expect(s.taxes[0]).toMatchObject({ base: 9_647_059, amount: 1_832_941 });
    expect(s.payable).toBe((114_800 + 12_600 + 3_500 + 8_000 + 72_000) * 100);
  });

  it('solo IVA 19 con retenciones informativas', () => {
    const { s } = expectSummaryMatchesEngine([line('Asesoría', 1, 2_380_000, 'IVA_19'), line('Licencia', 3, 119_000, 'IVA_19')], { retefuenteBp: 400, reteivaBp: 1500, reteicaPerMilThousandths: 9660 });
    expect(s.withholdings.map((w) => w.id)).toEqual(['RETEFUENTE', 'RETEIVA', 'RETEICA']);
    expect(s.netAfterWithholdings).toBeLessThan(s.payable);
  });

  it('redondeos al centavo: precios con centavos, 1 centavo y descuentos impares', () => {
    expectSummaryMatchesEngine([
      line('Tornillo', 7, 0.01, 'IVA_19'),
      line('Tuerca', 13, 333.33, 'IVA_19', 0.07),
      line('Arandela', 3, 99.99, 'IVA_5', 0.01),
      line('Café', 9, 1_234.57, 'INC_8', 0.03),
      line('Pan', 11, 0.99, 'EXCLUIDO'),
    ]);
    // 1 centavo con IVA 19 %: base redondeada mitad arriba (0,84 → 1) e impuesto 0.
    const r = estimateInvoice([line('Mínimo', 1, 0.01, 'IVA_19')])!;
    expect(r.totals.lines[0]).toMatchObject({ gross: 1, base: 1, tax: 0 });
  });

  it('canastas aleatorias deterministas coinciden siempre con el motor', () => {
    let seed = 42;
    const rnd = (n: number) => ((seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31) % n);
    const codes: TaxCode[] = ['IVA_19', 'IVA_5', 'IVA_0', 'EXCLUIDO', 'INC_8'];
    for (let k = 0; k < 40; k++) {
      const basket = Array.from({ length: 1 + rnd(8) }, (_, i) => {
        const qty = 1 + rnd(12);
        const price = rnd(500_000) / 100 + rnd(3) * 1000;
        const disc = rnd(3) ? null : Math.floor((price * qty * rnd(50)) / 100) / 100;
        return line(`Ítem ${i}`, qty, price, codes[rnd(5)]!, disc);
      });
      expectSummaryMatchesEngine(basket, rnd(2) ? { retefuenteBp: 250, reteivaBp: 1500 } : undefined);
    }
  });

  it('las líneas incompletas no entran al estimado y se cuentan aparte', () => {
    const r = estimateInvoice([line('Camiseta', 1, 59_900, 'IVA_19'), line('', 1, null, 'IVA_19'), line('Sin precio', 2, null, 'IVA_5')]);
    expect(r!.skipped).toBe(2);
    expect(r!.totals.payable).toBe(5_990_000);
    expect(estimateInvoice([])).toBeNull();
    expect(estimateInvoice([line('', 1, null, 'IVA_19')])).toBeNull();
  });

  it('compara estimado y vista previa del servidor', () => {
    const est = summarize(computeInvoice([toDraftLine(line('A', 1, 11_900, 'IVA_19'))]));
    expect(summaryDiff(est, est)).toEqual([]);
    const server = { ...est, payable: est.payable + 1, taxes: [...est.taxes, { id: 'INC-8', label: 'INC 8 %', base: 100, amount: 8 }] };
    expect(summaryDiff(est, server).map((d) => d.label)).toEqual(['INC 8 %', 'Total']);
  });
});

describe('pesos → centavos', () => {
  it('convierte el precio en pesos (imp. incluido) a centavos enteros', () => {
    expect(pesosToCents(59_900)).toBe(5_990_000);
    expect(pesosToCents(19.99)).toBe(1_999);
    expect(pesosToCents(0.01)).toBe(1);
    expect(pesosToCents('12.345,5')).toBe(1_234_550);
    expect(toDraftLine(line('X', 2, 1_234.57, 'IVA_19', 0.5))).toMatchObject({ unitPriceGross: 123_457, discountGross: 50, quantity: 2 });
  });

  it('el precio de la variante del catálogo (pesos) llega en centavos y vuelve igual en la línea', () => {
    const [o] = catalogOptions([product()]);
    expect(o!.priceCents).toBe(5_990_000);
    const r = addCatalogLine([], o!);
    expect(toDraftLine(r.lines[0]!).unitPriceGross).toBe(5_990_000);
  });
});

function product(over: Partial<CatalogProduct> = {}): CatalogProduct {
  return {
    id: 'p1',
    name: 'Camiseta básica',
    slug: 'camiseta',
    brand: null,
    status: 'ACTIVE',
    featured: false,
    taxRate: 19,
    taxCode: 'IVA_19',
    updatedAt: '',
    category: null,
    thumbUrl: null,
    blurDataUrl: null,
    priceFrom: 59_900,
    variants: [{ id: 'v1', sku: 'CAM-M', title: 'Camiseta básica', barcode: '7701234567890', price: 59_900, salePrice: null, active: true, onHand: 5, available: 5 }],
    ...over,
  };
}

describe('catálogo y lector de códigos de barras', () => {
  const multi = product({
    id: 'p2',
    name: 'Jean',
    taxCode: null,
    taxRate: 5,
    variants: [
      { id: 'j28', sku: 'JEAN-28', title: '28 / Azul', barcode: '7700000000028', price: 120_000, salePrice: null, active: true, onHand: 1, available: 1 },
      { id: 'j30', sku: 'JEAN-30', title: '30 / Azul', barcode: '7700000000030', price: 125_000, salePrice: null, active: true, onHand: 1, available: 1 },
      { id: 'jx', sku: 'JEAN-X', title: 'X', barcode: null, price: 1, salePrice: null, active: false, onHand: 0, available: 0 },
    ],
  });
  const opts = catalogOptions([product(), multi]);

  it('aplana variantes activas con descripción, precio en centavos y tratamiento tributario', () => {
    expect(opts.map((o) => o.description)).toEqual(['Camiseta básica', 'Jean - 28 / Azul', 'Jean - 30 / Azul']);
    expect(opts.map((o) => o.taxCode)).toEqual(['IVA_19', 'IVA_5', 'IVA_5']);
    expect(opts[2]!.priceCents).toBe(12_500_000);
  });

  it('coincide EXACTO por código de barras o SKU (sin mayúsculas), nunca por parte', () => {
    expect(exactCodeMatch(opts, '7700000000030')?.id).toBe('j30');
    expect(exactCodeMatch(opts, ' jean-28 ')?.id).toBe('j28');
    expect(exactCodeMatch(opts, '770000000003')).toBeNull();
    expect(exactCodeMatch(opts, 'JEAN')).toBeNull();
    expect(exactCodeMatch(opts, '')).toBeNull();
  });

  it('escanear agrega la línea y, si ya está, suma una unidad', () => {
    let lines: LineForm[] = [blankLine()];
    let r = addCatalogLine(lines, exactCodeMatch(opts, '7701234567890')!);
    expect(r.incremented).toBe(false);
    lines = r.lines;
    expect(lines).toHaveLength(1); // reemplaza la línea vacía inicial
    expect(lines[0]).toMatchObject({ description: 'Camiseta básica', quantity: 1, unitPrice: 59_900, taxCode: 'IVA_19', sku: 'CAM-M', variantId: 'v1' });
    r = addCatalogLine(lines, exactCodeMatch(opts, '7701234567890')!);
    expect(r.incremented).toBe(true);
    expect(r.key).toBe(lines[0]!.key);
    lines = r.lines;
    expect(lines[0]!.quantity).toBe(2);
    lines = addCatalogLine(lines, exactCodeMatch(opts, 'JEAN-30')!).lines;
    expect(lines.map((l) => l.quantity)).toEqual([2, 1]);
  });

  it('línea libre reutiliza una vacía y duplicar copia sin el vínculo al catálogo', () => {
    const a = addFreeLine([], 'Instalación');
    expect(a.lines).toHaveLength(1);
    expect(a.lines[0]!.description).toBe('Instalación');
    const b = addFreeLine(a.lines);
    expect(b.lines).toHaveLength(2);
    const c = addFreeLine(b.lines, 'Otra');
    expect(c.lines).toHaveLength(2); // usa la vacía
    const withVariant = addCatalogLine([], opts[0]!).lines;
    const d = duplicateLine(withVariant, withVariant[0]!.key);
    expect(d.lines).toHaveLength(2);
    expect(d.lines[1]).toMatchObject({ description: 'Camiseta básica', variantId: undefined });
    expect(d.lines[1]!.key).not.toBe(withVariant[0]!.key);
  });
});

describe('buscador de productos (combobox)', () => {
  beforeEach(() => list.mockReset());

  it('un lector que escribe el código + Enter agrega el producto directo', async () => {
    list.mockResolvedValue({ items: [product()], total: 1, page: 1, pageSize: 8 });
    const { default: ProductSearch } = await import('./components/ProductSearch.vue');
    const w = mount(ProductSearch, { attachTo: document.body });
    const input = w.get('input[role="combobox"]');
    await input.setValue('7701234567890');
    await input.trigger('keydown', { key: 'Enter' });
    await flushPromises();
    expect(w.emitted('pick')?.[0]?.[0]).toMatchObject({ id: 'v1', priceCents: 5_990_000 });
    expect((input.element as HTMLInputElement).value).toBe('');
    w.unmount();
  });

  it('Ctrl+Enter en el buscador crea una línea libre con el texto', async () => {
    const { default: ProductSearch } = await import('./components/ProductSearch.vue');
    const w = mount(ProductSearch);
    const input = w.get('input');
    await input.setValue('Servicio de instalación');
    await input.trigger('keydown', { key: 'Enter', ctrlKey: true });
    expect(w.emitted('free')?.[0]).toEqual(['Servicio de instalación']);
    expect(w.emitted('pick')).toBeUndefined();
  });

  it('sin coincidencia avisa en lugar de inventar una línea', async () => {
    list.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 8 });
    const { default: ProductSearch } = await import('./components/ProductSearch.vue');
    const w = mount(ProductSearch);
    const input = w.get('input');
    await input.setValue('0000000');
    await input.trigger('keydown', { key: 'Enter' });
    await flushPromises();
    expect(w.emitted('notFound')?.[0]).toEqual(['0000000']);
    expect(w.emitted('pick')).toBeUndefined();
  });
});

describe('atajos de teclado', () => {
  const key = (k: string, target: EventTarget | null, mods: Partial<Record<'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey', boolean>> = {}, code = '') =>
    resolveShortcut({ key: k, code, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, target, ...mods });
  const el = (tag: string) => document.createElement(tag);

  it('fuera de campos: / busca, Alt+N agrega línea, Ctrl+Enter emite', () => {
    expect(key('/', document.body)).toBe('focus-search');
    expect(key('n', document.body, { altKey: true }, 'KeyN')).toBe('add-line');
    expect(key('Enter', document.body, { ctrlKey: true })).toBe('emit');
    expect(key('Enter', document.body, { metaKey: true })).toBe('emit');
    expect(key('Escape', document.body)).toBe('escape');
    expect(key('a', document.body)).toBeNull();
    expect(key('Enter', document.body)).toBeNull();
  });

  it('no se disparan mientras se escribe donde chocan', () => {
    expect(key('/', el('input'))).toBeNull();
    expect(key('/', el('textarea'))).toBeNull();
    expect(key('/', el('select'))).toBeNull();
    const editable = el('div');
    editable.contentEditable = 'true';
    Object.defineProperty(editable, 'isContentEditable', { value: true });
    expect(key('/', editable)).toBeNull();
    // En un área de texto Alt+N puede escribir caracteres (macOS): no se intercepta.
    expect(key('˜', el('textarea'), { altKey: true }, 'KeyN')).toBeNull();
    expect(key('n', editable, { altKey: true }, 'KeyN')).toBeNull();
    // Ctrl+Enter dentro del buscador de productos lo maneja el buscador (agrega línea libre).
    const scope = el('div');
    scope.dataset.shortcutScope = 'product-search';
    const search = el('input');
    scope.appendChild(search);
    expect(key('Enter', search, { ctrlKey: true })).toBeNull();
    // En otros campos Ctrl+Enter no escribe nada, así que sí lleva a la vista previa / emisión.
    expect(key('Enter', el('input'), { ctrlKey: true })).toBe('emit');
  });
});

describe('alta rápida de cliente', () => {
  const base = { ...emptyQuickCustomer(), name: 'Moda Andina SAS', email: 'facturas@moda.co', phone: '300 123 4567' };

  it('NIT: solo dígitos y DV calculado en vivo con el algoritmo DIAN', () => {
    const bad = validateQuickCustomer({ ...base, idType: 'NIT', personType: 'JURIDICA', idNumber: '90012A456' });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors.idNumber).toMatch(/solo dígitos/);
    const ok = validateQuickCustomer({ ...base, idType: 'NIT', personType: 'JURIDICA', idNumber: '800197268', cityCode: '05001' });
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.fiscal.dv).toBe(4);
      expect(ok.fiscal.dv).toBe(nitCheckDigit('800197268'));
      expect(ok.fiscal).toMatchObject({ idType: 'NIT', idNumber: '800197268', personType: 'JURIDICA', cityCode: '05001', email: 'facturas@moda.co' });
      expect(ok.customer).toEqual({ name: 'Moda Andina SAS', phone: '300 123 4567', email: 'facturas@moda.co', document: '800197268' });
    }
  });

  it('exige nombre, correo y celular válidos; el municipio es opcional pero de 5 dígitos', () => {
    const r = validateQuickCustomer({ ...base, idType: 'CC', idNumber: '1020304050', name: 'A', email: 'no', phone: '12', cityCode: '123' });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors.name).toBeTruthy();
      expect(r.errors.email).toBe('Escribe un correo válido');
      expect(r.errors.phone).toBe('Escribe un celular válido');
      expect(r.errors.cityCode).toMatch(/DANE/);
    }
    const ok = validateQuickCustomer({ ...base, idType: 'CC', idNumber: '1020304050' });
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.fiscal.dv).toBeUndefined();
  });
});

describe('aviso de habilitación', () => {
  it('lleva cada pendiente a su pantalla exacta', () => {
    const steps = readinessSteps([
      'Completa los datos fiscales del comercio (documento, razón social, régimen y correo de facturación).',
      'Indica el municipio del comercio (código DANE de 5 dígitos).',
      'Registra y activa una resolución de numeración de facturación electrónica.',
      'Falta la clave técnica de la resolución de numeración.',
      'Configura las credenciales del proveedor tecnológico.',
      'Otra cosa',
    ]);
    // Los datos del emisor se completan en Configuración › Datos fiscales (el campo exacto); el proveedor, en Facturación.
    expect(steps.map((s) => (s.to as { name: string }).name)).toEqual([
      'settings-fiscal',
      'settings-fiscal',
      'einvoicing-resolutions',
      'einvoicing-resolutions',
      'einvoicing-settings',
      'einvoicing-enablement',
    ]);
    expect((steps[1]!.to as { query: { campo: string } }).query.campo).toBe('cityCode');
    expect((steps[0]!.to as { query: { campo: string } }).query.campo).toBe('nit');
  });
});
