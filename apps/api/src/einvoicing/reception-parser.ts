import { nitCheckDigit, TAX_CODES, type TaxCode } from '@vendeya/shared';
import JSZip from 'jszip';
import { SaxesParser } from 'saxes';

/**
 * Lectura SEGURA de facturas electrónicas recibidas de proveedores (XML UBL 2.1, AttachedDocument
 * de la DIAN o ZIP que los contiene). Defensas:
 *  - Cualquier DOCTYPE/ENTITY/ELEMENT/ATTLIST se rechaza ANTES de parsear (sin XXE, sin "billion laughs"),
 *    y el parser (saxes) no resuelve entidades externas ni definidas por el usuario (doble barrera).
 *  - Límites de tamaño (XML 2 MB, ZIP 5 MB), de elementos y de profundidad.
 *  - ZIP: máximo de entradas, sin rutas peligrosas (zip slip), sin ZIP anidados; solo se descomprimen
 *    las entradas .xml y con tope de bytes en flujo (aunque la cabecera mienta sobre el tamaño).
 *  - El XML embebido en el AttachedDocument se valida con las mismas reglas (sin anidar más niveles).
 * Código puro: no toca la base de datos ni la red.
 */

export const RECEPTION_LIMITS = {
  xmlBytes: 2 * 1024 * 1024,
  zipBytes: 5 * 1024 * 1024,
  zipEntries: 10,
  zipXmlEntries: 3,
  maxElements: 60_000,
  maxDepth: 48,
  maxLines: 1000,
} as const;

/** Error de validación con mensaje para el usuario y código estable para el panel. */
export class ReceptionError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: 400 | 413 = 400,
  ) {
    super(message);
  }
}

const NS = {
  cbc: 'urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2',
  cac: 'urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2',
  ext: 'urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2',
  sts: 'dian:gov:co:facturaelectronica:Structures-2-1',
  invoice: 'urn:oasis:names:specification:ubl:schema:xsd:Invoice-2',
  creditNote: 'urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2',
  debitNote: 'urn:oasis:names:specification:ubl:schema:xsd:DebitNote-2',
  attached: 'urn:oasis:names:specification:ubl:schema:xsd:AttachedDocument-2',
  appResponse: 'urn:oasis:names:specification:ubl:schema:xsd:ApplicationResponse-2',
} as const;
type Prefix = 'cbc' | 'cac' | 'ext' | 'sts';

export type XNode = { ns: string; name: string; attrs: Record<string, string>; children: XNode[]; text: string };

// ───────────────────────── XML ─────────────────────────

const FORBIDDEN_DECL = /<!\s*(DOCTYPE|ENTITY|ELEMENT|ATTLIST|NOTATION)/i;

/** Decodifica el XML (UTF-8 o ISO-8859-1 declarado) y rechaza codificaciones que no soportamos. */
export function decodeXml(buf: Buffer): string {
  if (buf.length > RECEPTION_LIMITS.xmlBytes) throw new ReceptionError('El XML supera el tamaño máximo de 2 MB.', 'FILE_TOO_LARGE', 413);
  if ((buf[0] === 0xfe && buf[1] === 0xff) || (buf[0] === 0xff && buf[1] === 0xfe) || buf.subarray(0, 64).includes(0)) {
    throw new ReceptionError('El archivo usa una codificación no soportada (UTF-16). Pide al proveedor el XML en UTF-8.', 'XML_ENCODING');
  }
  const head = buf.subarray(0, 200).toString('latin1');
  const enc = /<\?xml[^>]*encoding\s*=\s*["']([A-Za-z0-9_.-]+)["']/i.exec(head)?.[1]?.toLowerCase();
  if (enc && !['utf-8', 'utf8', 'iso-8859-1', 'latin1', 'windows-1252'].includes(enc)) {
    throw new ReceptionError(`El archivo usa la codificación ${enc}, que no soportamos. Pide al proveedor el XML en UTF-8.`, 'XML_ENCODING');
  }
  let text = enc && enc !== 'utf-8' && enc !== 'utf8' ? buf.toString('latin1') : buf.toString('utf8');
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  return text;
}

/**
 * Parsea un XML a un árbol mínimo con namespaces. Rechaza DTD/entidades antes de parsear y,
 * como segunda barrera, aborta si el parser encuentra un DOCTYPE.
 */
export function parseXml(text: string): XNode {
  if (text.length > RECEPTION_LIMITS.xmlBytes) throw new ReceptionError('El XML supera el tamaño máximo de 2 MB.', 'FILE_TOO_LARGE', 413);
  if (FORBIDDEN_DECL.test(text)) {
    throw new ReceptionError('El XML trae declaraciones DOCTYPE o ENTITY, que no se permiten por seguridad. Una factura electrónica válida no las usa.', 'XML_DTD_NOT_ALLOWED');
  }
  const parser = new SaxesParser({ xmlns: true, position: false });
  const stack: XNode[] = [];
  let root: XNode | null = null;
  let count = 0;
  parser.on('doctype', () => {
    throw new ReceptionError('El XML trae una declaración DOCTYPE, que no se permite por seguridad.', 'XML_DTD_NOT_ALLOWED');
  });
  parser.on('opentag', (tag) => {
    if (++count > RECEPTION_LIMITS.maxElements) throw new ReceptionError('El XML tiene demasiados elementos.', 'XML_TOO_COMPLEX');
    if (stack.length >= RECEPTION_LIMITS.maxDepth) throw new ReceptionError('El XML tiene demasiados niveles anidados.', 'XML_TOO_COMPLEX');
    const attrs: Record<string, string> = {};
    for (const a of Object.values(tag.attributes)) {
      const at = a as { local: string; prefix: string; value: string };
      if (at.prefix === 'xmlns' || (!at.prefix && at.local === 'xmlns')) continue;
      attrs[at.local] = at.value;
    }
    const node: XNode = { ns: tag.uri ?? '', name: tag.local ?? tag.name, attrs, children: [], text: '' };
    if (stack.length) stack[stack.length - 1]!.children.push(node);
    else if (root) throw new ReceptionError('El XML tiene más de un elemento raíz.', 'XML_INVALID');
    else root = node;
    stack.push(node);
  });
  const addText = (t: string) => {
    const top = stack[stack.length - 1];
    if (top) top.text += t;
  };
  parser.on('text', addText);
  parser.on('cdata', addText);
  parser.on('closetag', () => {
    const n = stack.pop();
    if (n && n.children.length) n.text = n.text.trim() ? n.text : '';
  });
  try {
    parser.write(text).close();
  } catch (e) {
    if (e instanceof ReceptionError) throw e;
    throw new ReceptionError(`El archivo no es un XML válido: ${String((e as Error).message ?? '').slice(0, 160)}`, 'XML_INVALID');
  }
  if (!root) throw new ReceptionError('El archivo XML está vacío.', 'XML_INVALID');
  return root;
}

const NS_BY_PREFIX: Record<Prefix, string> = { cbc: NS.cbc, cac: NS.cac, ext: NS.ext, sts: NS.sts };

function match(n: XNode, step: string) {
  const [p, local] = step.split(':') as [Prefix, string];
  return n.name === local && n.ns === NS_BY_PREFIX[p];
}
/** Primer descendiente siguiendo la ruta de hijos directos (ej. 'cac:Party/cbc:Name'). */
export function at(n: XNode | null | undefined, path: string): XNode | null {
  let cur: XNode | null | undefined = n;
  for (const step of path.split('/')) {
    if (!cur) return null;
    cur = cur.children.find((c) => match(c, step));
  }
  return cur ?? null;
}
export function all(n: XNode | null | undefined, path: string): XNode[] {
  if (!n) return [];
  const steps = path.split('/');
  const last = steps.pop()!;
  const parent = steps.length ? at(n, steps.join('/')) : n;
  return parent ? parent.children.filter((c) => match(c, last)) : [];
}
export const txt = (n: XNode | null | undefined, path?: string) => {
  const node = path ? at(n, path) : n;
  return node ? node.text.trim() : '';
};
/** Busca en profundidad (primer elemento con ese nombre); acotado por el tamaño del árbol. */
function find(n: XNode, step: string): XNode | null {
  if (match(n, step)) return n;
  for (const c of n.children) {
    const r = find(c, step);
    if (r) return r;
  }
  return null;
}

// ───────────────────────── Números ─────────────────────────

/** "1234.565" → 123457 centavos (mitad hacia arriba, sin flotantes). */
export function toCents(raw: string, field = 'valor'): number {
  const v = raw.trim();
  if (!v) return 0;
  const m = /^(-?)(\d{1,13})(?:\.(\d{1,10}))?$/.exec(v);
  if (!m) throw new ReceptionError(`El ${field} "${v.slice(0, 30)}" no es un número válido.`, 'XML_INVALID_AMOUNT');
  const dec = (m[3] ?? '').padEnd(3, '0');
  let cents = Number(m[2]) * 100 + Number(dec.slice(0, 2));
  if (Number(dec[2]) >= 5) cents += 1;
  return m[1] ? -cents : cents;
}

export function toQuantity(raw: string): number {
  const v = raw.trim();
  if (!/^\d{1,9}(\.\d{1,6})?$/.test(v) || Number(v) <= 0) throw new ReceptionError(`La cantidad "${v.slice(0, 30)}" no es válida.`, 'XML_INVALID_AMOUNT');
  return Number(v);
}

const rate = (raw: string) => {
  const v = raw.trim();
  if (!v) return null;
  if (!/^\d{1,3}(\.\d{1,4})?$/.test(v)) return null;
  return Number(v);
};

// ───────────────────────── Modelo extraído ─────────────────────────

export type ParsedParty = {
  personType: 'NATURAL' | 'JURIDICA' | null;
  docType: string;
  docTypeCode: string;
  docNumber: string;
  dv: number | null;
  name: string;
  tradeName: string | null;
  regime: 'RESPONSABLE_IVA' | 'NO_RESPONSABLE_IVA' | 'SIMPLE' | null;
  responsibilities: string[];
  email: string | null;
  phone: string | null;
  address: string | null;
  cityCode: string | null;
  cityName: string | null;
};

export type ParsedLine = {
  lineNumber: number;
  description: string;
  quantity: number;
  unitCode: string | null;
  /** Precio unitario SIN impuestos (centavos). */
  unitPrice: number;
  /** Descuento total de la línea (centavos). */
  discount: number;
  charge: number;
  /** Valor de la línea sin impuestos (LineExtensionAmount, centavos). */
  base: number;
  taxCode: TaxCode | 'OTHER';
  ivaRate: number | null;
  incRate: number | null;
  ivaAmount: number;
  incAmount: number;
  otherTaxAmount: number;
  supplierCode: string | null;
  barcode: string | null;
  standardCode: { scheme: string | null; value: string } | null;
};

export type ParsedWithholding = { scheme: 'RETEIVA' | 'RETEFUENTE' | 'RETEICA' | 'OTRA'; schemeCode: string; base: number; rate: number | null; amount: number };
export type ParsedTaxSubtotal = { schemeCode: string; scheme: string; rate: number | null; base: number; tax: number };

/** Clase de documento recibido: factura de venta del proveedor o nota crédito / débito sobre una factura. */
export const RECEIVED_KINDS = ['INVOICE', 'CREDIT_NOTE', 'DEBIT_NOTE'] as const;
export type ReceivedKind = (typeof RECEIVED_KINDS)[number];
export const RECEIVED_KIND_LABELS: Record<ReceivedKind, string> = {
  INVOICE: 'Factura del proveedor',
  CREDIT_NOTE: 'Nota crédito del proveedor',
  DEBIT_NOTE: 'Nota débito del proveedor',
};

/** Conceptos de corrección de la nota crédito (anexo técnico de factura electrónica, tabla 13.2.4). */
export const CREDIT_NOTE_REASONS: Record<string, string> = {
  '1': 'Devolución de parte de los bienes o no aceptación de parte del servicio',
  '2': 'Anulación de la factura',
  '3': 'Rebaja o descuento parcial o total',
  '4': 'Ajuste de precio',
  '5': 'Descuento comercial por pronto pago',
  '6': 'Descuento comercial por volumen de ventas',
};
/** Conceptos de corrección de la nota débito (anexo técnico, tabla 13.2.5). */
export const DEBIT_NOTE_REASONS: Record<string, string> = {
  '1': 'Intereses',
  '2': 'Gastos por cobrar',
  '3': 'Cambio del valor',
  '4': 'Otros',
};

/** Factura que corrige la nota (cac:BillingReference/cac:InvoiceDocumentReference). */
export type ParsedBillingReference = { number: string; cufe: string | null; issueDate: string | null };
/** Concepto de la corrección (cac:DiscrepancyResponse). */
export type ParsedDiscrepancy = { referenceId: string | null; code: string | null; label: string | null; description: string | null };

export type ParsedInvoice = {
  /** INVOICE | CREDIT_NOTE | DEBIT_NOTE. */
  kind: ReceivedKind;
  /** CUFE de la factura o CUDE de la nota (SHA-384, 96 caracteres hexadecimales). */
  cufe: string;
  invoiceTypeCode: string | null;
  customizationId: string;
  profileId: string;
  environment: string | null;
  number: string;
  prefix: string | null;
  issueDate: string;
  issueTime: string | null;
  dueDate: string | null;
  currency: string;
  notes: string[];
  supplier: ParsedParty;
  receiver: ParsedParty;
  lines: ParsedLine[];
  taxSubtotals: ParsedTaxSubtotal[];
  withholdings: ParsedWithholding[];
  totals: { lineExtension: number; taxExclusive: number; taxInclusive: number; allowance: number; charge: number; prepaid: number; payable: number; iva: number; inc: number; otherTaxes: number; taxTotal: number; withholdingTotal: number };
  /** Notas: facturas que corrige (normalmente una). Vacío en facturas. */
  billingReferences: ParsedBillingReference[];
  /** Notas: concepto de la corrección. null en facturas. */
  discrepancy: ParsedDiscrepancy | null;
  /** true si el AttachedDocument trae la validación de la DIAN (ApplicationResponse con código 02). */
  dianValidated: boolean | null;
  warnings: string[];
};

export type ParsedUpload = { format: 'INVOICE_XML' | 'ATTACHED_DOCUMENT' | 'ZIP'; innerFormat: 'INVOICE_XML' | 'ATTACHED_DOCUMENT'; invoice: ParsedInvoice };

const ID_TYPE_BY_CODE: Record<string, string> = { '31': 'NIT', '13': 'CC', '22': 'CE', '41': 'PASAPORTE', '42': 'DOC_EXTRANJERO', '12': 'TI', '11': 'RC', '47': 'PEP', '48': 'PPT', '50': 'NIT_EXT' };
const TAX_NAMES: Record<string, string> = { '01': 'IVA', '02': 'IC', '03': 'ICA', '04': 'INC', '05': 'ReteIVA', '06': 'ReteRenta', '07': 'ReteICA', '22': 'Bolsas', ZZ: 'No aplica' };

function party(outer: XNode | null, role: 'proveedor' | 'comprador'): ParsedParty {
  const p = at(outer, 'cac:Party');
  if (!p) throw new ReceptionError(`El XML no trae los datos del ${role}.`, 'XML_MISSING_FIELD');
  const pts = at(p, 'cac:PartyTaxScheme');
  const idNode = at(pts, 'cbc:CompanyID') ?? at(p, 'cac:PartyLegalEntity/cbc:CompanyID') ?? at(p, 'cac:PartyIdentification/cbc:ID');
  const rawId = txt(idNode);
  if (!idNode || !rawId) throw new ReceptionError(`El XML no trae el número de identificación del ${role}.`, 'XML_MISSING_FIELD');
  const code = idNode.attrs.schemeName ?? '';
  const docType = ID_TYPE_BY_CODE[code] ?? (code ? `OTRO_${code.slice(0, 4)}` : 'NIT');
  const [num, dvInline] = rawId.split('-');
  const docNumber = docType === 'NIT' ? (num ?? '').replace(/\D/g, '') : rawId.replace(/[^0-9A-Za-z-]/g, '');
  if (!docNumber || docNumber.length > 20) throw new ReceptionError(`La identificación del ${role} no es válida.`, 'XML_INVALID_PARTY');
  const dvRaw = idNode.attrs.schemeID ?? dvInline;
  const dv = dvRaw !== undefined && /^\d$/.test(dvRaw.trim()) ? Number(dvRaw.trim()) : null;
  const responsibilities = txt(pts, 'cbc:TaxLevelCode')
    .split(/[;,]/)
    .map((x) => x.trim())
    .filter((x) => /^[A-Z0-9-]{2,10}$/.test(x))
    .slice(0, 8);
  const taxScheme = txt(pts, 'cac:TaxScheme/cbc:ID');
  const regime = responsibilities.includes('O-47') ? 'SIMPLE' : taxScheme === '01' ? 'RESPONSABLE_IVA' : taxScheme === 'ZZ' ? 'NO_RESPONSABLE_IVA' : null;
  const account = txt(outer, 'cbc:AdditionalAccountID');
  const addr = at(pts, 'cac:RegistrationAddress') ?? at(p, 'cac:PhysicalLocation/cac:Address');
  const name = (txt(pts, 'cbc:RegistrationName') || txt(p, 'cac:PartyLegalEntity/cbc:RegistrationName') || txt(p, 'cac:PartyName/cbc:Name')).slice(0, 200);
  if (!name) throw new ReceptionError(`El XML no trae el nombre o razón social del ${role}.`, 'XML_MISSING_FIELD');
  const email = txt(p, 'cac:Contact/cbc:ElectronicMail').slice(0, 200);
  const city = txt(addr, 'cbc:ID');
  return {
    personType: account === '1' ? 'JURIDICA' : account === '2' ? 'NATURAL' : null,
    docType,
    docTypeCode: code || '31',
    docNumber,
    dv,
    name,
    tradeName: txt(p, 'cac:PartyName/cbc:Name').slice(0, 200) || null,
    regime,
    responsibilities,
    email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null,
    phone: txt(p, 'cac:Contact/cbc:Telephone').slice(0, 30) || null,
    address: txt(addr, 'cac:AddressLine/cbc:Line').slice(0, 200) || null,
    cityCode: /^\d{5}$/.test(city) ? city : null,
    cityName: txt(addr, 'cbc:CityName').slice(0, 80) || null,
  };
}

function lineTaxCode(ivaRate: number | null, incRate: number | null, hasIva: boolean, hasInc: boolean): TaxCode | 'OTHER' {
  if (hasInc && !hasIva) return incRate === 8 ? 'INC_8' : 'OTHER';
  if (!hasIva) return 'EXCLUIDO';
  const found = (Object.keys(TAX_CODES) as TaxCode[]).find((k) => TAX_CODES[k].scheme === 'IVA' && TAX_CODES[k].rate === ivaRate);
  return found ?? 'OTHER';
}

type DocSpec = {
  kind: ReceivedKind;
  ns: string;
  /** Nombre en los mensajes ("la factura", "la nota crédito"). */
  the: string;
  key: 'CUFE' | 'CUDE';
  line: string;
  qty: string;
  totals: string[];
  typeCode: string | null;
};
const DOC_SPECS: Record<string, DocSpec> = {
  Invoice: { kind: 'INVOICE', ns: NS.invoice, the: 'la factura', key: 'CUFE', line: 'cac:InvoiceLine', qty: 'cbc:InvoicedQuantity', totals: ['cac:LegalMonetaryTotal'], typeCode: 'cbc:InvoiceTypeCode' },
  CreditNote: { kind: 'CREDIT_NOTE', ns: NS.creditNote, the: 'la nota crédito', key: 'CUDE', line: 'cac:CreditNoteLine', qty: 'cbc:CreditedQuantity', totals: ['cac:LegalMonetaryTotal'], typeCode: 'cbc:CreditNoteTypeCode' },
  // La DIAN usa RequestedMonetaryTotal en la nota débito (UBL 2.1); se acepta también LegalMonetaryTotal.
  DebitNote: { kind: 'DEBIT_NOTE', ns: NS.debitNote, the: 'la nota débito', key: 'CUDE', line: 'cac:DebitNoteLine', qty: 'cbc:DebitedQuantity', totals: ['cac:RequestedMonetaryTotal', 'cac:LegalMonetaryTotal'], typeCode: null },
};

const isDay = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
const cap = (s: string) => `${s[0]!.toUpperCase()}${s.slice(1)}`;

/** Facturas que corrige la nota y concepto de la corrección (solo notas). */
function noteReferences(root: XNode, spec: DocSpec, warnings: string[]) {
  const billingReferences: ParsedBillingReference[] = [];
  for (const br of all(root, 'cac:BillingReference').slice(0, 20)) {
    const ref = at(br, 'cac:InvoiceDocumentReference');
    if (!ref) continue;
    const number = txt(ref, 'cbc:ID').replace(/[^0-9A-Za-z\-/ .]/g, '').slice(0, 40);
    const rawCufe = txt(ref, 'cbc:UUID').toLowerCase();
    const cufe = /^[a-f0-9]{96}$/.test(rawCufe) ? rawCufe : null;
    if (rawCufe && !cufe) warnings.push(`El CUFE de la factura que corrige ${spec.the} no es válido: no la pudimos relacionar automáticamente.`);
    const day = txt(ref, 'cbc:IssueDate');
    if (number || cufe) billingReferences.push({ number, cufe, issueDate: isDay(day) ? day : null });
  }
  if (!billingReferences.length) warnings.push(`${cap(spec.the)} no indica la factura que corrige: relaciónala tú al registrarla.`);
  const dr = at(root, 'cac:DiscrepancyResponse');
  if (!dr) warnings.push(`${cap(spec.the)} no trae el concepto de la corrección.`);
  const code = txt(dr, 'cbc:ResponseCode').slice(0, 4) || null;
  const labels = spec.kind === 'CREDIT_NOTE' ? CREDIT_NOTE_REASONS : DEBIT_NOTE_REASONS;
  const discrepancy: ParsedDiscrepancy = {
    referenceId: txt(dr, 'cbc:ReferenceID').slice(0, 40) || null,
    code,
    label: code ? (labels[code] ?? null) : null,
    description: txt(dr, 'cbc:Description').replace(/\s+/g, ' ').slice(0, 300) || null,
  };
  return { billingReferences, discrepancy };
}

/**
 * Extrae el documento de un elemento raíz Invoice, CreditNote o DebitNote (UBL 2.1, anexo DIAN).
 * Las notas usan el CUDE (cbc:UUID) y referencian la factura que corrigen (BillingReference).
 */
export function extractDocument(root: XNode): ParsedInvoice {
  const spec = Object.prototype.hasOwnProperty.call(DOC_SPECS, root.name) ? DOC_SPECS[root.name] : undefined;
  if (!spec || root.ns !== spec.ns) {
    throw new ReceptionError('El archivo no es una factura ni una nota crédito o débito electrónica UBL 2.1 (se esperaba Invoice, CreditNote o DebitNote).', 'NOT_AN_INVOICE');
  }
  const isNote = spec.kind !== 'INVOICE';
  const warnings: string[] = [];
  const ubl = txt(root, 'cbc:UBLVersionID');
  if (ubl !== 'UBL 2.1') throw new ReceptionError(`La versión UBL del documento es "${ubl.slice(0, 20) || 'sin versión'}"; se esperaba UBL 2.1.`, 'XML_UBL_VERSION');
  const customizationId = txt(root, 'cbc:CustomizationID');
  const profileId = txt(root, 'cbc:ProfileID');
  if (!customizationId) throw new ReceptionError('El XML no trae el CustomizationID (tipo de operación).', 'XML_MISSING_FIELD');
  if (!profileId) throw new ReceptionError('El XML no trae el ProfileID (versión del documento DIAN).', 'XML_MISSING_FIELD');
  if (!/DIAN 2\.1/i.test(profileId)) warnings.push(`El ProfileID "${profileId.slice(0, 80)}" no corresponde al formato DIAN 2.1.`);
  const cufe = txt(root, 'cbc:UUID').toLowerCase();
  if (!/^[a-f0-9]{96}$/.test(cufe)) throw new ReceptionError(`El ${spec.key} de ${spec.the} (cbc:UUID) no es válido: debe ser un código SHA-384 de 96 caracteres.`, 'XML_INVALID_CUFE');
  const number = txt(root, 'cbc:ID').slice(0, 40);
  if (!number) throw new ReceptionError(`El XML no trae el número de ${spec.the}.`, 'XML_MISSING_FIELD');
  const issueDate = txt(root, 'cbc:IssueDate');
  if (!isDay(issueDate)) throw new ReceptionError('El XML no trae una fecha de emisión válida.', 'XML_MISSING_FIELD');
  const dueRaw = txt(root, 'cbc:DueDate') || txt(root, 'cac:PaymentMeans/cbc:PaymentDueDate');
  const typeCode = (spec.typeCode ? txt(root, spec.typeCode) : '').slice(0, 4) || null;
  if (spec.kind === 'INVOICE' && typeCode && !['01', '02', '03', '04'].includes(typeCode)) throw new ReceptionError(`El tipo de factura ${typeCode} no se puede recibir como compra.`, 'UNSUPPORTED_DOCUMENT');
  // 91 = nota crédito electrónica. Otros (p. ej. 95, nota de ajuste del documento soporte) no los emite un proveedor con factura.
  if (spec.kind === 'CREDIT_NOTE' && typeCode && typeCode !== '91') throw new ReceptionError(`El tipo de nota crédito ${typeCode} no se puede recibir de un proveedor.`, 'UNSUPPORTED_DOCUMENT');
  const currency = (txt(root, 'cbc:DocumentCurrencyCode') || 'COP').slice(0, 3).toUpperCase();
  if (currency !== 'COP') warnings.push(`${cap(spec.the)} está en ${currency}: los valores se muestran en esa moneda.`);

  const supplier = party(at(root, 'cac:AccountingSupplierParty'), 'proveedor');
  const receiver = party(at(root, 'cac:AccountingCustomerParty'), 'comprador');
  if (supplier.docType === 'NIT') {
    if (!/^\d{5,15}$/.test(supplier.docNumber)) throw new ReceptionError('El NIT del proveedor no es válido.', 'XML_INVALID_PARTY');
    if (supplier.dv === null) throw new ReceptionError('El XML no trae el dígito de verificación (DV) del NIT del proveedor.', 'XML_MISSING_FIELD');
    if (supplier.dv !== nitCheckDigit(supplier.docNumber)) throw new ReceptionError(`El dígito de verificación del NIT del proveedor (${supplier.docNumber}-${supplier.dv}) no es correcto.`, 'SUPPLIER_DV_INVALID');
  } else warnings.push('El emisor no está identificado con NIT.');

  const prefix = txt(find(root, 'sts:AuthorizedInvoices') ?? undefined, 'sts:Prefix') || null;
  const refs = isNote ? noteReferences(root, spec, warnings) : { billingReferences: [], discrepancy: null };

  const lineNodes = all(root, spec.line);
  if (!lineNodes.length) throw new ReceptionError(`${cap(spec.the)} no tiene líneas de detalle.`, 'XML_MISSING_FIELD');
  if (lineNodes.length > RECEPTION_LIMITS.maxLines) throw new ReceptionError(`${cap(spec.the)} tiene más de ${RECEPTION_LIMITS.maxLines} líneas.`, 'XML_TOO_COMPLEX');
  const lines: ParsedLine[] = lineNodes.map((l, i) => {
    const qtyNode = at(l, spec.qty);
    const quantity = toQuantity(txt(qtyNode) || '1');
    const base = toCents(txt(l, 'cbc:LineExtensionAmount'), 'valor de la línea');
    let discount = 0;
    let charge = 0;
    for (const ac of all(l, 'cac:AllowanceCharge')) {
      const amount = toCents(txt(ac, 'cbc:Amount'), 'descuento');
      if (txt(ac, 'cbc:ChargeIndicator') === 'true') charge += amount;
      else discount += amount;
    }
    let ivaRate: number | null = null;
    let incRate: number | null = null;
    let ivaAmount = 0;
    let incAmount = 0;
    let otherTaxAmount = 0;
    let hasIva = false;
    let hasInc = false;
    for (const tt of all(l, 'cac:TaxTotal')) {
      for (const st of all(tt, 'cac:TaxSubtotal')) {
        const scheme = txt(st, 'cac:TaxCategory/cac:TaxScheme/cbc:ID');
        const amount = toCents(txt(st, 'cbc:TaxAmount'), 'impuesto');
        const pct = rate(txt(st, 'cac:TaxCategory/cbc:Percent'));
        if (scheme === '01') {
          hasIva = true;
          ivaRate = pct;
          ivaAmount += amount;
        } else if (scheme === '04') {
          hasInc = true;
          incRate = pct;
          incAmount += amount;
        } else otherTaxAmount += amount;
      }
    }
    const priceAmount = txt(l, 'cac:Price/cbc:PriceAmount');
    const baseQty = Number(txt(l, 'cac:Price/cbc:BaseQuantity') || '1') || 1;
    const unitPrice = priceAmount ? Math.round(toCents(priceAmount, 'precio') / baseQty) : Math.round((base + discount - charge) / quantity);
    const descriptions = all(l, 'cac:Item/cbc:Description').map((d) => d.text.trim()).filter(Boolean);
    const description = (descriptions.join(' ') || txt(l, 'cac:Item/cbc:Name') || `Línea ${i + 1}`).replace(/\s+/g, ' ').slice(0, 300);
    const supplierCode = txt(l, 'cac:Item/cac:SellersItemIdentification/cbc:ID').slice(0, 60) || null;
    const std = at(l, 'cac:Item/cac:StandardItemIdentification/cbc:ID');
    const stdValue = txt(std).slice(0, 60);
    const stdScheme = std?.attrs.schemeID ?? null;
    // 010 = GTIN (código de barras). Un código de 8 a 14 dígitos con el esquema 999 también suele ser un EAN.
    const barcode = stdValue && (stdScheme === '010' || /^\d{8,14}$/.test(stdValue)) ? stdValue : null;
    return {
      lineNumber: Number(txt(l, 'cbc:ID')) || i + 1,
      description,
      quantity,
      unitCode: qtyNode?.attrs.unitCode?.slice(0, 10) ?? null,
      unitPrice,
      discount,
      charge,
      base,
      taxCode: lineTaxCode(ivaRate, incRate, hasIva, hasInc),
      ivaRate,
      incRate,
      ivaAmount,
      incAmount,
      otherTaxAmount,
      supplierCode,
      barcode,
      standardCode: stdValue ? { scheme: stdScheme, value: stdValue } : null,
    };
  });

  const taxSubtotals: ParsedTaxSubtotal[] = [];
  for (const tt of all(root, 'cac:TaxTotal')) {
    for (const st of all(tt, 'cac:TaxSubtotal')) {
      const code = txt(st, 'cac:TaxCategory/cac:TaxScheme/cbc:ID').slice(0, 4);
      taxSubtotals.push({ schemeCode: code, scheme: TAX_NAMES[code] ?? txt(st, 'cac:TaxCategory/cac:TaxScheme/cbc:Name').slice(0, 40), rate: rate(txt(st, 'cac:TaxCategory/cbc:Percent')), base: toCents(txt(st, 'cbc:TaxableAmount'), 'base'), tax: toCents(txt(st, 'cbc:TaxAmount'), 'impuesto') });
    }
  }
  const withholdings: ParsedWithholding[] = [];
  for (const wt of all(root, 'cac:WithholdingTaxTotal')) {
    for (const st of all(wt, 'cac:TaxSubtotal')) {
      const code = txt(st, 'cac:TaxCategory/cac:TaxScheme/cbc:ID').slice(0, 4);
      withholdings.push({
        scheme: code === '05' ? 'RETEIVA' : code === '06' ? 'RETEFUENTE' : code === '07' ? 'RETEICA' : 'OTRA',
        schemeCode: code,
        base: toCents(txt(st, 'cbc:TaxableAmount'), 'base'),
        rate: rate(txt(st, 'cac:TaxCategory/cbc:Percent')),
        amount: toCents(txt(st, 'cbc:TaxAmount'), 'retención'),
      });
    }
  }
  const lmt = spec.totals.map((t) => at(root, t)).find(Boolean) ?? null;
  if (!lmt) throw new ReceptionError(`El XML no trae los totales de ${spec.the} (${spec.totals[0]!.slice(4)}).`, 'XML_MISSING_FIELD');
  const payableRaw = txt(lmt, 'cbc:PayableAmount');
  if (!payableRaw) throw new ReceptionError('El XML no trae el valor total a pagar.', 'XML_MISSING_FIELD');
  const sumScheme = (code: string) => taxSubtotals.filter((t) => t.schemeCode === code).reduce((s, t) => s + t.tax, 0);
  const iva = sumScheme('01');
  const inc = sumScheme('04');
  const taxTotal = taxSubtotals.reduce((s, t) => s + t.tax, 0);
  const totals = {
    lineExtension: toCents(txt(lmt, 'cbc:LineExtensionAmount'), 'subtotal'),
    taxExclusive: toCents(txt(lmt, 'cbc:TaxExclusiveAmount'), 'base gravable'),
    taxInclusive: toCents(txt(lmt, 'cbc:TaxInclusiveAmount'), 'total con impuestos'),
    allowance: toCents(txt(lmt, 'cbc:AllowanceTotalAmount'), 'descuentos'),
    charge: toCents(txt(lmt, 'cbc:ChargeTotalAmount'), 'cargos'),
    prepaid: toCents(txt(lmt, 'cbc:PrepaidAmount'), 'anticipos'),
    payable: toCents(payableRaw, 'total'),
    iva,
    inc,
    otherTaxes: taxTotal - iva - inc,
    taxTotal,
    withholdingTotal: withholdings.reduce((s, w) => s + w.amount, 0),
  };
  if (totals.payable < 0 || totals.lineExtension < 0) throw new ReceptionError(`${cap(spec.the)} tiene totales negativos.`, 'XML_INVALID_AMOUNT');
  const linesBase = lines.reduce((s, l) => s + l.base, 0);
  if (Math.abs(linesBase - totals.lineExtension) > lines.length) warnings.push(`La suma de las líneas no coincide con el subtotal de ${spec.the}: revisa los valores antes de registrarla.`);

  return {
    kind: spec.kind,
    cufe,
    invoiceTypeCode: typeCode,
    customizationId: customizationId.slice(0, 10),
    profileId: profileId.slice(0, 200),
    environment: txt(root, 'cbc:ProfileExecutionID').slice(0, 2) || null,
    number,
    prefix: prefix?.slice(0, 10) ?? null,
    issueDate,
    issueTime: txt(root, 'cbc:IssueTime').slice(0, 20) || null,
    dueDate: /^\d{4}-\d{2}-\d{2}$/.test(dueRaw) ? dueRaw : null,
    currency,
    notes: all(root, 'cbc:Note')
      .map((n) => n.text.trim().slice(0, 500))
      .filter(Boolean)
      .slice(0, 5),
    supplier,
    receiver,
    lines,
    taxSubtotals,
    withholdings,
    totals,
    billingReferences: refs.billingReferences,
    discrepancy: refs.discrepancy,
    dianValidated: null,
    warnings,
  };
}

/** Compatibilidad: nombre anterior (antes solo se recibían facturas). */
export const extractInvoice = extractDocument;

/** AttachedDocument (contenedor de la DIAN): saca la factura embebida (CDATA) y la validación de la DIAN. */
function fromAttached(root: XNode): { invoice: ParsedInvoice } {
  const embedded = txt(root, 'cac:Attachment/cac:ExternalReference/cbc:Description');
  if (!embedded) throw new ReceptionError('El AttachedDocument no trae la factura o nota embebida.', 'XML_MISSING_FIELD');
  const inner = parseXml(embedded);
  if (inner.name === 'AttachedDocument') throw new ReceptionError('El AttachedDocument trae otro contenedor anidado: no se permite.', 'XML_NESTED');
  const invoice = extractDocument(inner);
  const parentCufe = txt(root, 'cac:ParentDocumentLineReference/cac:DocumentReference/cbc:UUID').toLowerCase();
  if (parentCufe && parentCufe !== invoice.cufe) {
    throw new ReceptionError(`El ${invoice.kind === 'INVOICE' ? 'CUFE' : 'CUDE'} del contenedor (AttachedDocument) no coincide con el del documento embebido.`, 'XML_CUFE_MISMATCH');
  }
  // Validación previa de la DIAN (ApplicationResponse embebido): 02 = documento validado.
  const validation = txt(root, 'cac:ParentDocumentLineReference/cac:DocumentReference/cac:Attachment/cac:ExternalReference/cbc:Description');
  if (validation) {
    try {
      const ar = parseXml(validation);
      const code = ar.name === 'ApplicationResponse' ? txt(find(ar, 'cac:Response') ?? undefined, 'cbc:ResponseCode') : '';
      invoice.dianValidated = code === '02';
      if (code && code !== '02') invoice.warnings.push('La validación de la DIAN incluida en el archivo no es "documento validado": confirma el estado de la factura en el portal de la DIAN.');
    } catch {
      invoice.dianValidated = null;
    }
  }
  return { invoice };
}

function parseDocumentXml(buf: Buffer): { innerFormat: 'INVOICE_XML' | 'ATTACHED_DOCUMENT'; invoice: ParsedInvoice } {
  const root = parseXml(decodeXml(buf));
  if (root.name === 'AttachedDocument' && root.ns === NS.attached) return { innerFormat: 'ATTACHED_DOCUMENT', ...fromAttached(root) };
  return { innerFormat: 'INVOICE_XML', invoice: extractDocument(root) };
}

// ───────────────────────── ZIP ─────────────────────────

const isZip = (b: Buffer) => b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && (b[2] === 0x03 || b[2] === 0x05) && (b[3] === 0x04 || b[3] === 0x06);

/** Ruta de entrada segura: sin "..", sin rutas absolutas, sin unidades ni barras invertidas ni caracteres de control. */
export function safeEntryName(name: string) {
  if (!name || name.length > 200) return false;
  if (/[\\\0-\x1f]/.test(name) || name.startsWith('/') || /^[A-Za-z]:/.test(name)) return false;
  return !name.split('/').some((seg) => seg === '..' || seg === '.');
}

const ARCHIVE_EXT = /\.(zip|rar|7z|gz|tgz|tar|bz2|xz|jar)$/i;

type JSZipStream = { on(ev: string, cb: (...a: never[]) => void): JSZipStream; pause(): JSZipStream; resume(): JSZipStream };

async function readEntryCapped(file: JSZip.JSZipObject, max: number): Promise<Buffer> {
  const declared = (file as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize;
  if (typeof declared === 'number' && declared > max) throw new ReceptionError('El XML dentro del ZIP supera el tamaño máximo de 2 MB.', 'FILE_TOO_LARGE', 413);
  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let done = false;
    // internalStream existe en JSZip 3 aunque no esté en sus tipos: descomprime por partes (permite cortar a tiempo).
    const stream = (file as unknown as { internalStream(t: 'nodebuffer'): JSZipStream }).internalStream('nodebuffer');
    stream
      .on('data', (chunk: Buffer) => {
        if (done) return;
        total += chunk.length;
        if (total > max) {
          done = true;
          stream.pause();
          reject(new ReceptionError('El XML dentro del ZIP supera el tamaño máximo de 2 MB (posible bomba de compresión).', 'FILE_TOO_LARGE', 413));
          return;
        }
        chunks.push(chunk);
      })
      .on('error', (e: Error) => {
        if (done) return;
        done = true;
        reject(new ReceptionError(`El ZIP está dañado: ${String(e.message).slice(0, 120)}`, 'ZIP_INVALID'));
      })
      .on('end', () => {
        if (done) return;
        done = true;
        resolve(Buffer.concat(chunks));
      })
      .resume();
  });
}

async function fromZip(buf: Buffer) {
  if (buf.length > RECEPTION_LIMITS.zipBytes) throw new ReceptionError('El ZIP supera el tamaño máximo de 5 MB.', 'FILE_TOO_LARGE', 413);
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buf, { checkCRC32: true, createFolders: false });
  } catch (e) {
    throw new ReceptionError(`El archivo ZIP no es válido: ${String((e as Error).message ?? '').slice(0, 120)}`, 'ZIP_INVALID');
  }
  const entries = Object.values(zip.files);
  if (entries.length > RECEPTION_LIMITS.zipEntries) throw new ReceptionError(`El ZIP tiene demasiados archivos (máximo ${RECEPTION_LIMITS.zipEntries}).`, 'ZIP_TOO_MANY_ENTRIES');
  for (const e of entries) {
    if (!safeEntryName(e.name)) throw new ReceptionError('El ZIP contiene rutas de archivo no permitidas.', 'ZIP_UNSAFE_PATH');
    if (!e.dir && ARCHIVE_EXT.test(e.name)) throw new ReceptionError('El ZIP contiene otro archivo comprimido: no se permiten ZIP anidados.', 'ZIP_NESTED');
  }
  const xmls = entries.filter((e) => !e.dir && /\.xml$/i.test(e.name));
  if (!xmls.length) throw new ReceptionError('El ZIP no contiene ningún XML de factura electrónica.', 'ZIP_NO_XML');
  if (xmls.length > RECEPTION_LIMITS.zipXmlEntries) throw new ReceptionError('El ZIP contiene demasiados XML: sube una factura por archivo.', 'ZIP_TOO_MANY_ENTRIES');
  let firstError: ReceptionError | null = null;
  for (const e of xmls) {
    const data = await readEntryCapped(e, RECEPTION_LIMITS.xmlBytes);
    if (isZip(data)) throw new ReceptionError('El ZIP contiene otro archivo comprimido: no se permiten ZIP anidados.', 'ZIP_NESTED');
    try {
      return parseDocumentXml(data);
    } catch (err) {
      // Los errores de seguridad o tamaño no se ocultan intentando con otra entrada.
      if (err instanceof ReceptionError && ['XML_DTD_NOT_ALLOWED', 'FILE_TOO_LARGE', 'XML_TOO_COMPLEX', 'XML_NESTED'].includes(err.code)) throw err;
      firstError ??= err instanceof ReceptionError ? err : new ReceptionError('El XML del ZIP no es válido.', 'XML_INVALID');
    }
  }
  throw firstError!;
}

/** Punto de entrada: XML de factura, AttachedDocument o ZIP con cualquiera de los dos. */
export async function parseReceivedUpload(buf: Buffer): Promise<ParsedUpload> {
  if (!buf?.length) throw new ReceptionError('El archivo está vacío.', 'FILE_REQUIRED');
  if (isZip(buf)) {
    const r = await fromZip(buf);
    return { format: 'ZIP', ...r };
  }
  const r = parseDocumentXml(buf);
  return { format: r.innerFormat, ...r };
}
