import JSZip from 'jszip';
import { attachedNoteXml, attachedXml, creditNoteXml, cufeFor, debitNoteXml, fixture, invoiceXml } from '../../test/fixtures/einvoice-reception/build';
import { parseReceivedUpload, parseXml, ReceptionError, safeEntryName, toCents } from './reception-parser';

const fail = async (p: Promise<unknown> | (() => unknown), code: string) => {
  try {
    await (typeof p === 'function' ? p() : p);
  } catch (e) {
    expect(e).toBeInstanceOf(ReceptionError);
    expect((e as ReceptionError).code).toBe(code);
    return e as ReceptionError;
  }
  throw new Error(`Se esperaba el error ${code}`);
};

describe('Extractor de facturas recibidas (UBL 2.1)', () => {
  it('extrae proveedor, líneas, impuestos, retenciones y totales en centavos', async () => {
    const cufe = cufeFor('unit-1');
    const r = await parseReceivedUpload(Buffer.from(invoiceXml({ cufe })));
    expect(r.format).toBe('INVOICE_XML');
    const inv = r.invoice;
    expect(inv).toMatchObject({ cufe, number: 'FEP1234', prefix: 'FEP', issueDate: '2026-11-20', dueDate: '2026-12-20', currency: 'COP', invoiceTypeCode: '01', environment: '2' });
    expect(inv.supplier).toMatchObject({ docType: 'NIT', docNumber: '800199436', dv: 4, name: 'Distribuidora El Proveedor SAS', regime: 'RESPONSABLE_IVA', responsibilities: ['O-13', 'O-15'], email: 'facturas@proveedor.test', cityCode: '05001', personType: 'JURIDICA' });
    expect(inv.receiver.docNumber).toBe('900123456');
    expect(inv.lines).toHaveLength(3);
    expect(inv.lines[0]).toMatchObject({ quantity: 10, unitPrice: 200000, base: 2000000, taxCode: 'IVA_19', ivaRate: 19, ivaAmount: 380000, supplierCode: 'ARZ-500', barcode: '7701234567890' });
    expect(inv.lines[1]).toMatchObject({ description: 'Servicio de flete <urbano>', quantity: 2, discount: 100000, base: 2900000, taxCode: 'EXCLUIDO', barcode: null });
    expect(inv.lines[2]).toMatchObject({ taxCode: 'IVA_5', supplierCode: 'ACE-1L', barcode: null });
    expect(inv.totals).toMatchObject({ lineExtension: 8900000, iva: 580000, inc: 0, payable: 9480000, withholdingTotal: 222500 });
    expect(inv.withholdings[0]).toMatchObject({ scheme: 'RETEFUENTE', rate: 2.5, amount: 222500 });
    expect(inv.notes[0]).toBe('Factura de prueba & recepción');
    expect(inv.warnings).toEqual([]);
  });

  it('AttachedDocument: factura embebida en CDATA y validación previa de la DIAN', async () => {
    const cufe = cufeFor('unit-attached');
    const r = await parseReceivedUpload(Buffer.from(attachedXml({ cufe })));
    expect(r.format).toBe('ATTACHED_DOCUMENT');
    expect(r.invoice.cufe).toBe(cufe);
    expect(r.invoice.dianValidated).toBe(true);
    const mismatch = fixture('attached-document.xml').replace('__INVOICE__', invoiceXml({ cufe: cufeFor('otro') }).replace(/<!\[CDATA\[(.*?)\]\]>/g, 'x')).replace(/__CUFE__/g, cufe);
    await fail(parseReceivedUpload(Buffer.from(mismatch)), 'XML_CUFE_MISMATCH');
  });

  it('valida campos obligatorios y el DV del NIT del proveedor', async () => {
    await fail(parseReceivedUpload(Buffer.from(invoiceXml({ supplierDv: 9 }))), 'SUPPLIER_DV_INVALID');
    await fail(parseReceivedUpload(Buffer.from(invoiceXml({ cufe: 'abc' }))), 'XML_INVALID_CUFE');
    await fail(parseReceivedUpload(Buffer.from(invoiceXml().replace('<cbc:UBLVersionID>UBL 2.1</cbc:UBLVersionID>', '<cbc:UBLVersionID>UBL 2.0</cbc:UBLVersionID>'))), 'XML_UBL_VERSION');
    await fail(parseReceivedUpload(Buffer.from(invoiceXml().replace('<cbc:ProfileID>DIAN 2.1: Factura Electrónica de Venta</cbc:ProfileID>', ''))), 'XML_MISSING_FIELD');
    await fail(parseReceivedUpload(Buffer.from('<Order xmlns="urn:x"/>')), 'NOT_AN_INVOICE');
    await fail(parseReceivedUpload(Buffer.from('esto no es xml')), 'XML_INVALID');
  });

  it('seguridad: DOCTYPE, entidades externas, billion laughs y entidades no declaradas se rechazan', async () => {
    await fail(parseReceivedUpload(Buffer.from(fixture('xxe.xml'))), 'XML_DTD_NOT_ALLOWED');
    await fail(parseReceivedUpload(Buffer.from(fixture('billion-laughs.xml'))), 'XML_DTD_NOT_ALLOWED');
    await fail(parseReceivedUpload(Buffer.from(fixture('doctype-only.xml'))), 'XML_DTD_NOT_ALLOWED');
    await fail(parseReceivedUpload(Buffer.from(fixture('undeclared-entity.xml'))), 'XML_INVALID');
    await fail(parseReceivedUpload(Buffer.from('<?xml version="1.0"?>\n<!doctype x>\n<x/>')), 'XML_DTD_NOT_ALLOWED');
    // DOCTYPE escondido dentro de la factura embebida del AttachedDocument.
    const evil = fixture('attached-document.xml').replace('__INVOICE__', fixture('xxe.xml')).replace(/__CUFE__/g, cufeFor('x'));
    await fail(parseReceivedUpload(Buffer.from(evil)), 'XML_DTD_NOT_ALLOWED');
    // Codificación UTF-16 (podría esconder la declaración DOCTYPE).
    await fail(parseReceivedUpload(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(invoiceXml(), 'utf16le')])), 'XML_ENCODING');
  });

  it('límites de tamaño y complejidad', async () => {
    await fail(parseReceivedUpload(Buffer.alloc(2 * 1024 * 1024 + 1, 0x20)), 'FILE_TOO_LARGE');
    const deep = `<a>${'<b>'.repeat(100)}${'</b>'.repeat(100)}</a>`;
    await fail(() => parseXml(deep), 'XML_TOO_COMPLEX');
  });

  it('ZIP: factura válida, rutas peligrosas, demasiadas entradas, ZIP anidados y bomba de compresión', async () => {
    const cufe = cufeFor('unit-zip');
    const ok = new JSZip();
    ok.file('factura.xml', attachedXml({ cufe }));
    ok.file('factura.pdf', Buffer.from('%PDF-1.4 simulado'));
    const r = await parseReceivedUpload(await ok.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
    expect(r).toMatchObject({ format: 'ZIP', innerFormat: 'ATTACHED_DOCUMENT' });
    expect(r.invoice.cufe).toBe(cufe);

    const slip = new JSZip();
    slip.file('../../etc/evil.xml', invoiceXml());
    await fail(parseReceivedUpload(await slip.generateAsync({ type: 'nodebuffer' })), 'ZIP_UNSAFE_PATH');

    const many = new JSZip();
    for (let i = 0; i < 12; i++) many.file(`f${i}.txt`, 'x');
    await fail(parseReceivedUpload(await many.generateAsync({ type: 'nodebuffer' })), 'ZIP_TOO_MANY_ENTRIES');

    const inner = new JSZip();
    inner.file('factura.xml', invoiceXml());
    const nested = new JSZip();
    nested.file('adentro.zip', await inner.generateAsync({ type: 'nodebuffer' }));
    await fail(parseReceivedUpload(await nested.generateAsync({ type: 'nodebuffer' })), 'ZIP_NESTED');
    const disguised = new JSZip();
    disguised.file('factura.xml', await inner.generateAsync({ type: 'nodebuffer' }));
    await fail(parseReceivedUpload(await disguised.generateAsync({ type: 'nodebuffer' })), 'ZIP_NESTED');

    // 20 MB de espacios comprimen a ~20 KB: se corta al pasar 2 MB descomprimidos.
    const bomb = new JSZip();
    bomb.file('factura.xml', Buffer.alloc(20 * 1024 * 1024, 0x20));
    const bombBuf = await bomb.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    expect(bombBuf.length).toBeLessThan(200_000);
    await fail(parseReceivedUpload(bombBuf), 'FILE_TOO_LARGE');

    await fail(parseReceivedUpload(Buffer.concat([Buffer.from('PK\x03\x04'), Buffer.alloc(100)])), 'ZIP_INVALID');
    const noXml = new JSZip();
    noXml.file('leeme.txt', 'hola');
    await fail(parseReceivedUpload(await noXml.generateAsync({ type: 'nodebuffer' })), 'ZIP_NO_XML');
  });

  it('nota crédito UBL 2.1: CUDE, referencia a la factura, concepto, líneas y totales', async () => {
    const cude = cufeFor('unit-nc');
    const refCufe = cufeFor('unit-ref');
    const r = await parseReceivedUpload(Buffer.from(creditNoteXml({ cude, refCufe })));
    expect(r.format).toBe('INVOICE_XML');
    const nc = r.invoice;
    expect(nc).toMatchObject({ kind: 'CREDIT_NOTE', cufe: cude, number: 'NCP45', issueDate: '2026-11-25', invoiceTypeCode: '91', dueDate: null });
    expect(nc.billingReferences).toEqual([{ number: 'FEP1234', cufe: refCufe, issueDate: '2026-11-20' }]);
    expect(nc.discrepancy).toEqual({ referenceId: 'FEP1234', code: '1', label: 'Devolución de parte de los bienes o no aceptación de parte del servicio', description: 'Devolución de 2 paquetes de arroz y descuento en el flete' });
    expect(nc.lines).toHaveLength(2);
    expect(nc.lines[0]).toMatchObject({ quantity: 2, unitPrice: 200000, base: 400000, taxCode: 'IVA_19', ivaAmount: 76000, supplierCode: 'ARZ-500', barcode: '7701234567890' });
    expect(nc.lines[1]).toMatchObject({ quantity: 1, base: 500000, taxCode: 'EXCLUIDO', supplierCode: 'FLETE' });
    expect(nc.totals).toMatchObject({ lineExtension: 900000, iva: 76000, payable: 976000 });
    expect(nc.warnings).toEqual([]);
  });

  it('nota débito UBL 2.1 (RequestedMonetaryTotal) y notas dentro del AttachedDocument / ZIP', async () => {
    const cude = cufeFor('unit-nd');
    const nd = (await parseReceivedUpload(Buffer.from(debitNoteXml({ cude })))).invoice;
    expect(nd).toMatchObject({ kind: 'DEBIT_NOTE', cufe: cude, number: 'NDP7', dueDate: '2026-12-26', invoiceTypeCode: null });
    expect(nd.discrepancy).toMatchObject({ code: '2', label: 'Gastos por cobrar' });
    expect(nd.lines[0]).toMatchObject({ quantity: 1, base: 300000, ivaAmount: 57000, description: 'Flete adicional entrega urgente' });
    expect(nd.totals).toMatchObject({ lineExtension: 300000, payable: 357000 });

    const ad = await parseReceivedUpload(Buffer.from(attachedNoteXml('credit', { cude: cufeFor('unit-nc-ad') })));
    expect(ad).toMatchObject({ format: 'ATTACHED_DOCUMENT', invoice: { kind: 'CREDIT_NOTE', cufe: cufeFor('unit-nc-ad'), dianValidated: true } });
    const zip = new JSZip();
    zip.file('nd.xml', attachedNoteXml('debit', { cude: cufeFor('unit-nd-zip') }));
    zip.file('nd.pdf', Buffer.from('%PDF-1.4'));
    const z = await parseReceivedUpload(await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
    expect(z).toMatchObject({ format: 'ZIP', innerFormat: 'ATTACHED_DOCUMENT', invoice: { kind: 'DEBIT_NOTE', cufe: cufeFor('unit-nd-zip') } });
    // El CUDE del contenedor debe coincidir con el de la nota.
    const mismatch = fixture('attached-document.xml').replace('__INVOICE__', creditNoteXml({ cude: cufeFor('a') })).replace(/__CUFE__/g, cufeFor('b'));
    const e = await fail(parseReceivedUpload(Buffer.from(mismatch)), 'XML_CUFE_MISMATCH');
    expect(e.message).toMatch(/CUDE/);
  });

  it('notas: validaciones y advertencias (sin referencia, tipo no permitido, CUDE, DV, sin totales)', async () => {
    const noRef = creditNoteXml().replace(/<cac:BillingReference>[\s\S]*<\/cac:BillingReference>/, '').replace(/<cac:DiscrepancyResponse>[\s\S]*<\/cac:DiscrepancyResponse>/, '');
    const r = (await parseReceivedUpload(Buffer.from(noRef))).invoice;
    expect(r.billingReferences).toEqual([]);
    expect(r.warnings.join(' ')).toMatch(/no indica la factura que corrige/);
    expect(r.warnings.join(' ')).toMatch(/concepto de la corrección/);
    const badRef = (await parseReceivedUpload(Buffer.from(creditNoteXml({ refCufe: 'zz' })))).invoice;
    expect(badRef.billingReferences[0]).toMatchObject({ number: 'FEP1234', cufe: null });
    await fail(parseReceivedUpload(Buffer.from(creditNoteXml({ typeCode: '95' }))), 'UNSUPPORTED_DOCUMENT');
    await fail(parseReceivedUpload(Buffer.from(creditNoteXml({ cude: 'abc' }))), 'XML_INVALID_CUFE');
    await fail(parseReceivedUpload(Buffer.from(debitNoteXml({ supplierDv: 9 }))), 'SUPPLIER_DV_INVALID');
    await fail(parseReceivedUpload(Buffer.from(debitNoteXml().replace(/<cac:RequestedMonetaryTotal>[\s\S]*<\/cac:RequestedMonetaryTotal>/, ''))), 'XML_MISSING_FIELD');
    await fail(parseReceivedUpload(Buffer.from(creditNoteXml().replace(/<cac:CreditNoteLine>[\s\S]*<\/cac:CreditNoteLine>/, ''))), 'XML_MISSING_FIELD');
    // Elemento con nombre de nota pero en otro namespace: no se acepta.
    await fail(parseReceivedUpload(Buffer.from('<CreditNote xmlns="urn:x"/>')), 'NOT_AN_INVOICE');
    await fail(parseReceivedUpload(Buffer.from('<constructor xmlns="urn:x"/>')), 'NOT_AN_INVOICE');
  });

  it('seguridad en notas: DOCTYPE/XXE en la nota o dentro del AttachedDocument, ZIP bomba con una nota', async () => {
    const xxe = creditNoteXml().replace('<CreditNote ', '<!DOCTYPE CreditNote [<!ENTITY x SYSTEM "file:///etc/passwd">]>\n<CreditNote ');
    await fail(parseReceivedUpload(Buffer.from(xxe)), 'XML_DTD_NOT_ALLOWED');
    const evil = fixture('attached-document.xml').replace('__INVOICE__', xxe).replace(/__CUFE__/g, cufeFor('x'));
    await fail(parseReceivedUpload(Buffer.from(evil)), 'XML_DTD_NOT_ALLOWED');
    const lol = debitNoteXml().replace('<DebitNote ', '<!DOCTYPE lolz [<!ENTITY lol "lol"><!ENTITY lol2 "&lol;&lol;">]>\n<DebitNote ');
    await fail(parseReceivedUpload(Buffer.from(lol)), 'XML_DTD_NOT_ALLOWED');
    const bomb = new JSZip();
    bomb.file('nota.xml', Buffer.concat([Buffer.from(creditNoteXml()), Buffer.alloc(20 * 1024 * 1024, 0x20)]));
    await fail(parseReceivedUpload(await bomb.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })), 'FILE_TOO_LARGE');
    await fail(parseReceivedUpload(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(debitNoteXml(), 'utf16le')])), 'XML_ENCODING');
  });

  it('utilidades: montos exactos y nombres de entradas', () => {
    expect(toCents('1234.565')).toBe(123457);
    expect(toCents('0.004')).toBe(0);
    expect(toCents('10')).toBe(1000);
    expect(() => toCents('1e5')).toThrow(ReceptionError);
    expect(safeEntryName('carpeta/factura.xml')).toBe(true);
    expect(safeEntryName('../x.xml')).toBe(false);
    expect(safeEntryName('/abs.xml')).toBe(false);
    expect(safeEntryName('C:/x.xml')).toBe(false);
    expect(safeEntryName('a\\..\\b.xml')).toBe(false);
  });
});
