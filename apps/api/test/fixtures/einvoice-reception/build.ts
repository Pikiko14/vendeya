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
