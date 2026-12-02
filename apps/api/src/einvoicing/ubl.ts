import { DOCUMENT_TYPES, ID_TYPES, isSupportDocumentType, nitCheckDigit, type EDocumentType, type FiscalParty, type InvoiceLineResult, type TaxSubtotal, type WithholdingResult } from '@vendeya/shared';
import { createHash } from 'node:crypto';

/**
 * Construcción de los artefactos técnicos del documento electrónico según el Anexo Técnico de
 * Factura Electrónica de Venta v1.9 (UBL 2.1): CUFE/CUDE (SHA-384), cadena del QR y XML.
 * Es código puro y determinístico: el proveedor simulado lo usa tal cual; un proveedor real
 * genera y firma su propio XML (aquí solo se valida que el CUFE coincida).
 */

export type Environment = 'HABILITACION' | 'PRODUCCION';

export type PartySnapshot = FiscalParty & { finalConsumer?: boolean };

export type ResolutionSnapshot = {
  resolutionNumber: string;
  prefix: string;
  rangeFrom: number;
  rangeTo: number;
  validFrom: string;
  validTo: string;
  internal: boolean;
};

/** Lo mínimo que se necesita para producir el XML/CUFE (coincide con columnas de ElectronicDocument). */
export type UblDocument = {
  id: string;
  type: EDocumentType;
  environment: Environment;
  prefix: string | null;
  number: number | null;
  fullNumber: string | null;
  issueDate: Date;
  dueDate: Date | null;
  customer: PartySnapshot;
  seller: PartySnapshot;
  lines: InvoiceLineResult[];
  taxSubtotals: TaxSubtotal[];
  withholdings: WithholdingResult[];
  lineExtension: number;
  taxExclusive: number;
  taxTotal: number;
  ivaTotal: number;
  incTotal: number;
  payable: number;
  paymentMeans: string;
  notes: string | null;
  orderIds: string[];
  resolution: ResolutionSnapshot | null;
  reasonCode: string | null;
  reasonDescription: string | null;
  related: { fullNumber: string; cufe: string; issueDate: Date } | null;
  /** Emitido en contingencia (venta POS sin conexión transmitida después). Ver docs/facturacion.md. */
  contingency?: boolean;
  /** Documento soporte: residencia del vendedor no obligado (CustomizationID 10/11). */
  supplierResidency?: 'RESIDENT' | 'NON_RESIDENT';
};

export type SoftwareInfo = { providerNit: string; softwareId: string; softwarePin: string; technicalKey: string | null };

/** Centavos → "1234.50" (formato numérico del anexo: punto decimal, 2 decimales, sin separador de miles). */
export function money(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(Math.trunc(cents));
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

/** Fecha y hora de emisión en hora de Colombia (UTC-5, sin horario de verano). */
export function bogotaDateTime(d: Date) {
  const local = new Date(d.getTime() - 5 * 3600_000).toISOString();
  return { date: local.slice(0, 10), time: `${local.slice(11, 19)}-05:00` };
}

export const ambientCode = (env: Environment) => (env === 'PRODUCCION' ? '1' : '2');

export const sha384 = (s: string) => createHash('sha384').update(s, 'utf8').digest('hex');

/**
 * CUFE (factura y POS con clave técnica) o CUDE (notas, con el PIN del software):
 * NumFac + FecFac + HorFac + ValFac + 01 + ValIva + 04 + ValINC + 03 + ValICA + ValTot + NitOFE + NumAdq + (ClTec | PIN) + TipoAmbiente
 */
export function documentKeyString(doc: Pick<UblDocument, 'fullNumber' | 'issueDate' | 'lineExtension' | 'ivaTotal' | 'incTotal' | 'payable' | 'seller' | 'customer' | 'environment' | 'type'>, sw: Pick<SoftwareInfo, 'technicalKey' | 'softwarePin'>) {
  const { date, time } = bogotaDateTime(doc.issueDate);
  if (isSupportDocumentType(doc.type)) {
    // CUDS (documento soporte y nota de ajuste, anexo técnico del documento soporte):
    // NumDS + FecDS + HorDS + ValDS + 01 + ValImp + ValTol + NumSNO (vendedor no obligado) + NITABS (comprador) + PIN + TipoAmbiente
    return [doc.fullNumber ?? '', date, time, money(doc.lineExtension), '01', money(doc.ivaTotal), money(doc.payable), doc.seller.idNumber, doc.customer.idNumber, sw.softwarePin, ambientCode(doc.environment)].join('');
  }
  const usesTechKey = doc.type === 'INVOICE';
  const secret = usesTechKey ? (sw.technicalKey ?? '') : sw.softwarePin;
  return [
    doc.fullNumber ?? '',
    date,
    time,
    money(doc.lineExtension),
    '01',
    money(doc.ivaTotal),
    '04',
    money(doc.incTotal),
    '03',
    money(0),
    money(doc.payable),
    doc.seller.idNumber,
    doc.customer.idNumber,
    secret,
    ambientCode(doc.environment),
  ].join('');
}

export function computeDocumentKey(doc: Parameters<typeof documentKeyString>[0], sw: Parameters<typeof documentKeyString>[1]) {
  return sha384(documentKeyString(doc, sw));
}

export const qrUrl = (env: Environment, key: string) =>
  `https://catalogo-vpfe${env === 'PRODUCCION' ? '' : '-hab'}.dian.gov.co/document/searchqr?documentkey=${key}`;

/** Cadena del código QR de la representación gráfica (anexo técnico, sección del QR). */
export function qrString(doc: Pick<UblDocument, 'fullNumber' | 'issueDate' | 'lineExtension' | 'ivaTotal' | 'incTotal' | 'payable' | 'seller' | 'customer' | 'environment'> & { type?: UblDocument['type'] }, key: string) {
  const { date, time } = bogotaDateTime(doc.issueDate);
  if (doc.type && isSupportDocumentType(doc.type)) {
    return [
      `NumDS: ${doc.fullNumber ?? ''}`,
      `FecDS: ${date}`,
      `HorDS: ${time}`,
      `NumSNO: ${doc.seller.idNumber}`,
      `DocABS: ${doc.customer.idNumber}`,
      `ValDS: ${money(doc.lineExtension)}`,
      `ValIva: ${money(doc.ivaTotal)}`,
      `ValTolDS: ${money(doc.payable)}`,
      `CUDS: ${key}`,
      `QRCode: ${qrUrl(doc.environment, key)}`,
    ].join('\n');
  }
  return [
    `NumFac: ${doc.fullNumber ?? ''}`,
    `FecFac: ${date}`,
    `HorFac: ${time}`,
    `NitFac: ${doc.seller.idNumber}`,
    `DocAdq: ${doc.customer.idNumber}`,
    `ValFac: ${money(doc.lineExtension)}`,
    `ValIva: ${money(doc.ivaTotal)}`,
    `ValOtroIm: ${money(doc.incTotal)}`,
    `ValTolFac: ${money(doc.payable)}`,
    `CUFE: ${key}`,
    `QRCode: ${qrUrl(doc.environment, key)}`,
  ].join('\n');
}

/** Código de seguridad del software: SHA-384(SoftwareID + PIN + NumFac). */
export const softwareSecurityCode = (sw: SoftwareInfo, fullNumber: string) => sha384(`${sw.softwareId}${sw.softwarePin}${fullNumber}`);

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!);

/** Medios de pago (lista 13.3.4.2 del anexo) y forma de pago (1 contado / 2 crédito). */
export const PAYMENT_MEANS: Record<string, { code: string; form: '1' | '2'; label: string }> = {
  CASH: { code: '10', form: '1', label: 'Efectivo' },
  TRANSFER: { code: '47', form: '1', label: 'Transferencia débito bancaria' },
  CARD: { code: '48', form: '1', label: 'Tarjeta crédito' },
  CREDIT: { code: 'ZZZ', form: '2', label: 'Crédito (acuerdo mutuo)' },
};

const TAX_NAMES: Record<string, string> = { '01': 'IVA', '04': 'INC', '05': 'ReteIVA', '06': 'ReteRenta', '07': 'ReteICA' };

function partyXml(tag: 'AccountingSupplierParty' | 'AccountingCustomerParty', p: PartySnapshot) {
  const idType = ID_TYPES[p.idType]?.code ?? '13';
  const isNit = p.idType === 'NIT';
  const dv = isNit ? (p.dv ?? nitCheckDigit(p.idNumber)) : undefined;
  const idAttrs = `schemeAgencyID="195" schemeAgencyName="CO, DIAN (Dirección de Impuestos y Aduanas Nacionales)"${isNit ? ` schemeID="${dv}"` : ''} schemeName="${idType}"`;
  const city = p.cityCode ?? '';
  const address = city
    ? `<cac:RegistrationAddress><cbc:ID>${esc(city)}</cbc:ID><cbc:CountrySubentityCode>${esc(city.slice(0, 2))}</cbc:CountrySubentityCode><cac:AddressLine><cbc:Line>${esc(p.address ?? '')}</cbc:Line></cac:AddressLine><cac:Country><cbc:IdentificationCode>CO</cbc:IdentificationCode><cbc:Name languageID="es">Colombia</cbc:Name></cac:Country></cac:RegistrationAddress>`
    : '';
  const responsibilities = (p.responsibilities?.length ? p.responsibilities : ['R-99-PN']).join(';');
  const taxScheme = p.regime === 'RESPONSABLE_IVA' ? '<cbc:ID>01</cbc:ID><cbc:Name>IVA</cbc:Name>' : '<cbc:ID>ZZ</cbc:ID><cbc:Name>No aplica</cbc:Name>';
  return `<cac:${tag}><cbc:AdditionalAccountID>${p.personType === 'JURIDICA' ? '1' : '2'}</cbc:AdditionalAccountID><cac:Party>${
    p.tradeName ? `<cac:PartyName><cbc:Name>${esc(p.tradeName)}</cbc:Name></cac:PartyName>` : `<cac:PartyName><cbc:Name>${esc(p.name)}</cbc:Name></cac:PartyName>`
  }<cac:PartyTaxScheme><cbc:RegistrationName>${esc(p.name)}</cbc:RegistrationName><cbc:CompanyID ${idAttrs}>${esc(p.idNumber)}</cbc:CompanyID><cbc:TaxLevelCode listName="48">${esc(responsibilities)}</cbc:TaxLevelCode>${address}<cac:TaxScheme>${taxScheme}</cac:TaxScheme></cac:PartyTaxScheme><cac:PartyLegalEntity><cbc:RegistrationName>${esc(p.name)}</cbc:RegistrationName><cbc:CompanyID ${idAttrs}>${esc(p.idNumber)}</cbc:CompanyID></cac:PartyLegalEntity>${
    p.email || p.phone ? `<cac:Contact>${p.phone ? `<cbc:Telephone>${esc(p.phone)}</cbc:Telephone>` : ''}${p.email ? `<cbc:ElectronicMail>${esc(p.email)}</cbc:ElectronicMail>` : ''}</cac:Contact>` : ''
  }</cac:Party></cac:${tag}>`;
}

function taxTotalsXml(subtotals: TaxSubtotal[]) {
  const byScheme = new Map<string, TaxSubtotal[]>();
  for (const t of subtotals) byScheme.set(t.schemeCode, [...(byScheme.get(t.schemeCode) ?? []), t]);
  return [...byScheme.entries()]
    .map(([code, list]) => {
      const total = list.reduce((s, t) => s + t.tax, 0);
      const subs = list
        .map((t) => `<cac:TaxSubtotal><cbc:TaxableAmount currencyID="COP">${money(t.base)}</cbc:TaxableAmount><cbc:TaxAmount currencyID="COP">${money(t.tax)}</cbc:TaxAmount><cac:TaxCategory><cbc:Percent>${t.rate.toFixed(2)}</cbc:Percent><cac:TaxScheme><cbc:ID>${code}</cbc:ID><cbc:Name>${TAX_NAMES[code]}</cbc:Name></cac:TaxScheme></cac:TaxCategory></cac:TaxSubtotal>`)
        .join('');
      return `<cac:TaxTotal><cbc:TaxAmount currencyID="COP">${money(total)}</cbc:TaxAmount><cbc:RoundingAmount currencyID="COP">0.00</cbc:RoundingAmount>${subs}</cac:TaxTotal>`;
    })
    .join('');
}

function withholdingXml(list: WithholdingResult[]) {
  return list
    .map(
      (w) =>
        `<cac:WithholdingTaxTotal><cbc:TaxAmount currencyID="COP">${money(w.amount)}</cbc:TaxAmount><cac:TaxSubtotal><cbc:TaxableAmount currencyID="COP">${money(w.base)}</cbc:TaxableAmount><cbc:TaxAmount currencyID="COP">${money(w.amount)}</cbc:TaxAmount><cac:TaxCategory><cbc:Percent>${esc(w.rateLabel.replace(/[^\d,]/g, '').replace(',', '.'))}</cbc:Percent><cac:TaxScheme><cbc:ID>${w.schemeCode}</cbc:ID><cbc:Name>${TAX_NAMES[w.schemeCode]}</cbc:Name></cac:TaxScheme></cac:TaxCategory></cac:TaxSubtotal></cac:WithholdingTaxTotal>`,
    )
    .join('');
}

function lineXml(tag: 'InvoiceLine' | 'CreditNoteLine' | 'DebitNoteLine', qtyTag: string, l: InvoiceLineResult, extra = '') {
  const unitBase = l.quantity ? Math.round((l.base + (l.discountGross ? Math.round((l.discountGross * l.base) / Math.max(l.gross, 1)) : 0)) / l.quantity) : 0;
  const allowance = l.discountGross
    ? `<cac:AllowanceCharge><cbc:ID>1</cbc:ID><cbc:ChargeIndicator>false</cbc:ChargeIndicator><cbc:AllowanceChargeReason>Descuento</cbc:AllowanceChargeReason><cbc:Amount currencyID="COP">${money(Math.round((l.discountGross * 100) / (100 + l.rate)))}</cbc:Amount></cac:AllowanceCharge>`
    : '';
  const tax = l.scheme
    ? `<cac:TaxTotal><cbc:TaxAmount currencyID="COP">${money(l.tax)}</cbc:TaxAmount><cac:TaxSubtotal><cbc:TaxableAmount currencyID="COP">${money(l.base)}</cbc:TaxableAmount><cbc:TaxAmount currencyID="COP">${money(l.tax)}</cbc:TaxAmount><cac:TaxCategory><cbc:Percent>${l.rate.toFixed(2)}</cbc:Percent><cac:TaxScheme><cbc:ID>${l.scheme === 'IVA' ? '01' : '04'}</cbc:ID><cbc:Name>${l.scheme}</cbc:Name></cac:TaxScheme></cac:TaxCategory></cac:TaxSubtotal></cac:TaxTotal>`
    : '';
  return `<cac:${tag}><cbc:ID>${l.lineNumber}</cbc:ID><cbc:${qtyTag} unitCode="94">${l.quantity}</cbc:${qtyTag}><cbc:LineExtensionAmount currencyID="COP">${money(l.base)}</cbc:LineExtensionAmount>${extra}${allowance}${tax}<cac:Item><cbc:Description>${esc(l.description)}</cbc:Description>${
    l.sku ? `<cac:SellersItemIdentification><cbc:ID>${esc(l.sku)}</cbc:ID></cac:SellersItemIdentification>` : ''
  }<cac:StandardItemIdentification><cbc:ID schemeID="999" schemeName="Estándar de adopción del contribuyente">${esc(l.sku ?? String(l.lineNumber))}</cbc:ID></cac:StandardItemIdentification></cac:Item><cac:Price><cbc:PriceAmount currencyID="COP">${money(unitBase)}</cbc:PriceAmount><cbc:BaseQuantity unitCode="94">1</cbc:BaseQuantity></cac:Price></cac:${tag}>`;
}

/**
 * XML UBL 2.1 con la estructura del anexo técnico. La segunda UBLExtension queda reservada para la
 * firma XAdES-EPES que aplica el proveedor tecnológico (VendeYa no custodia certificados).
 */
export function buildUblXml(doc: UblDocument, sw: SoftwareInfo, key: string, qr: string): string {
  const support = isSupportDocumentType(doc.type);
  const root = doc.type === 'CREDIT_NOTE' || doc.type === 'SUPPORT_ADJUSTMENT_NOTE' ? 'CreditNote' : doc.type === 'DEBIT_NOTE' ? 'DebitNote' : 'Invoice';
  const lineTag = root === 'Invoice' ? 'InvoiceLine' : root === 'CreditNote' ? 'CreditNoteLine' : 'DebitNoteLine';
  const qtyTag = root === 'Invoice' ? 'InvoicedQuantity' : root === 'CreditNote' ? 'CreditedQuantity' : 'DebitedQuantity';
  const { date, time } = bogotaDateTime(doc.issueDate);
  const isNote = doc.type === 'CREDIT_NOTE' || doc.type === 'DEBIT_NOTE' || doc.type === 'SUPPORT_ADJUSTMENT_NOTE';
  const keyName = support ? 'CUDS-SHA384' : doc.type === 'INVOICE' ? 'CUFE-SHA384' : 'CUDE-SHA384';
  const r = doc.resolution;
  const pm = PAYMENT_MEANS[doc.paymentMeans] ?? PAYMENT_MEANS.CASH!;
  const typeCode = root === 'Invoice' ? `<cbc:InvoiceTypeCode>${DOCUMENT_TYPES[doc.type].code}</cbc:InvoiceTypeCode>` : root === 'CreditNote' ? `<cbc:CreditNoteTypeCode>${DOCUMENT_TYPES[doc.type === 'SUPPORT_ADJUSTMENT_NOTE' ? 'SUPPORT_ADJUSTMENT_NOTE' : 'CREDIT_NOTE'].code}</cbc:CreditNoteTypeCode>` : '';
  const invoiceControl =
    r && !r.internal
      ? `<sts:InvoiceControl><sts:InvoiceAuthorization>${esc(r.resolutionNumber)}</sts:InvoiceAuthorization><sts:AuthorizationPeriod><cbc:StartDate>${r.validFrom}</cbc:StartDate><cbc:EndDate>${r.validTo}</cbc:EndDate></sts:AuthorizationPeriod><sts:AuthorizedInvoices>${r.prefix ? `<sts:Prefix>${esc(r.prefix)}</sts:Prefix>` : ''}<sts:From>${r.rangeFrom}</sts:From><sts:To>${r.rangeTo}</sts:To></sts:AuthorizedInvoices></sts:InvoiceControl>`
      : '';
  const nitDv = /^\d{5,15}$/.test(sw.providerNit) ? nitCheckDigit(sw.providerNit) : '';
  const ext = `<ext:UBLExtensions><ext:UBLExtension><ext:ExtensionContent><sts:DianExtensions>${invoiceControl}<sts:InvoiceSource><cbc:IdentificationCode listAgencyID="6" listAgencyName="United Nations Economic Commission for Europe" listSchemeURI="urn:oasis:names:specification:ubl:codelist:gc:CountryIdentificationCode-2.1">CO</cbc:IdentificationCode></sts:InvoiceSource><sts:SoftwareProvider><sts:ProviderID schemeAgencyID="195" schemeAgencyName="CO, DIAN (Dirección de Impuestos y Aduanas Nacionales)" schemeID="${nitDv}" schemeName="31">${esc(sw.providerNit)}</sts:ProviderID><sts:SoftwareID schemeAgencyID="195" schemeAgencyName="CO, DIAN (Dirección de Impuestos y Aduanas Nacionales)">${esc(sw.softwareId)}</sts:SoftwareID></sts:SoftwareProvider><sts:SoftwareSecurityCode schemeAgencyID="195" schemeAgencyName="CO, DIAN (Dirección de Impuestos y Aduanas Nacionales)">${softwareSecurityCode(sw, doc.fullNumber ?? '')}</sts:SoftwareSecurityCode><sts:AuthorizationProvider><sts:AuthorizationProviderID schemeAgencyID="195" schemeAgencyName="CO, DIAN (Dirección de Impuestos y Aduanas Nacionales)" schemeID="4" schemeName="31">800197268</sts:AuthorizationProviderID></sts:AuthorizationProvider><sts:QRCode>${esc(qr)}</sts:QRCode></sts:DianExtensions></ext:ExtensionContent></ext:UBLExtension><ext:UBLExtension><ext:ExtensionContent><!-- Firma XAdES-EPES (ds:Signature): la aplica el proveedor tecnológico autorizado --></ext:ExtensionContent></ext:UBLExtension></ext:UBLExtensions>`;
  const billingRef =
    isNote && doc.related
      ? `<cac:BillingReference><cac:InvoiceDocumentReference><cbc:ID>${esc(doc.related.fullNumber)}</cbc:ID><cbc:UUID schemeName="${support ? 'CUDS-SHA384' : 'CUFE-SHA384'}">${esc(doc.related.cufe)}</cbc:UUID><cbc:IssueDate>${bogotaDateTime(doc.related.issueDate).date}</cbc:IssueDate></cac:InvoiceDocumentReference></cac:BillingReference>`
      : '';
  const discrepancy = isNote
    ? `<cac:DiscrepancyResponse><cbc:ReferenceID>${esc(doc.related?.fullNumber ?? '')}</cbc:ReferenceID><cbc:ResponseCode>${esc(doc.reasonCode ?? '')}</cbc:ResponseCode><cbc:Description>${esc(doc.reasonDescription ?? '')}</cbc:Description></cac:DiscrepancyResponse>`
    : '';
  const period = `<cac:InvoicePeriod><cbc:StartDate>${date}</cbc:StartDate><cbc:EndDate>${date}</cbc:EndDate></cac:InvoicePeriod>`;
  const orderRef = doc.orderIds.length ? `<cac:OrderReference><cbc:ID>${esc(doc.orderIds.join(','))}</cbc:ID></cac:OrderReference>` : '';
  const payment = `<cac:PaymentMeans><cbc:ID>${pm.form}</cbc:ID><cbc:PaymentMeansCode>${pm.code}</cbc:PaymentMeansCode>${doc.dueDate ? `<cbc:PaymentDueDate>${bogotaDateTime(doc.dueDate).date}</cbc:PaymentDueDate>` : ''}<cbc:PaymentID>${esc(pm.label)}</cbc:PaymentID></cac:PaymentMeans>`;
  const monetaryTag = root === 'DebitNote' ? 'RequestedMonetaryTotal' : 'LegalMonetaryTotal';
  const totals = `<cac:${monetaryTag}><cbc:LineExtensionAmount currencyID="COP">${money(doc.lineExtension)}</cbc:LineExtensionAmount><cbc:TaxExclusiveAmount currencyID="COP">${money(doc.taxExclusive)}</cbc:TaxExclusiveAmount><cbc:TaxInclusiveAmount currencyID="COP">${money(doc.lineExtension + doc.taxTotal)}</cbc:TaxInclusiveAmount><cbc:AllowanceTotalAmount currencyID="COP">0.00</cbc:AllowanceTotalAmount><cbc:ChargeTotalAmount currencyID="COP">0.00</cbc:ChargeTotalAmount><cbc:PayableAmount currencyID="COP">${money(doc.payable)}</cbc:PayableAmount></cac:${monetaryTag}>`;
  const ns =
    `xmlns="urn:oasis:names:specification:ubl:schema:xsd:${root}-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2" ` +
    `xmlns:ext="urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2" xmlns:sts="dian:gov:co:facturaelectronica:Structures-2-1" xmlns:ds="http://www.w3.org/2000/09/xmldsig#" xmlns:xades="http://uri.etsi.org/01903/v1.3.2#"`;
  // CustomizationID: 10 = estándar (factura), 20 = nota que referencia una factura electrónica.
  // Documento soporte y nota de ajuste: 10 = vendedor residente, 11 = no residente (anexo del documento soporte).
  const customization = support ? (doc.supplierResidency === 'NON_RESIDENT' ? '11' : '10') : isNote ? '20' : '10';
  const profile = doc.type === 'SUPPORT_DOCUMENT'
    ? 'DIAN 2.1: documento soporte en adquisiciones efectuadas a no obligados a facturar.'
    : doc.type === 'SUPPORT_ADJUSTMENT_NOTE'
      ? 'DIAN 2.1: Nota de ajuste al documento soporte en adquisiciones efectuadas a sujetos no obligados a expedir factura o documento equivalente'
      : doc.type === 'INVOICE' ? 'DIAN 2.1: Factura Electrónica de Venta' : doc.type === 'CREDIT_NOTE' ? 'DIAN 2.1: Nota Crédito de Factura Electrónica de Venta' : doc.type === 'DEBIT_NOTE' ? 'DIAN 2.1: Nota Débito de Factura Electrónica de Venta' : 'DIAN 2.1: documento equivalente electrónico del tiquete de máquina registradora con sistema P.O.S.';
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="no"?>',
    `<${root} ${ns}>`,
    ext,
    '<cbc:UBLVersionID>UBL 2.1</cbc:UBLVersionID>',
    `<cbc:CustomizationID>${customization}</cbc:CustomizationID>`,
    `<cbc:ProfileID>${esc(profile)}</cbc:ProfileID>`,
    `<cbc:ProfileExecutionID>${ambientCode(doc.environment)}</cbc:ProfileExecutionID>`,
    `<cbc:ID>${esc(doc.fullNumber ?? '')}</cbc:ID>`,
    `<cbc:UUID schemeID="${ambientCode(doc.environment)}" schemeName="${keyName}">${key}</cbc:UUID>`,
    `<cbc:IssueDate>${date}</cbc:IssueDate>`,
    `<cbc:IssueTime>${time}</cbc:IssueTime>`,
    root === 'Invoice' && doc.dueDate ? `<cbc:DueDate>${bogotaDateTime(doc.dueDate).date}</cbc:DueDate>` : '',
    typeCode,
    doc.notes ? `<cbc:Note>${esc(doc.notes)}</cbc:Note>` : '',
    // TODO(proveedor): la marca exacta de contingencia del anexo (tipo de operación / nota) debe validarse con el proveedor.
    doc.contingency ? '<cbc:Note>Documento generado en contingencia: venta registrada sin conexión y transmitida posteriormente.</cbc:Note>' : '',
    '<cbc:DocumentCurrencyCode>COP</cbc:DocumentCurrencyCode>',
    `<cbc:LineCountNumeric>${doc.lines.length}</cbc:LineCountNumeric>`,
    period,
    discrepancy,
    orderRef,
    billingRef,
    partyXml('AccountingSupplierParty', doc.seller),
    partyXml('AccountingCustomerParty', doc.customer),
    payment,
    taxTotalsXml(doc.taxSubtotals),
    withholdingXml(doc.withholdings),
    totals,
    // Documento soporte: cada línea indica la fecha de la compra y la forma de generación (1 = por operación).
    ...doc.lines.map((l) => lineXml(lineTag, qtyTag, l, support ? `<cac:InvoicePeriod><cbc:StartDate>${date}</cbc:StartDate><cbc:DescriptionCode>1</cbc:DescriptionCode><cbc:Description>Por operación</cbc:Description></cac:InvoicePeriod>` : '')),
    `</${root}>`,
  ]
    .filter(Boolean)
    .join('\n');
}
