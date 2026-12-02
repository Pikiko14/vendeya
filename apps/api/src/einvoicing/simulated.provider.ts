import { daneCodeSchema, isSupportDocumentType } from '@vendeya/shared';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  DianError,
  EInvoicingProviderPort,
  ProviderContext,
  ProviderSendResult,
  ProviderStatusResult,
  ProviderUnavailableError,
  ProviderWebhookEvent,
  RadianEventResult,
  SIGNATURE_HEADER,
  TestSetResult,
  TIMESTAMP_HEADER,
  WEBHOOK_WINDOW_MS,
  WebhookVerification,
} from './einvoicing.port';
import { buildApplicationResponseXml, computeRadianCude, type RadianEventDocument } from './radian';
import { buildUblXml, computeDocumentKey, qrString, type UblDocument } from './ubl';

/** Códigos DANE de departamento válidos (2 primeros dígitos del municipio). */
const DANE_DEPARTMENTS = new Set(['05', '08', '11', '13', '15', '17', '18', '19', '20', '23', '25', '27', '41', '44', '47', '50', '52', '54', '63', '66', '68', '70', '73', '76', '81', '85', '86', '88', '91', '94', '95', '97', '99']);

const validDane = (code?: string) => !code || (daneCodeSchema.safeParse(code).success && DANE_DEPARTMENTS.has(code.slice(0, 2)));

/** Valor mágico de pruebas: el adquiriente con este documento siempre es rechazado (FAJ43b). */
export const SIM_REJECT_ID = '999999999';
/** Marcas en las observaciones para simular caídas del proveedor (contingencia). */
export const SIM_OUTAGE = '[SIMULAR-CAIDA]';
export const SIM_OUTAGE_ONCE = '[SIMULAR-CAIDA-1]';

/** Firma de webhooks: HMAC-SHA256 hex de `${timestamp}.${cuerpo}` (timestamp en segundos Unix). */
export function signWebhook(secret: string, body: string, ts = Math.floor(Date.now() / 1000)) {
  return { [SIGNATURE_HEADER]: createHmac('sha256', secret).update(`${ts}.${body}`).digest('hex'), [TIMESTAMP_HEADER]: String(ts) };
}

export function verifyHmacWebhook(rawBody: Buffer, headers: Record<string, string | string[] | undefined>, secret: string, now = Date.now()): WebhookVerification {
  const sig = headers[SIGNATURE_HEADER];
  const tsRaw = headers[TIMESTAMP_HEADER];
  if (typeof sig !== 'string' || typeof tsRaw !== 'string' || !/^[a-f0-9]{64}$/i.test(sig) || !/^\d{9,11}$/.test(tsRaw)) return { valid: false, reason: 'SIGNATURE' };
  const expected = createHmac('sha256', secret).update(`${tsRaw}.`).update(rawBody).digest();
  const got = Buffer.from(sig, 'hex');
  if (got.length !== expected.length || !timingSafeEqual(got, expected)) return { valid: false, reason: 'SIGNATURE' };
  // La firma cubre el timestamp: se valida la ventana después de verificar (anti-replay).
  if (Math.abs(now - Number(tsRaw) * 1000) > WEBHOOK_WINDOW_MS) return { valid: false, reason: 'STALE' };
  try {
    const e = JSON.parse(rawBody.toString('utf8')) as Partial<ProviderWebhookEvent>;
    if (typeof e.eventId !== 'string' || !/^[A-Za-z0-9:_-]{8,100}$/.test(e.eventId)) return { valid: false, reason: 'MALFORMED' };
    if (typeof e.trackingId !== 'string' || !/^[A-Za-z0-9:_-]{8,100}$/.test(e.trackingId)) return { valid: false, reason: 'MALFORMED' };
    if (e.status !== 'ACCEPTED' && e.status !== 'REJECTED') return { valid: false, reason: 'MALFORMED' };
    const errors = Array.isArray(e.errors)
      ? e.errors.slice(0, 20).map((x) => ({ code: String((x as DianError).code ?? '').slice(0, 20), message: String((x as DianError).message ?? '').slice(0, 500) }))
      : [];
    return { valid: true, event: { eventId: e.eventId, trackingId: e.trackingId, documentKey: typeof e.documentKey === 'string' ? e.documentKey.slice(0, 200) : undefined, status: e.status, errors, occurredAt: String(e.occurredAt ?? new Date().toISOString()) } };
  } catch {
    return { valid: false, reason: 'MALFORMED' };
  }
}

/**
 * Reglas de validación simuladas, con códigos al estilo de las reglas del anexo técnico
 * (los códigos y textos reales los entrega el proveedor/DIAN; estos son representativos).
 */
export function simulatedValidation(doc: UblDocument): DianError[] {
  const errors: DianError[] = [];
  const c = doc.customer;
  if (c.idType === 'NIT' && !c.email) errors.push({ code: 'FAK24', message: 'El adquiriente identificado con NIT no tiene correo electrónico para recibir la factura. Registra el correo de facturación del cliente y reintenta.' });
  if (isSupportDocumentType(doc.type) && (doc.seller.idNumber === SIM_REJECT_ID || /RECHAZAR/i.test(doc.seller.name))) {
    errors.push({ code: 'DSAJ43b', message: 'El nombre del vendedor no obligado a facturar no coincide con el documento de identificación registrado.' });
  }
  if (c.idNumber === SIM_REJECT_ID || /RECHAZAR/i.test(c.name)) errors.push({ code: 'FAJ43b', message: 'El nombre o razón social del adquiriente no coincide con el registrado en el RUT para ese documento.' });
  if (!validDane(c.cityCode)) errors.push({ code: 'FAK46', message: `El código de municipio (DANE) del adquiriente "${c.cityCode}" no es válido.` });
  if (!validDane(doc.seller.cityCode)) errors.push({ code: 'FAJ73', message: `El código de municipio (DANE) del emisor "${doc.seller.cityCode}" no es válido.` });
  const linesBase = doc.lines.reduce((s, l) => s + l.base, 0);
  const linesTax = doc.lines.reduce((s, l) => s + l.tax, 0);
  if (linesBase !== doc.lineExtension || doc.lineExtension + doc.taxTotal !== doc.payable || linesTax !== doc.taxTotal) {
    errors.push({ code: 'FAU14', message: 'El valor total a pagar no coincide con la suma de las líneas más los impuestos.' });
  }
  const r = doc.resolution;
  if (r && !r.internal && doc.number !== null) {
    if (doc.number < r.rangeFrom || doc.number > r.rangeTo) errors.push({ code: 'FAD06', message: 'El consecutivo del documento está fuera del rango autorizado por la resolución de numeración.' });
    const day = new Date(doc.issueDate.getTime() - 5 * 3600_000).toISOString().slice(0, 10);
    if (day < r.validFrom || day > r.validTo) errors.push({ code: 'FAD09e', message: 'La fecha de emisión está fuera de la vigencia de la resolución de numeración.' });
  }
  if ((doc.type === 'CREDIT_NOTE' || doc.type === 'DEBIT_NOTE') && !doc.related) errors.push({ code: 'CBG03', message: 'La nota no referencia una factura electrónica válida.' });
  if (doc.type === 'SUPPORT_ADJUSTMENT_NOTE' && !doc.related) errors.push({ code: 'NSBG03', message: 'La nota de ajuste no referencia un documento soporte válido.' });
  return errors;
}

type Pending = { event: ProviderWebhookEvent };

/**
 * Proveedor simulado completo: genera XML UBL 2.1, CUFE/CUDE y QR reales (algoritmo del anexo),
 * aplica reglas de rechazo determinísticas y entrega el acuse de la DIAN de forma asíncrona a
 * través de `deliver` (el servicio lo encola y llega al mismo endpoint de webhook, firmado).
 */
export class SimulatedEInvoicingProvider implements EInvoicingProviderPort {
  readonly name = 'Proveedor simulado VendeYa';
  readonly mode = 'simulated' as const;
  private readonly statuses = new Map<string, Pending>();

  constructor(private readonly deliver: (event: ProviderWebhookEvent) => Promise<void>) {}

  private artifacts(doc: UblDocument, ctx: ProviderContext) {
    const key = computeDocumentKey(doc, ctx.software);
    const qr = qrString(doc, key);
    return { key, qr, xml: buildUblXml(doc, ctx.software, key, qr) };
  }

  async send(doc: UblDocument, ctx: ProviderContext): Promise<ProviderSendResult> {
    if (doc.notes?.includes(SIM_OUTAGE) || (doc.notes?.includes(SIM_OUTAGE_ONCE) && ctx.attempt <= 1)) {
      throw new ProviderUnavailableError('El proveedor tecnológico no responde (simulación de contingencia).');
    }
    const { key, qr, xml } = this.artifacts(doc, ctx);
    const errors = simulatedValidation(doc);
    const trackingId = `SIM-${randomUUID()}`;
    const event: ProviderWebhookEvent = {
      eventId: `evt_${randomUUID()}`,
      trackingId,
      documentKey: key,
      status: errors.length ? 'REJECTED' : 'ACCEPTED',
      errors,
      occurredAt: new Date().toISOString(),
    };
    this.statuses.set(trackingId, { event });
    await this.deliver(event);
    return { trackingId, documentKey: key, qrData: qr, xml, status: 'PENDING', errors: [] };
  }

  async getStatus(trackingId: string): Promise<ProviderStatusResult> {
    const p = this.statuses.get(trackingId);
    return p ? { status: p.event.status, errors: p.event.errors } : { status: 'UNKNOWN', errors: [] };
  }

  async sendTestSet(docs: UblDocument[], ctx: ProviderContext): Promise<TestSetResult> {
    const results = docs.map((d) => {
      const { key } = this.artifacts(d, ctx);
      const errors = simulatedValidation(d);
      return { type: d.type, fullNumber: d.fullNumber ?? '', status: (errors.length ? 'REJECTED' : 'ACCEPTED') as 'ACCEPTED' | 'REJECTED', documentKey: key, errors };
    });
    return {
      testSetId: ctx.credentials.testSetId ?? `SIM-SET-${ctx.merchantId.slice(0, 8)}`,
      accepted: results.filter((r) => r.status === 'ACCEPTED').length,
      rejected: results.filter((r) => r.status === 'REJECTED').length,
      results,
    };
  }

  /**
   * Evento RADIAN simulado: CUDE y XML reales (algoritmo del anexo), aceptación determinística y
   * respuesta de la DIAN con el formato normalizado. Rechaza solo si el CUFE no tiene forma de SHA-384.
   */
  async sendReceptionEvent(ev: RadianEventDocument, ctx: ProviderContext): Promise<RadianEventResult> {
    if (ev.note?.includes(SIM_OUTAGE)) throw new ProviderUnavailableError('El proveedor tecnológico no responde (simulación de contingencia).');
    const cude = computeRadianCude(ev, ctx.software);
    const xml = buildApplicationResponseXml(ev, ctx.software, cude);
    const errors: DianError[] = /^[a-f0-9]{96}$/i.test(ev.invoice.cufe) ? [] : [{ code: 'AAH07', message: 'El CUFE de la factura referenciada no existe en la DIAN.' }];
    const ok = errors.length === 0;
    return {
      trackingId: `SIM-RAD-${createHmac('sha256', 'radian').update(cude).digest('hex').slice(0, 24)}`,
      cude,
      xml,
      status: ok ? 'ACCEPTED' : 'REJECTED',
      errors,
      dianResponse: {
        statusCode: ok ? '00' : '99',
        statusDescription: ok ? `Procesado correctamente: evento ${ev.code} registrado en RADIAN (simulado)` : 'Validación contiene errores en campos mandatorios',
        isValid: ok,
        respondedAt: new Date().toISOString(),
      },
    };
  }

  verifyWebhook(rawBody: Buffer, headers: Record<string, string | string[] | undefined>, secret: string, now?: number) {
    return verifyHmacWebhook(rawBody, headers, secret, now);
  }
}
