/* eslint-disable no-console */
import type { PrismaClient } from '@prisma/client';
import { computeInvoice, nitCheckDigit, TAX_CODES, taxCodeFromRate, type FiscalParty, type InvoiceLineInput, type TaxCode } from '@vendeya/shared';
import { randomUUID } from 'node:crypto';
import { CryptoService } from '../src/common/crypto.service';
import { StorageService } from '../src/storage/storage.service';
import { buildUblXml, computeDocumentKey, qrString, type PartySnapshot, type UblDocument } from '../src/einvoicing/ubl';

/** Clave técnica pública del ambiente de habilitación de la DIAN (solo demo). */
const DEMO_TECH_KEY = 'fc8eac422eba16e22ffd8c6f94b3f40a6e38162c';
const SOFTWARE = { providerNit: '900373115', softwareId: 'a1b2c3d4-sim-vendeya-0001', softwarePin: '12345', technicalKey: DEMO_TECH_KEY };

const FISCAL: Record<string, { cityCode: string; tradeName: string; responsibilities: string[] }> = {
  'moda-andina': { cityCode: '11001', tradeName: 'Moda Andina', responsibilities: ['R-99-PN'] },
  'el-surtidor': { cityCode: '76001', tradeName: 'Distribuidora El Surtidor', responsibilities: ['O-13', 'O-15'] },
};

/** Datos fiscales de ejemplo para clientes demo (NIT con correo, persona natural y consumidor final). */
const DEMO_CUSTOMERS: Array<Omit<FiscalParty, 'responsibilities'> & { responsibilities: string[] } | null> = [
  { personType: 'JURIDICA', idType: 'NIT', idNumber: '860512330', name: 'Tiendas La Esquina SAS', regime: 'RESPONSABLE_IVA', responsibilities: ['O-13'], email: 'facturas@laesquina.demo', address: 'Cl. 26 # 68-35', cityCode: '11001' },
  { personType: 'NATURAL', idType: 'CC', idNumber: '1020304050', name: 'Camila Rojas', responsibilities: ['R-99-PN'], email: 'camila.rojas@correo.demo', cityCode: '11001' },
  { personType: 'JURIDICA', idType: 'NIT', idNumber: '999999999', name: 'Comercial Ficticia SAS', regime: 'RESPONSABLE_IVA', responsibilities: ['R-99-PN'], email: 'cxp@ficticia.demo', cityCode: '76001' },
  null,
];

/**
 * Facturación electrónica demo (idempotente): perfil fiscal, habilitación, resolución de habilitación
 * activa y documentos en distintos estados para los comercios Pro y Distribuidor. También ajusta el
 * tratamiento tributario de los productos (restaurante con INC 8 %, que no factura por su plan).
 */
export async function seedEInvoicing(sys: PrismaClient) {
  const crypto = new CryptoService();
  let storage: StorageService | null = null;
  try {
    storage = new StorageService();
  } catch {
    storage = null;
  }

  // Restaurante: impuesto al consumo (INC 8 %) en lugar de IVA.
  const resto = await sys.merchant.findUnique({ where: { slug: 'sabor-paisa' } });
  if (resto) await sys.product.updateMany({ where: { merchantId: resto.id, taxCode: { not: 'INC_8' } }, data: { taxCode: 'INC_8', taxRate: 8 } });

  for (const slug of Object.keys(FISCAL)) {
    const m = await sys.merchant.findUnique({ where: { slug } });
    if (!m) continue;
    if (await sys.fiscalProfile.findUnique({ where: { merchantId: m.id } })) {
      console.log(`· Facturación electrónica de ${m.name} ya existe`);
      continue;
    }
    const cfg = FISCAL[slug]!;
    // Productos: código tributario coherente con la tarifa histórica.
    for (const rate of [0, 5, 19]) await sys.product.updateMany({ where: { merchantId: m.id, taxRate: rate }, data: { taxCode: taxCodeFromRate(rate) } });

    const nit = (m.legalId ?? '900123456').split('-')[0]!.replace(/\D/g, '').slice(0, 10) || '900123456';
    const owner = await sys.membership.findFirst({ where: { merchantId: m.id, role: 'OWNER' }, include: { user: { select: { email: true } } } });
    const loc = await sys.location.findFirst({ where: { merchantId: m.id }, orderBy: { createdAt: 'asc' } });
    const seller: PartySnapshot = {
      personType: 'JURIDICA',
      idType: 'NIT',
      idNumber: nit,
      dv: nitCheckDigit(nit),
      name: `${m.name} SAS`,
      tradeName: cfg.tradeName,
      regime: 'RESPONSABLE_IVA',
      responsibilities: cfg.responsibilities as never,
      email: owner?.user.email ?? 'facturacion@vendeya.demo',
      address: loc?.address ?? 'Dirección principal',
      cityCode: cfg.cityCode,
      phone: '6012345678',
    };
    const profile = await sys.fiscalProfile.create({
      data: {
        merchantId: m.id,
        party: seller as never,
        regime: 'RESPONSABLE_IVA',
        responsibilities: cfg.responsibilities,
        cityCode: cfg.cityCode,
        billingEmail: seller.email,
        providerMode: 'simulated',
        environment: 'HABILITACION',
        retentionYears: 10,
        retentionDefaults: slug === 'el-surtidor' ? { retefuenteBp: 250, reteivaBp: 1500, reteicaPerMilThousandths: 6600 } : {},
      },
    });
    for (const [step, status] of [['RUT', 'DONE'], ['DIAN_ENABLEMENT', 'DONE'], ['PROVIDER', 'DONE'], ['TEST_SET', 'DONE'], ['PRODUCTION', 'PENDING']] as const) {
      await sys.eInvoiceEnablementStep.create({ data: { merchantId: m.id, step, status, notes: status === 'DONE' ? 'Completado (demo)' : null, completedAt: status === 'DONE' ? new Date() : null } });
    }
    const res = await sys.numberingResolution.create({
      data: { merchantId: m.id, documentType: 'INVOICE', resolutionNumber: '18760000001', prefix: 'SETP', rangeFrom: 990000000, rangeTo: 995000000, nextNumber: 990000000, validFrom: new Date('2019-01-19T00:00:00Z'), validTo: new Date('2030-01-19T00:00:00Z'), technicalKeyEnc: crypto.encrypt(DEMO_TECH_KEY), active: true },
    });
    const nc = await sys.numberingResolution.create({
      data: { merchantId: m.id, documentType: 'CREDIT_NOTE', resolutionNumber: 'CONSECUTIVO-INTERNO', prefix: 'NC', rangeFrom: 1, rangeTo: 99_999_999, nextNumber: 1, validFrom: new Date('2026-01-01T00:00:00Z'), validTo: new Date('2099-12-31T00:00:00Z'), active: true, internal: true },
    });

    const orders = await sys.order.findMany({ where: { merchantId: m.id, status: 'DELIVERED', customerId: { not: null } }, include: { items: true }, orderBy: { createdAt: 'asc' }, take: 4 });
    let next = res.nextNumber;
    const created: Array<{ id: string; status: string; doc: UblDocument }> = [];
    for (const [i, o] of orders.entries()) {
      const demo = DEMO_CUSTOMERS[i] ?? null;
      if (demo) {
        await sys.customerFiscal.upsert({ where: { customerId: o.customerId! }, create: { merchantId: m.id, customerId: o.customerId!, partyEnc: crypto.encrypt(JSON.stringify({ ...demo, ...(demo.idType === 'NIT' ? { dv: nitCheckDigit(demo.idNumber) } : {}) })) }, update: {} });
      }
      const customer: PartySnapshot = demo ? ({ ...demo, ...(demo.idType === 'NIT' ? { dv: nitCheckDigit(demo.idNumber) } : {}) } as PartySnapshot) : { personType: 'NATURAL', idType: 'CC', idNumber: '222222222222', name: 'Consumidor final', responsibilities: ['R-99-PN'], email: '', finalConsumer: true };
      const products = await sys.variant.findMany({ where: { id: { in: o.items.map((x) => x.variantId) } }, select: { id: true, sku: true, product: { select: { taxCode: true } } } });
      const inputs: InvoiceLineInput[] = o.items.map((it) => {
        const p = products.find((x) => x.id === it.variantId);
        const taxCode = (p?.product.taxCode && p.product.taxCode in TAX_CODES ? p.product.taxCode : taxCodeFromRate(it.taxRate)) as TaxCode;
        return { description: `${it.productName}${it.variantTitle !== 'Única' ? ` - ${it.variantTitle}` : ''}`, quantity: it.quantity, unitPriceGross: it.unitPrice * 100, discountGross: it.unitPrice * it.quantity > it.total ? (it.unitPrice * it.quantity - it.total) * 100 : undefined, taxCode, sku: p?.sku };
      });
      if (o.deliveryCost > 0) inputs.push({ description: `Domicilio pedido #${o.number}`, quantity: 1, unitPriceGross: o.deliveryCost * 100, taxCode: 'EXCLUIDO' });
      const calc = computeInvoice(inputs);
      const number = next++;
      const issueDate = new Date(o.createdAt.getTime() + 2 * 3600_000);
      const rejected = customer.idNumber === '999999999';
      const doc: UblDocument = {
        id: randomUUID(),
        type: 'INVOICE',
        environment: 'HABILITACION',
        prefix: 'SETP',
        number,
        fullNumber: `SETP${number}`,
        issueDate,
        dueDate: null,
        customer,
        seller,
        lines: calc.lines,
        taxSubtotals: calc.taxSubtotals,
        withholdings: calc.withholdings,
        lineExtension: calc.lineExtension,
        taxExclusive: calc.taxExclusive,
        taxTotal: calc.taxTotal,
        ivaTotal: calc.ivaTotal,
        incTotal: calc.incTotal,
        payable: calc.payable,
        paymentMeans: 'TRANSFER',
        notes: null,
        orderIds: [o.id],
        resolution: { resolutionNumber: res.resolutionNumber, prefix: 'SETP', rangeFrom: res.rangeFrom, rangeTo: res.rangeTo, validFrom: '2019-01-19', validTo: '2030-01-19', internal: false },
        reasonCode: null,
        reasonDescription: null,
        related: null,
      };
      const key = computeDocumentKey(doc, SOFTWARE);
      const qr = qrString(doc, key);
      const xmlKey = `m/${m.id}/einvoices/${issueDate.getUTCFullYear()}/${doc.id}.xml`;
      const stored = storage ? await storage.put(xmlKey, Buffer.from(buildUblXml(doc, SOFTWARE, key, qr)), 'application/xml').then(() => true).catch(() => false) : false;
      const errors = rejected ? [{ code: 'FAJ43b', message: 'El nombre o razón social del adquiriente no coincide con el registrado en el RUT para ese documento.' }] : null;
      await insertDoc(sys, m.id, doc, { status: rejected ? 'REJECTED' : 'ACCEPTED', cufe: key, qr, xmlKey: stored ? xmlKey : null, resolutionId: res.id, customerId: o.customerId, errors, retentionYears: profile.retentionYears });
      created.push({ id: doc.id, status: rejected ? 'REJECTED' : 'ACCEPTED', doc: { ...doc } });
      (created.at(-1)!.doc as UblDocument & { cufe?: string }).cufe = key;
    }
    await sys.numberingResolution.update({ where: { id: res.id }, data: { nextNumber: next } });

    // Nota crédito total (anulación) sobre la última factura aceptada → la factura queda ANULADA.
    const target = [...created].reverse().find((c) => c.status === 'ACCEPTED');
    if (target) {
      const inv = target.doc as UblDocument & { cufe: string };
      const note: UblDocument = {
        ...inv,
        id: randomUUID(),
        type: 'CREDIT_NOTE',
        prefix: 'NC',
        number: 1,
        fullNumber: 'NC1',
        issueDate: new Date(inv.issueDate.getTime() + 86_400_000),
        withholdings: [],
        lines: inv.lines.map((l) => ({ ...l, sourceLineNumber: l.lineNumber })),
        resolution: { resolutionNumber: 'CONSECUTIVO-INTERNO', prefix: 'NC', rangeFrom: 1, rangeTo: 99_999_999, validFrom: '2026-01-01', validTo: '2099-12-31', internal: true },
        reasonCode: '2',
        reasonDescription: 'Anulación de factura electrónica: devolución total del pedido (demo)',
        related: { fullNumber: inv.fullNumber!, cufe: inv.cufe, issueDate: inv.issueDate },
      };
      const sw = { ...SOFTWARE, technicalKey: null };
      const key = computeDocumentKey(note, sw);
      await insertDoc(sys, m.id, note, { status: 'ACCEPTED', cufe: key, qr: qrString(note, key), xmlKey: null, resolutionId: nc.id, customerId: (await sys.electronicDocument.findUniqueOrThrow({ where: { id: inv.id } })).customerId, errors: null, retentionYears: profile.retentionYears, relatedDocumentId: inv.id, fullCredit: true });
      await sys.numberingResolution.update({ where: { id: nc.id }, data: { nextNumber: 2 } });
      await sys.electronicDocument.update({ where: { id: inv.id }, data: { status: 'VOIDED', voidedAt: note.issueDate } });
      await sys.electronicDocumentEvent.create({ data: { merchantId: m.id, documentId: inv.id, fromStatus: 'ACCEPTED', toStatus: 'VOIDED', source: 'SYSTEM', code: '2', message: 'Anulada por la nota crédito NC1' } });
    }
    console.log(`✔ Facturación electrónica demo de ${m.name}: ${created.length} facturas${target ? ' + 1 nota crédito' : ''}`);
  }
}

async function insertDoc(
  sys: PrismaClient,
  merchantId: string,
  doc: UblDocument,
  o: { status: string; cufe: string; qr: string; xmlKey: string | null; resolutionId: string; customerId: string | null; errors: Array<{ code: string; message: string }> | null; retentionYears: number; relatedDocumentId?: string; fullCredit?: boolean },
) {
  const issue = doc.issueDate;
  const retain = new Date(issue);
  retain.setUTCFullYear(retain.getUTCFullYear() + o.retentionYears);
  await sys.electronicDocument.create({
    data: {
      id: doc.id,
      merchantId,
      type: doc.type,
      status: o.status,
      environment: doc.environment,
      prefix: doc.prefix,
      number: doc.number,
      fullNumber: doc.fullNumber,
      resolutionId: o.resolutionId,
      resolution: doc.resolution as never,
      issueDate: issue,
      customerId: o.customerId,
      customer: doc.customer as never,
      seller: doc.seller as never,
      lines: doc.lines as never,
      taxSubtotals: doc.taxSubtotals as never,
      withholdings: doc.withholdings as never,
      lineExtension: BigInt(doc.lineExtension),
      taxExclusive: BigInt(doc.taxExclusive),
      taxTotal: BigInt(doc.taxTotal),
      ivaTotal: BigInt(doc.ivaTotal),
      incTotal: BigInt(doc.incTotal),
      payable: BigInt(doc.payable),
      withholdingTotal: BigInt(doc.withholdings.reduce((s, w) => s + w.amount, 0)),
      paymentMeans: doc.paymentMeans,
      orderIds: doc.orderIds,
      relatedDocumentId: o.relatedDocumentId ?? null,
      reasonCode: doc.reasonCode,
      reasonDescription: doc.reasonDescription,
      fullCredit: !!o.fullCredit,
      cufe: o.cufe,
      qrData: o.qr,
      providerName: 'Proveedor simulado VendeYa',
      providerTrackingId: `SIM-${randomUUID()}`,
      xmlKey: o.xmlKey,
      retainUntil: retain,
      idempotencyKey: `seed:${doc.id}`,
      attempts: 1,
      lastErrorCode: o.errors?.[0]?.code ?? null,
      lastErrorMessage: o.errors ? o.errors.map((e) => `${e.code}: ${e.message}`).join(' · ') : null,
      errors: (o.errors ?? undefined) as never,
      createdAt: issue,
      sentAt: issue,
      acceptedAt: o.status === 'ACCEPTED' ? issue : null,
      rejectedAt: o.status === 'REJECTED' ? issue : null,
    },
  });
  const steps: Array<[string | null, string, string]> = [
    [null, 'QUEUED', `${doc.fullNumber} emitido (demo)`],
    ['QUEUED', 'SENT', 'Enviado a Proveedor simulado VendeYa'],
    ['SENT', o.status, o.status === 'ACCEPTED' ? 'Documento validado por la DIAN' : (o.errors?.map((e) => `${e.code}: ${e.message}`).join(' · ') ?? 'Rechazado')],
  ];
  for (const [from, to, message] of steps) await sys.electronicDocumentEvent.create({ data: { merchantId, documentId: doc.id, fromStatus: from, toStatus: to, source: 'SYSTEM', code: to === 'REJECTED' ? o.errors?.[0]?.code : null, message } });
}
