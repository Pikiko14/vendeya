import type { NestExpressApplication } from '@nestjs/platform-express';
import { computeInvoice, type InvoiceLineInput } from '@vendeya/shared';
import request from 'supertest';
import { auth, createTestApp, registerMerchant, setPlan, TestMerchant } from './helpers';

/**
 * El panel muestra un estimado instantáneo con `computeInvoice` (shared); la vista previa del
 * servidor es la fuente de verdad. Ambos deben coincidir al centavo para cualquier canasta.
 */
describe('Factura manual: estimado del panel = vista previa del servidor', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  let m: TestMerchant;

  beforeAll(async () => {
    app = await createTestApp();
    http = request(app.getHttpServer());
    m = await registerMerchant(app, 'Estimados');
    await setPlan(app, m.merchantId, 'PRO');
    await http
      .put('/api/einvoicing/settings')
      .set(auth(m.token))
      .send({ party: { personType: 'JURIDICA', idType: 'NIT', idNumber: '900123456', name: 'Estimados SAS', regime: 'RESPONSABLE_IVA', responsibilities: ['O-13'], email: 'f@estimados.test', address: 'Cra. 1 # 2-3', cityCode: '11001' } })
      .expect(200);
    await http
      .post('/api/einvoicing/resolutions')
      .set(auth(m.token))
      .send({ documentType: 'INVOICE', resolutionNumber: '18764000009999', prefix: 'EST', rangeFrom: 1, rangeTo: 1000, validFrom: '2026-01-01', validTo: '2030-12-31', technicalKey: 'fc8eac422eba16e22ffd8c6f94b3f40a6e38162c' })
      .expect(201);
  });
  afterAll(() => app.close());

  const baskets: Array<{ name: string; lines: InvoiceLineInput[]; retentions?: { retefuenteBp?: number; reteivaBp?: number; reteicaPerMilThousandths?: number } }> = [
    { name: 'IVA 19 simple', lines: [{ description: 'Camiseta', quantity: 1, unitPriceGross: 4_500_000, taxCode: 'IVA_19' }] },
    {
      name: 'mezcla con descuentos y redondeos',
      lines: [
        { description: 'Audífonos', quantity: 3, unitPriceGross: 1_000, discountGross: 7, taxCode: 'IVA_19' },
        { description: 'Arroz', quantity: 7, unitPriceGross: 333, taxCode: 'EXCLUIDO' },
        { description: 'Cuaderno', quantity: 1, unitPriceGross: 999, taxCode: 'IVA_0' },
        { description: 'Pan', quantity: 2, unitPriceGross: 1_050, taxCode: 'IVA_5' },
        { description: 'Almuerzo', quantity: 2, unitPriceGross: 3_240_000, discountGross: 15_001, taxCode: 'INC_8' },
      ],
    },
    {
      name: 'B2B con retenciones',
      lines: [{ description: 'Mercancía al por mayor', quantity: 13, unitPriceGross: 18_313_300, taxCode: 'IVA_19' }],
      retentions: { retefuenteBp: 250, reteivaBp: 1500, reteicaPerMilThousandths: 9660 },
    },
    { name: 'centavos impares', lines: Array.from({ length: 9 }, (_, i) => ({ description: `Ítem ${i + 1}`, quantity: i + 1, unitPriceGross: 12_345 + i * 7, taxCode: i % 2 ? 'IVA_19' : 'IVA_5' }) as InvoiceLineInput) },
  ];

  for (const b of baskets) {
    it(`coincide al centavo: ${b.name}`, async () => {
      const server = (
        await http
          .post('/api/einvoicing/invoices/preview')
          .set(auth(m.token))
          .send({ lines: b.lines, finalConsumer: true, paymentMeans: 'CASH', ...(b.retentions ? { retentions: b.retentions } : {}) })
          .expect((r) => {
            if (r.status !== 200 && r.status !== 201) throw new Error(`${r.status} ${JSON.stringify(r.body)}`);
          })
      ).body;
      const local = computeInvoice(b.lines, { retentions: b.retentions });
      expect(server.payable).toBe(local.payable);
      expect(server.lineExtension).toBe(local.lineExtension);
      expect(server.taxTotal).toBe(local.taxTotal);
      expect(server.ivaTotal).toBe(local.ivaTotal);
      expect(server.incTotal).toBe(local.incTotal);
      expect(server.lines.map((l: { base: number; tax: number }) => [l.base, l.tax])).toEqual(local.lines.map((l) => [l.base, l.tax]));
      expect(server.taxSubtotals.map((t: { scheme: string; rate: number; base: number; tax: number }) => [t.scheme, t.rate, t.base, t.tax])).toEqual(local.taxSubtotals.map((t) => [t.scheme, t.rate, t.base, t.tax]));
      // Las retenciones del servidor aplican la base mínima en UVT del año: el panel la conoce por /fiscal-years.
      if (!b.retentions) expect(server.withholdings ?? []).toEqual([]);
    });
  }
});
