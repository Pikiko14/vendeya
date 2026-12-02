import { ID_TYPES, nitCheckDigit, RADIAN_CLAIM_REASONS, RADIAN_EVENTS, type RadianClaimReason, type RadianEventCode } from '@vendeya/shared';
import { ambientCode, bogotaDateTime, sha384, softwareSecurityCode, type Environment, type PartySnapshot, type SoftwareInfo } from './ubl';

/**
 * Eventos RADIAN (ApplicationResponse, UBL 2.1) que el comercio, como ADQUIRIENTE de una factura
 * electrónica de un proveedor, envía a la DIAN a través del proveedor tecnológico:
 * 030 acuse de recibo · 032 recibo del bien o servicio · 033 aceptación expresa · 031 reclamo.
 * Código puro y determinístico (como ubl.ts). Un proveedor real genera y firma su propio XML.
 */

export type RadianParty = Pick<PartySnapshot, 'idType' | 'idNumber' | 'dv' | 'name'>;

export type RadianEventDocument = {
  id: string;
  code: RadianEventCode;
  /** Concepto del reclamo (solo 031). */
  reasonCode: string | null;
  note: string | null;
  number: number;
  /** Número del evento (prefijo RAD + consecutivo del comercio). */
  fullNumber: string;
  issueDate: Date;
  environment: Environment;
  /** Quien genera el evento: el comercio (adquiriente de la factura). */
  sender: RadianParty;
  /** Quien recibe el evento: el proveedor (emisor de la factura). */
  receiver: RadianParty;
  invoice: { number: string; cufe: string; issueDate: string; typeCode: string };
  /** Persona que recibió el bien o servicio (evento 032). */
  receivedBy?: { idType: string; idNumber: string; name: string } | null;
};

/**
 * CUDE del evento (anexo técnico de eventos):
 * NumDE + FecEmi + HorEmi + NitFE (emisor del evento) + DocAdq (receptor del evento) + ResponseCode + ID (número de la factura) + DocumentTypeCode + PIN del software
 */
export function radianCudeString(ev: RadianEventDocument, sw: Pick<SoftwareInfo, 'softwarePin'>) {
  const { date, time } = bogotaDateTime(ev.issueDate);
  return [ev.fullNumber, date, time, ev.sender.idNumber, ev.receiver.idNumber, ev.code, ev.invoice.number, ev.invoice.typeCode || '01', sw.softwarePin].join('');
}

export const computeRadianCude = (ev: RadianEventDocument, sw: Pick<SoftwareInfo, 'softwarePin'>) => sha384(radianCudeString(ev, sw));

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!);

function partyXml(tag: 'SenderParty' | 'ReceiverParty', p: RadianParty) {
  const scheme = ID_TYPES[p.idType as keyof typeof ID_TYPES]?.code ?? '31';
  const dv = p.idType === 'NIT' ? (p.dv ?? (/^\d{1,15}$/.test(p.idNumber) ? nitCheckDigit(p.idNumber) : '')) : '';
  return `<cac:${tag}><cac:PartyTaxScheme><cbc:RegistrationName>${esc(p.name)}</cbc:RegistrationName><cbc:CompanyID schemeAgencyID="195" schemeAgencyName="CO, DIAN (Dirección de Impuestos y Aduanas Nacionales)"${dv !== '' ? ` schemeID="${dv}"` : ''} schemeName="${scheme}">${esc(p.idNumber)}</cbc:CompanyID><cac:TaxScheme><cbc:ID>01</cbc:ID><cbc:Name>IVA</cbc:Name></cac:TaxScheme></cac:PartyTaxScheme></cac:${tag}>`;
}

/** XML ApplicationResponse del evento (la firma XAdES la aplica el proveedor tecnológico). */
export function buildApplicationResponseXml(ev: RadianEventDocument, sw: SoftwareInfo, cude: string): string {
  const { date, time } = bogotaDateTime(ev.issueDate);
  const meta = RADIAN_EVENTS[ev.code];
  const reason = ev.code === '031' && ev.reasonCode ? RADIAN_CLAIM_REASONS[ev.reasonCode as RadianClaimReason] : null;
  const ns =
    'xmlns="urn:oasis:names:specification:ubl:schema:xsd:ApplicationResponse-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2" ' +
    'xmlns:ext="urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2" xmlns:sts="dian:gov:co:facturaelectronica:Structures-2-1" xmlns:ds="http://www.w3.org/2000/09/xmldsig#" xmlns:xades="http://uri.etsi.org/01903/v1.3.2#"';
  const ext = `<ext:UBLExtensions><ext:UBLExtension><ext:ExtensionContent><sts:DianExtensions><sts:InvoiceSource><cbc:IdentificationCode listAgencyID="6" listAgencyName="United Nations Economic Commission for Europe" listSchemeURI="urn:oasis:names:specification:ubl:codelist:gc:CountryIdentificationCode-2.1">CO</cbc:IdentificationCode></sts:InvoiceSource><sts:SoftwareProvider><sts:ProviderID schemeAgencyID="195" schemeAgencyName="CO, DIAN (Dirección de Impuestos y Aduanas Nacionales)" schemeName="31">${esc(sw.providerNit)}</sts:ProviderID><sts:SoftwareID schemeAgencyID="195" schemeAgencyName="CO, DIAN (Dirección de Impuestos y Aduanas Nacionales)">${esc(sw.softwareId)}</sts:SoftwareID></sts:SoftwareProvider><sts:SoftwareSecurityCode schemeAgencyID="195" schemeAgencyName="CO, DIAN (Dirección de Impuestos y Aduanas Nacionales)">${softwareSecurityCode(sw, ev.fullNumber)}</sts:SoftwareSecurityCode><sts:AuthorizationProvider><sts:AuthorizationProviderID schemeAgencyID="195" schemeAgencyName="CO, DIAN (Dirección de Impuestos y Aduanas Nacionales)" schemeID="4" schemeName="31">800197268</sts:AuthorizationProviderID></sts:AuthorizationProvider></sts:DianExtensions></ext:ExtensionContent></ext:UBLExtension><ext:UBLExtension><ext:ExtensionContent><!-- Firma XAdES-EPES (ds:Signature): la aplica el proveedor tecnológico autorizado --></ext:ExtensionContent></ext:UBLExtension></ext:UBLExtensions>`;
  const issuer =
    ev.code === '032' && ev.receivedBy
      ? `<cac:IssuerParty><cac:Person><cbc:ID schemeName="${ID_TYPES[ev.receivedBy.idType as keyof typeof ID_TYPES]?.code ?? '13'}">${esc(ev.receivedBy.idNumber)}</cbc:ID><cbc:FirstName>${esc(ev.receivedBy.name)}</cbc:FirstName></cac:Person></cac:IssuerParty>`
      : '';
  // TODO(proveedor): validar con el proveedor la ubicación exacta del concepto del reclamo (aquí: listID del ResponseCode).
  const responseCode = `<cbc:ResponseCode${reason ? ` listID="${esc(ev.reasonCode)}" name="${esc(reason)}"` : ''}>${ev.code}</cbc:ResponseCode>`;
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="no"?>',
    `<ApplicationResponse ${ns}>`,
    ext,
    '<cbc:UBLVersionID>UBL 2.1</cbc:UBLVersionID>',
    '<cbc:CustomizationID>1</cbc:CustomizationID>',
    '<cbc:ProfileID>DIAN 2.1: ApplicationResponse de la Factura Electrónica de Venta</cbc:ProfileID>',
    `<cbc:ProfileExecutionID>${ambientCode(ev.environment)}</cbc:ProfileExecutionID>`,
    `<cbc:ID>${esc(ev.fullNumber)}</cbc:ID>`,
    `<cbc:UUID schemeID="${ambientCode(ev.environment)}" schemeName="CUDE-SHA384">${cude}</cbc:UUID>`,
    `<cbc:IssueDate>${date}</cbc:IssueDate>`,
    `<cbc:IssueTime>${time}</cbc:IssueTime>`,
    ev.note ? `<cbc:Note>${esc(ev.note)}</cbc:Note>` : '',
    partyXml('SenderParty', ev.sender),
    partyXml('ReceiverParty', ev.receiver),
    `<cac:DocumentResponse><cac:Response>${responseCode}<cbc:Description>${esc(reason ?? meta.name)}</cbc:Description></cac:Response><cac:DocumentReference><cbc:ID>${esc(ev.invoice.number)}</cbc:ID><cbc:UUID schemeName="CUFE-SHA384">${esc(ev.invoice.cufe)}</cbc:UUID><cbc:DocumentTypeCode>${esc(ev.invoice.typeCode || '01')}</cbc:DocumentTypeCode></cac:DocumentReference>${issuer}</cac:DocumentResponse>`,
    '</ApplicationResponse>',
  ]
    .filter(Boolean)
    .join('\n');
}
