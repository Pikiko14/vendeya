import { nitCheckDigit } from '@vendeya/shared';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Plantillas XML de facturas de proveedor (recepción). Los marcadores __X__ se reemplazan en cada prueba. */
export const fixture = (name: string) => readFileSync(join(__dirname, name), 'utf8');

export const cufeFor = (seed: string) => createHash('sha384').update(seed).digest('hex');

export type InvoiceOpts = { cufe?: string; supplierNit?: string; supplierDv?: number | string; receiverNit?: string; barcode?: string; sku?: string };

export function invoiceXml(o: InvoiceOpts = {}) {
  const supplierNit = o.supplierNit ?? '800199436';
  return fixture('factura-proveedor.xml')
    .replace(/__CUFE__/g, o.cufe ?? cufeFor(`fe-${Math.random()}`))
    .replace(/__SUPPLIER_NIT__/g, supplierNit)
    .replace(/__SUPPLIER_DV__/g, String(o.supplierDv ?? nitCheckDigit(supplierNit)))
    .replace(/__RECEIVER_NIT__/g, o.receiverNit ?? '900123456')
    .replace(/__BARCODE__/g, o.barcode ?? '7701234567890')
    .replace(/__SKU__/g, o.sku ?? 'ACE-1L');
}

/** AttachedDocument de la DIAN con la factura embebida en CDATA (y su validación 02). */
export function attachedXml(o: InvoiceOpts & { cufe: string }) {
  // Dentro de un CDATA no puede haber otro CDATA: el texto de la línea 2 se escapa como entidades predefinidas.
  const inv = invoiceXml(o).replace('<![CDATA[Servicio de flete <urbano>]]>', 'Servicio de flete &lt;urbano&gt;');
  return fixture('attached-document.xml').replace('__INVOICE__', inv).replace(/__CUFE__/g, o.cufe);
}

export type NoteOpts = {
  cude?: string;
  number?: string;
  /** CUFE de la factura que corrige ('' = sin CUFE en la referencia). */
  refCufe?: string;
  refNumber?: string;
  /** Concepto de la corrección (DiscrepancyResponse/ResponseCode). */
  reason?: string;
  /** Solo nota crédito: CreditNoteTypeCode (91 por defecto). */
  typeCode?: string;
  supplierNit?: string;
  supplierDv?: number | string;
  receiverNit?: string;
};

function noteXml(file: string, o: NoteOpts, defaults: { number: string; reason: string }) {
  const supplierNit = o.supplierNit ?? '800199436';
  return fixture(file)
    .replace(/__CUDE__/g, o.cude ?? cufeFor(`nota-${Math.random()}`))
    .replace(/__NUMBER__/g, o.number ?? defaults.number)
    .replace(/__REF_CUFE__/g, o.refCufe ?? cufeFor('e2e-main'))
    .replace(/__REF_NUMBER__/g, o.refNumber ?? 'FEP1234')
    .replace(/__REASON__/g, o.reason ?? defaults.reason)
    .replace(/__TYPE__/g, o.typeCode ?? '91')
    .replace(/__SUPPLIER_NIT__/g, supplierNit)
    .replace(/__SUPPLIER_DV__/g, String(o.supplierDv ?? nitCheckDigit(supplierNit)))
    .replace(/__RECEIVER_NIT__/g, o.receiverNit ?? '900123456');
}

/** Nota crédito UBL 2.1 del proveedor (2 líneas: devolución de arroz con IVA 19 % y descuento en el flete). */
export const creditNoteXml = (o: NoteOpts = {}) => noteXml('nota-credito-proveedor.xml', o, { number: 'NCP45', reason: '1' });
/** Nota débito UBL 2.1 del proveedor (1 línea: flete adicional con IVA 19 %, RequestedMonetaryTotal). */
export const debitNoteXml = (o: NoteOpts = {}) => noteXml('nota-debito-proveedor.xml', o, { number: 'NDP7', reason: '2' });

/** AttachedDocument con una nota embebida (el contenedor repite el CUDE). */
export function attachedNoteXml(kind: 'credit' | 'debit', o: NoteOpts & { cude: string }) {
  const inner = kind === 'credit' ? creditNoteXml(o) : debitNoteXml(o);
  return fixture('attached-document.xml').replace('__INVOICE__', inner).replace(/__CUFE__/g, o.cude);
}
