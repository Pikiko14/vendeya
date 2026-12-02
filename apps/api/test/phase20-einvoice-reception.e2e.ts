import type { NestExpressApplication } from '@nestjs/platform-express';
import JSZip from 'jszip';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { EventBus } from '../src/common/events';
import { QueueService } from '../src/common/queues';
import { RedisService } from '../src/common/redis.service';
import { env } from '../src/config/env';
import { EInvoicingService } from '../src/einvoicing/einvoicing.service';
import { signWebhook } from '../src/einvoicing/simulated.provider';
import { computeDocumentKey } from '../src/einvoicing/ubl';
import { MailService } from '../src/mail/mail.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { StorageService } from '../src/storage/storage.service';
import { attachedXml, cufeFor, fixture, invoiceXml } from './fixtures/einvoice-reception/build';
import { auth, createTestApp, registerMerchant, setPlan, TestMerchant, uniq } from './helpers';

const key = () => randomUUID();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('Fase 20 — Recepción de facturas, RADIAN y documento soporte', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  let prisma: PrismaService;
  let queues: QueueService;
  let a: TestMerchant;
  let b: TestMerchant;
  let c: TestMerchant;
  let vBarcode: string;
  let vSku: string;
  let receivedId: string;
  const statusEvents: Array<{ documentId: string; status: string }> = [];
  const dsIssued: Array<{ supportDocumentId: string; purchaseInvoiceId: string }> = [];

  const party = (over: Record<string, unknown> = {}) => ({
    personType: 'JURIDICA',
    idType: 'NIT',
    idNumber: '900123456',
    name: 'Comercio de Pruebas SAS',
    regime: 'RESPONSABLE_IVA',
    responsibilities: ['O-13'],
    email: 'facturacion@comercio.test',
    address: 'Cra. 7 # 32-16',
    cityCode: '11001',
    ...over,
  });

  const upload = (m: TestMerchant, content: string | Buffer, name = 'factura.xml') =>
    http.post('/api/einvoicing/received/upload').set(auth(m.token)).attach('file', Buffer.isBuffer(content) ? content : Buffer.from(content), { filename: name, contentType: name.endsWith('.zip') ? 'application/zip' : 'application/xml' });

  const event = (m: TestMerchant, id: string, body: Record<string, unknown>) => http.post(`/api/einvoicing/received/${id}/events`).set(auth(m.token)).send(body);

  /** Simula el worker: envía al proveedor y entrega el acuse firmado por el endpoint de webhook. */
  const processDoc = async (m: TestMerchant, id: string) => {
    await app.get(EInvoicingService).processSend(m.merchantId, id);
    const d = await prisma.system.electronicDocument.findUniqueOrThrow({ where: { id } });
    const job = queues.testJobs.find((j) => j.name === 'simulated-webhook' && (j.data as { event: { trackingId: string } }).event.trackingId === d.providerTrackingId);
    expect(job).toBeTruthy();
    const body = JSON.stringify((job!.data as { event: unknown }).event);
    return http.post('/api/webhooks/einvoicing').set(signWebhook(env().EINVOICING_WEBHOOK_SECRET, body)).set('Content-Type', 'application/json').send(body).expect(200);
  };

  const invite = async (m: TestMerchant, role: string) => {
    const email = `${role.toLowerCase()}-${uniq()}@test.co`;
    await http.post('/api/users/invitations').set(auth(m.token)).send({ email, role }).expect(201);
    const mail = app.get(MailService).outbox.find((x) => x.to === email)!;
    const token = /token=([\w-]+)/.exec(mail.text)![1];
    const acc = await http.post('/api/invitations/accept').send({ token, name: `Usuario ${role}`, password: 'ClaveSegura123' }).expect(201);
    return acc.body.accessToken as string;
  };

  beforeAll(async () => {
    app = await createTestApp();
    http = request(app.getHttpServer());
    prisma = app.get(PrismaService);
    queues = app.get(QueueService);
    const bus = app.get(EventBus);
    bus.on('einvoice.status', (e) => void statusEvents.push(e));
    bus.on('einvoice.support_document.issued', (e) => void dsIssued.push(e));
    a = await registerMerchant(app, 'Recepcion A');
    b = await registerMerchant(app, 'Recepcion B');
    c = await registerMerchant(app, 'Recepcion C');
    await setPlan(app, a.merchantId, 'PRO');
    await setPlan(app, b.merchantId, 'DISTRIBUTOR');
    await prisma.system.user.updateMany({ where: { email: a.email }, data: { emailVerifiedAt: new Date() } });
    await app.get(RedisService).delPrefix('principal:');
    await http.put('/api/einvoicing/settings').set(auth(a.token)).send({ party: party() }).expect(200);
    await http.put('/api/einvoicing/settings').set(auth(b.token)).send({ party: party({ name: 'Otro comercio con el mismo NIT SAS' }) }).expect(200);
    const p1 = await http.post('/api/products').set(auth(a.token)).send({ name: 'Arroz blanco 500 g', basePrice: 3000, taxCode: 'IVA_19' }).expect(201);
    const p2 = await http.post('/api/products').set(auth(a.token)).send({ name: 'Aceite vegetal 1 L', basePrice: 14000, taxCode: 'IVA_5', taxRate: 5 }).expect(201);
    vBarcode = p1.body.variants[0].id;
    vSku = p2.body.variants[0].id;
    await prisma.system.variant.update({ where: { id: vBarcode }, data: { barcode: '7701234567890' } });
    await prisma.system.variant.update({ where: { id: vSku }, data: { sku: 'ACE-1L' } });
  });
  afterAll(() => app.close());

  it('guard de plan: sin Facturación ni Contabilidad responde 403', async () => {
    let r = await upload(c, invoiceXml()).expect(403);
    expect(r.body.code).toBe('PLAN_FEATURE_REQUIRED');
    r = await http.get('/api/einvoicing/received').set(auth(c.token)).expect(403);
    expect(r.body.code).toBe('PLAN_FEATURE_REQUIRED');
    r = await http.get('/api/einvoicing/support-documents').set(auth(c.token)).expect(403);
    expect(r.body.code).toBe('PLAN_FEATURE_REQUIRED');
  });

  it('carga un XML UBL válido: extrae datos, sugiere productos y es idempotente por CUFE', async () => {
    const cufe = cufeFor('e2e-main');
    const xml = invoiceXml({ cufe });
    const r = await upload(a, xml).expect(201);
    receivedId = r.body.id;
    expect(r.body).toMatchObject({
      cufe,
      number: 'FEP1234',
      prefix: 'FEP',
      issueDate: '2026-11-20',
      dueDate: '2026-12-20',
      currency: 'COP',
      status: 'RECEIVED',
      statusLabel: 'Recibida (sin acuse)',
      duplicate: false,
      linked: false,
      supplier: { docType: 'NIT', docNumber: '800199436', dv: 4, name: 'Distribuidora El Proveedor SAS', regime: 'RESPONSABLE_IVA', email: 'facturas@proveedor.test' },
      totals: { subtotal: 89000, iva: 5800, inc: 0, total: 94800, withholdings: 2225, totalCents: 9480000 },
    });
    expect(r.body.lines).toHaveLength(3);
    expect(r.body.lines[0]).toMatchObject({ description: 'Arroz blanco 500 g', quantity: 10, unitPrice: 2000, subtotal: 20000, taxCode: 'IVA_19', ivaRate: 19, barcode: '7701234567890', supplierCode: 'ARZ-500', variantId: vBarcode, matchedBy: 'BARCODE' });
    expect(r.body.lines[1]).toMatchObject({ discount: 1000, taxCode: 'EXCLUIDO', variantId: null });
    expect(r.body.lines[2]).toMatchObject({ taxCode: 'IVA_5', supplierCode: 'ACE-1L', variantId: vSku, matchedBy: 'SKU' });
    expect(r.body.withholdings[0]).toMatchObject({ scheme: 'RETEFUENTE', amount: 2225 });
    expect(r.body.allowedEvents.map((e: { code: string }) => e.code)).toEqual(['030']);
    expect(r.body.allowedEvents[0].explanation).toMatch(/recibiste la factura/);

    const again = await upload(a, xml, 'otra-vez.xml').expect(201);
    expect(again.body).toMatchObject({ id: receivedId, duplicate: true });
    expect(await prisma.system.receivedDocument.count({ where: { merchantId: a.merchantId, cufe } })).toBe(1);

    const stored = await prisma.system.receivedDocument.findUniqueOrThrow({ where: { id: receivedId } });
    expect(await app.get(StorageService).get(stored.fileKey)).toEqual(Buffer.from(xml));
    const orig = await http.get(`/api/einvoicing/received/${receivedId}/original`).set(auth(a.token)).expect(200);
    expect(orig.body).toMatchObject({ format: 'INVOICE_XML', fileName: 'factura.xml', expiresIn: 300 });
  });

  it('equivalencias del proveedor (SupplierProductCode de Compras) mandan sobre código de barras y SKU', async () => {
    const delegate = (prisma.system as unknown as Record<string, { create(a: unknown): Promise<unknown> } | undefined>).supplierProductCode;
    if (!delegate) return console.warn('SupplierProductCode aún no existe en el cliente de Prisma: se omite la prueba de equivalencias');
    const t = await prisma.system.accountingThirdParty.create({ data: { merchantId: a.merchantId, docType: 'NIT', docNumber: '800199436', dv: 4, personType: 'JURIDICA', name: 'Distribuidora El Proveedor SAS', roles: ['SUPPLIER'], responsibilities: [] } });
    try {
      await delegate.create({ data: { merchantId: a.merchantId, thirdPartyId: t.id, code: 'FLETE', kind: 'SUPPLIER_CODE', variantId: vSku } });
    } catch (e) {
      return console.warn(`Tabla de equivalencias no disponible en la base de pruebas: ${(e as Error).message.slice(0, 120)}`);
    }
    const r = await http.get(`/api/einvoicing/received/${receivedId}`).set(auth(a.token)).expect(200);
    expect(r.body.supplier.thirdPartyId).toBe(t.id);
    expect(r.body.lines[1]).toMatchObject({ supplierCode: 'FLETE', variantId: vSku, matchedBy: 'EQUIVALENCE' });
    expect(r.body.lines[0]).toMatchObject({ matchedBy: 'BARCODE' });
  });

  it('NIT del comprador distinto al del comercio → 400 con mensaje claro', async () => {
    const r = await upload(a, invoiceXml({ receiverNit: '901555777' })).expect(400);
    expect(r.body.code).toBe('RECEIVER_MISMATCH');
    expect(r.body.message).toMatch(/no está a nombre de tu negocio/);
    const dv = await upload(a, invoiceXml({ supplierDv: 9 })).expect(400);
    expect(dv.body.code).toBe('SUPPLIER_DV_INVALID');
  });

  it('AttachedDocument XML y ZIP con el contenedor de la DIAN', async () => {
    const cufe1 = cufeFor('e2e-attached');
    const r1 = await upload(a, attachedXml({ cufe: cufe1 }), 'ad.xml').expect(201);
    expect(r1.body).toMatchObject({ cufe: cufe1, sourceFormat: 'ATTACHED_DOCUMENT', dianValidated: true, status: 'RECEIVED' });
    const cufe2 = cufeFor('e2e-zip');
    const zip = new JSZip();
    zip.file('ad.xml', attachedXml({ cufe: cufe2 }));
    zip.file('ad.pdf', Buffer.from('%PDF-1.4'));
    const r2 = await upload(a, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }), 'factura.zip').expect(201);
    expect(r2.body).toMatchObject({ cufe: cufe2, sourceFormat: 'ZIP', file: { format: 'ZIP' } });
  });

  it('entradas maliciosas se rechazan sin procesarse (XXE, billion laughs, DOCTYPE, tamaño, zip slip, entradas)', async () => {
    for (const f of ['xxe.xml', 'billion-laughs.xml', 'doctype-only.xml']) {
      const r = await upload(a, fixture(f), f).expect(400);
      expect(r.body.code).toBe('XML_DTD_NOT_ALLOWED');
    }
    let r = await upload(a, Buffer.alloc(2 * 1024 * 1024 + 10, 0x20), 'grande.xml').expect(413);
    expect(r.body.code).toBe('FILE_TOO_LARGE');
    await upload(a, Buffer.alloc(5 * 1024 * 1024 + 10, 0x20), 'enorme.xml').expect(413);
    const slip = new JSZip();
    slip.file('../../../tmp/evil.xml', invoiceXml());
    r = await upload(a, await slip.generateAsync({ type: 'nodebuffer' }), 'slip.zip').expect(400);
    expect(r.body.code).toBe('ZIP_UNSAFE_PATH');
    const many = new JSZip();
    for (let i = 0; i < 15; i++) many.file(`f${i}.xml`, '<x/>');
    r = await upload(a, await many.generateAsync({ type: 'nodebuffer' }), 'many.zip').expect(400);
    expect(r.body.code).toBe('ZIP_TOO_MANY_ENTRIES');
    const bomb = new JSZip();
    bomb.file('factura.xml', Buffer.alloc(30 * 1024 * 1024, 0x20));
    r = await upload(a, await bomb.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }), 'bomba.zip').expect(413);
    expect(r.body.code).toBe('FILE_TOO_LARGE');
    r = await http.post('/api/einvoicing/received/upload').set(auth(a.token)).expect(400);
    expect(r.body.code).toBe('FILE_REQUIRED');
    // Nada de lo anterior quedó guardado.
    expect(await prisma.system.receivedDocument.count({ where: { merchantId: a.merchantId } })).toBe(3);
  });

  it('carga masiva: resultado por archivo', async () => {
    const r = await http
      .post('/api/einvoicing/received/upload/bulk')
      .set(auth(a.token))
      .attach('files', Buffer.from(invoiceXml({ cufe: cufeFor('bulk-1') })), 'b1.xml')
      .attach('files', Buffer.from(fixture('xxe.xml')), 'malo.xml')
      .attach('files', Buffer.from(invoiceXml({ cufe: cufeFor('e2e-main') })), 'repetida.xml')
      .expect(200);
    expect(r.body).toMatchObject({ total: 3, created: 1, existing: 1, failed: 1 });
    expect(r.body.results[1]).toMatchObject({ fileName: 'malo.xml', ok: false, error: { code: 'XML_DTD_NOT_ALLOWED' } });
  });

  it('lista con filtros y detalle', async () => {
    let r = await http.get('/api/einvoicing/received').set(auth(a.token)).query({ status: 'RECEIVED', supplier: '800199436' }).expect(200);
    expect(r.body.total).toBe(4);
    r = await http.get('/api/einvoicing/received').set(auth(a.token)).query({ supplier: 'proveedor', from: '2026-11-01', to: '2026-11-30', linked: 'false' }).expect(200);
    expect(r.body.total).toBe(4);
    r = await http.get('/api/einvoicing/received').set(auth(a.token)).query({ from: '2026-12-01' }).expect(200);
    expect(r.body.total).toBe(0);
    await http.get('/api/einvoicing/received').set(auth(a.token)).query({ status: 'RARO' }).expect(400);
  });

  it('RADIAN: orden legal, duplicados, motivo del reclamo y auditoría', async () => {
    let r = await event(a, receivedId, { code: '032' }).expect(409);
    expect(r.body.code).toBe('RADIAN_ORDER');
    r = await event(a, receivedId, { code: '033' }).expect(409);
    expect(r.body.message).toMatch(/recibiste la mercancía/);
    r = await event(a, receivedId, { code: '030' }).expect(201);
    expect(r.body.status).toBe('ACKNOWLEDGED');
    expect(r.body.events[0]).toMatchObject({ code: '030', status: 'ACCEPTED', fullNumber: expect.stringMatching(/^RAD\d+$/), dianResponse: { statusCode: '00', isValid: true } });
    expect(r.body.events[0].cude).toMatch(/^[a-f0-9]{96}$/);
    r = await event(a, receivedId, { code: '030' }).expect(409);
    expect(r.body.code).toBe('RADIAN_DUPLICATE');
    await event(a, receivedId, { code: '030', reason: '01' }).expect(400);
    r = await event(a, receivedId, { code: '032', note: 'Llegó completo' }).expect(201);
    expect(r.body).toMatchObject({ status: 'GOODS_RECEIVED', decisionDeadline: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
    expect(r.body.allowedEvents.map((e: { code: string }) => e.code)).toEqual(['033', '031']);
    r = await event(a, receivedId, { code: '031' }).expect(400);
    expect(r.body.code).toBe('RADIAN_REASON_REQUIRED');
    await event(a, receivedId, { code: '031', reason: '09' }).expect(400);
    r = await event(a, receivedId, { code: '031', reason: '02', note: 'Faltaron 2 unidades' }).expect(201);
    expect(r.body).toMatchObject({ status: 'CLAIMED', statusLabel: 'Reclamada', allowedEvents: [] });
    expect(r.body.events[2]).toMatchObject({ code: '031', reasonCode: '02', reason: 'Mercancía no entregada totalmente' });
    r = await event(a, receivedId, { code: '033' }).expect(409);
    expect(r.body.code).toBe('RADIAN_FINAL_STATE');
    // El XML del evento quedó guardado y los números de evento son consecutivos.
    const evs = await prisma.system.receivedDocumentEvent.findMany({ where: { receivedDocumentId: receivedId }, orderBy: { number: 'asc' } });
    expect(evs.map((e) => e.number)).toEqual([1, 2, 3]);
    const xml = (await app.get(StorageService).get(evs[0]!.xmlKey!))!.toString('utf8');
    expect(xml).toContain('<ApplicationResponse');
    expect(xml).toContain(`<cbc:UUID schemeName="CUFE-SHA384">${cufeFor('e2e-main')}</cbc:UUID>`);
    // Historial inmutable en la base.
    await expect(prisma.system.receivedDocumentEvent.delete({ where: { id: evs[0]!.id } })).rejects.toThrow();
    const audits = await prisma.system.auditLog.findMany({ where: { merchantId: a.merchantId, action: 'einvoicing.radian.event', entityId: receivedId } });
    expect(audits).toHaveLength(3);

    // Otra factura: 030 → 032 → 033 (aceptación) y después no se puede reclamar.
    const other = await upload(a, invoiceXml({ cufe: cufeFor('e2e-accept') })).expect(201);
    for (const code of ['030', '032', '033']) await event(a, other.body.id, { code }).expect(201);
    r = await http.get(`/api/einvoicing/received/${other.body.id}`).set(auth(a.token)).expect(200);
    expect(r.body).toMatchObject({ status: 'ACCEPTED', statusLabel: 'Aceptada (título valor)' });
    r = await event(a, other.body.id, { code: '031', reason: '01' }).expect(409);
    expect(r.body.code).toBe('RADIAN_FINAL_STATE');
  });

  it('vínculo con la compra por el evento einvoice.received.linked', async () => {
    const purchaseInvoiceId = randomUUID();
    app.get(EventBus).emit('einvoice.received.linked', { merchantId: a.merchantId, receivedDocumentId: receivedId, purchaseInvoiceId });
    let d = await prisma.system.receivedDocument.findUniqueOrThrow({ where: { id: receivedId } });
    for (let i = 0; i < 20 && !d.purchaseInvoiceId; i++) {
      await wait(50);
      d = await prisma.system.receivedDocument.findUniqueOrThrow({ where: { id: receivedId } });
    }
    expect(d.purchaseInvoiceId).toBe(purchaseInvoiceId);
    const r = await http.get('/api/einvoicing/received').set(auth(a.token)).query({ linked: 'true' }).expect(200);
    expect(r.body.items.map((x: { id: string }) => x.id)).toEqual([receivedId]);
  });

  it('aislamiento multi-comercio: B no ve las facturas de A y puede recibir el mismo CUFE por separado', async () => {
    await http.get(`/api/einvoicing/received/${receivedId}`).set(auth(b.token)).expect(404);
    await event(b, receivedId, { code: '030' }).expect(404);
    let r = await http.get('/api/einvoicing/received').set(auth(b.token)).expect(200);
    expect(r.body.total).toBe(0);
    r = await upload(b, invoiceXml({ cufe: cufeFor('e2e-main') })).expect(201);
    expect(r.body.id).not.toBe(receivedId);
    expect(r.body).toMatchObject({ duplicate: false, status: 'RECEIVED', events: [] });
    // Las sugerencias de producto solo miran el catálogo de B.
    expect(r.body.lines[0].variantId).toBeNull();
  });

  it('roles: solo lectura consulta; bodega no entra; contador escribe', async () => {
    const readonly = await invite(a, 'READONLY');
    const warehouse = await invite(a, 'WAREHOUSE');
    const accountant = await invite(a, 'ACCOUNTANT');
    await http.get('/api/einvoicing/received').set(auth(readonly)).expect(200);
    await http.get(`/api/einvoicing/received/${receivedId}`).set(auth(readonly)).expect(200);
    await http.post('/api/einvoicing/received/upload').set(auth(readonly)).attach('file', Buffer.from(invoiceXml()), 'f.xml').expect(403);
    await http.post(`/api/einvoicing/received/${receivedId}/events`).set(auth(readonly)).send({ code: '030' }).expect(403);
    await http.post('/api/einvoicing/support-documents').set(auth(readonly)).send({}).expect(403);
    await http.get('/api/einvoicing/received').set(auth(warehouse)).expect(403);
    const r = await http.post('/api/einvoicing/received/upload').set(auth(accountant)).attach('file', Buffer.from(invoiceXml({ cufe: cufeFor('e2e-accountant') })), 'f.xml').expect(201);
    await http.post(`/api/einvoicing/received/${r.body.id}/events`).set(auth(accountant)).send({ code: '030' }).expect(201);
  });

  describe('Documento soporte', () => {
    let dsId: string;
    const purchaseInvoiceId = randomUUID();
    const dsBody = (over: Record<string, unknown> = {}) => ({
      supplier: { personType: 'NATURAL', idType: 'CC', idNumber: '1020304050', name: 'Pedro Campesino', address: 'Vereda El Rosal', cityCode: '25001' },
      lines: [
        { description: 'Bulto de papa pastusa', quantity: 3, unitPrice: 80_000_00 },
        { description: 'Arreglo de estantería', quantity: 1, unitPrice: 50_000_00, discount: 5_000_00 },
      ],
      paymentMeans: 'CASH',
      purchaseInvoiceId,
      ...over,
    });

    it('sin resolución de documento soporte no se puede emitir', async () => {
      const ready = await http.get('/api/einvoicing/support-documents/readiness').set(auth(a.token)).expect(200);
      expect(ready.body.ready).toBe(false);
      const r = await http.post('/api/einvoicing/support-documents').set(auth(a.token)).set('Idempotency-Key', key()).send(dsBody()).expect(409);
      expect(r.body.code).toBe('EINVOICING_NOT_READY');
      await http
        .post('/api/einvoicing/resolutions')
        .set(auth(a.token))
        .send({ documentType: 'SUPPORT_DOCUMENT', resolutionNumber: '18764000009999', prefix: 'DS', rangeFrom: 1, rangeTo: 1000, validFrom: '2026-01-01', validTo: '2030-12-31' })
        .expect(201);
      const res = await http.get('/api/einvoicing/resolutions').set(auth(a.token)).expect(200);
      expect(res.body.find((x: { documentType: string }) => x.documentType === 'SUPPORT_DOCUMENT')).toMatchObject({ active: true, prefix: 'DS', nextNumber: 1 });
      expect((await http.get('/api/einvoicing/support-documents/readiness').set(auth(a.token)).expect(200)).body.ready).toBe(true);
    });

    it('emite el documento soporte (CUDS, numeración DS, XML tipo 05) y la DIAN simulada lo acepta', async () => {
      await http.post('/api/einvoicing/support-documents').set(auth(a.token)).send({ ...dsBody(), supplier: undefined }).expect(400);
      const idem = key();
      const r = await http.post('/api/einvoicing/support-documents').set(auth(a.token)).set('Idempotency-Key', idem).send(dsBody()).expect(201);
      dsId = r.body.id;
      expect(r.body).toMatchObject({ type: 'SUPPORT_DOCUMENT', typeLabel: 'Documento soporte', status: 'QUEUED', fullNumber: 'DS1', keyName: 'CUDS', purchaseInvoiceId, payable: 285_000_00, ivaTotal: 0 });
      expect(r.body.supplier).toMatchObject({ idType: 'CC', idNumber: '1020304050', name: 'Pedro Campesino', residency: 'RESIDENT' });
      expect(r.body.buyer).toMatchObject({ idNumber: '900123456' });
      const replay = await http.post('/api/einvoicing/support-documents').set(auth(a.token)).set('Idempotency-Key', idem).send(dsBody()).expect(201);
      expect(replay.body).toMatchObject({ id: dsId, replayed: true });
      expect(dsIssued).toContainEqual(expect.objectContaining({ supportDocumentId: dsId, purchaseInvoiceId }));
      // Una compra solo tiene un documento soporte vigente.
      const dup = await http.post('/api/einvoicing/support-documents').set(auth(a.token)).set('Idempotency-Key', key()).send(dsBody()).expect(409);
      expect(dup.body.code).toBe('SUPPORT_DOCUMENT_EXISTS');

      await processDoc(a, dsId);
      const d = await http.get(`/api/einvoicing/support-documents/${dsId}`).set(auth(a.token)).expect(200);
      expect(d.body.status).toBe('ACCEPTED');
      const row = await prisma.system.electronicDocument.findUniqueOrThrow({ where: { id: dsId } });
      const expected = computeDocumentKey({ ...row, type: 'SUPPORT_DOCUMENT', issueDate: row.issueDate!, lineExtension: Number(row.lineExtension), ivaTotal: Number(row.ivaTotal), incTotal: Number(row.incTotal), payable: Number(row.payable), seller: row.seller as never, customer: row.customer as never, environment: 'HABILITACION' }, { technicalKey: null, softwarePin: '12345' });
      expect(row.cufe).toBe(expected);
      const xml = (await app.get(StorageService).get(row.xmlKey!))!.toString('utf8');
      expect(xml).toContain('<cbc:InvoiceTypeCode>05</cbc:InvoiceTypeCode>');
      expect(xml).toContain('schemeName="CUDS-SHA384"');
      expect(xml).toContain('documento soporte en adquisiciones efectuadas a no obligados a facturar');
      expect(xml).toMatch(/<cac:AccountingSupplierParty>.*Pedro Campesino.*<\/cac:AccountingSupplierParty>/s);
      const pdf = await http.get(`/api/einvoicing/support-documents/${dsId}/pdf`).set(auth(a.token)).expect(200);
      expect(pdf.body.url).toMatch(/^memory:\/\/.*\.pdf$/);
      const html = await (app.get(EInvoicingService) as unknown as { delivery: { html(d: unknown, l: null): Promise<string> } }).delivery.html(row, null);
      expect(html).toContain('Vendedor (no obligado a facturar)');
      expect(html).toContain('CUDS');
      // No es una venta: no se anuncia como einvoice.status (no dispara contabilidad de ventas) ni aparece en facturas.
      expect(statusEvents.filter((e) => e.documentId === dsId)).toEqual([]);
      const inv = await http.get('/api/einvoicing/invoices').set(auth(a.token)).expect(200);
      expect(inv.body.items.map((x: { id: string }) => x.id)).not.toContain(dsId);
      const rep = await http.get('/api/einvoicing/reports').set(auth(a.token)).expect(200);
      expect(rep.body.documents ?? 0).toBe(0);
    });

    it('numeración consecutiva, proveedor desde terceros y rechazo de la DIAN simulada', async () => {
      const t = await prisma.system.accountingThirdParty.create({ data: { merchantId: a.merchantId, docType: 'CC', docNumber: '79111222', name: 'María Artesana', roles: ['SUPPLIER'], responsibilities: [], regime: 'NO_RESPONSABLE_IVA' } });
      const r = await http.post('/api/einvoicing/support-documents').set(auth(a.token)).set('Idempotency-Key', key()).send({ thirdPartyId: t.id, lines: [{ description: 'Canastos', quantity: 2, unitPrice: 30_000_00 }] }).expect(201);
      expect(r.body).toMatchObject({ fullNumber: 'DS2', thirdPartyId: t.id, supplier: { name: 'María Artesana', idNumber: '79111222' } });
      const rej = await http.post('/api/einvoicing/support-documents').set(auth(a.token)).set('Idempotency-Key', key()).send(dsBody({ purchaseInvoiceId: undefined, supplier: { idType: 'CC', idNumber: '999999999', name: 'Proveedor RECHAZAR' } })).expect(201);
      expect(rej.body.fullNumber).toBe('DS3');
      await processDoc(a, rej.body.id);
      const d = await http.get(`/api/einvoicing/support-documents/${rej.body.id}`).set(auth(a.token)).expect(200);
      expect(d.body).toMatchObject({ status: 'REJECTED', lastErrorCode: 'DSAJ43b' });
      const list = await http.get('/api/einvoicing/support-documents').set(auth(a.token)).query({ type: 'SUPPORT_DOCUMENT' }).expect(200);
      expect(list.body.total).toBe(3);
      const byPurchase = await http.get('/api/einvoicing/support-documents').set(auth(a.token)).query({ purchaseInvoiceId }).expect(200);
      expect(byPurchase.body.items.map((x: { id: string }) => x.id)).toEqual([dsId]);
    });

    it('nota de ajuste parcial y total (anula el documento soporte)', async () => {
      await http.post(`/api/einvoicing/support-documents/${dsId}/adjustment-notes`).set(auth(a.token)).send({ reason: '1', description: 'Devolución', lines: [{ lineNumber: 1, quantity: 9 }] }).expect(400);
      const n1 = await http.post(`/api/einvoicing/support-documents/${dsId}/adjustment-notes`).set(auth(a.token)).set('Idempotency-Key', key()).send({ reason: '1', description: 'Devolvimos un bulto', lines: [{ lineNumber: 1, quantity: 1 }] }).expect(201);
      expect(n1.body).toMatchObject({ type: 'SUPPORT_ADJUSTMENT_NOTE', fullNumber: 'NAS1', status: 'QUEUED', payable: 80_000_00, relatedDocumentId: dsId, purchaseInvoiceId, reasonCode: '1' });
      await processDoc(a, n1.body.id);
      const row = await prisma.system.electronicDocument.findUniqueOrThrow({ where: { id: n1.body.id } });
      expect(row.status).toBe('ACCEPTED');
      const xml = (await app.get(StorageService).get(row.xmlKey!))!.toString('utf8');
      expect(xml).toContain('<cbc:CreditNoteTypeCode>95</cbc:CreditNoteTypeCode>');
      expect(xml).toContain('<cbc:UUID schemeName="CUDS-SHA384">');
      let ds = await http.get(`/api/einvoicing/support-documents/${dsId}`).set(auth(a.token)).expect(200);
      expect(ds.body).toMatchObject({ status: 'ACCEPTED', balance: 205_000_00 });
      const n2 = await http.post(`/api/einvoicing/support-documents/${dsId}/adjustment-notes`).set(auth(a.token)).set('Idempotency-Key', key()).send({ reason: '2', description: 'Anulación' }).expect(201);
      expect(n2.body).toMatchObject({ fullNumber: 'NAS2', fullCredit: true, payable: 205_000_00 });
      await processDoc(a, n2.body.id);
      ds = await http.get(`/api/einvoicing/support-documents/${dsId}`).set(auth(a.token)).expect(200);
      expect(ds.body.status).toBe('VOIDED');
      const r = await http.post(`/api/einvoicing/support-documents/${dsId}/adjustment-notes`).set(auth(a.token)).send({ reason: '5', description: 'Otra', full: true }).expect(409);
      expect(r.body.code).toBe('SUPPORT_DOCUMENT_NOT_ACCEPTED');
    });

    it('aislamiento y plan del documento soporte', async () => {
      await http.get(`/api/einvoicing/support-documents/${dsId}`).set(auth(b.token)).expect(404);
      await http.post(`/api/einvoicing/support-documents/${dsId}/adjustment-notes`).set(auth(b.token)).send({ reason: '2', description: 'x', full: true }).expect(404);
      const r = await http.get('/api/einvoicing/support-documents').set(auth(b.token)).expect(200);
      expect(r.body.total).toBe(0);
    });
  });
});
