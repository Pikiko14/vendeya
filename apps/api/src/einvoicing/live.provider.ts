import { safeFetch } from '../common/http';
import { env } from '../config/env';
import {
  EInvoicingProviderPort,
  ProviderConfigError,
  ProviderContext,
  ProviderSendResult,
  ProviderStatusResult,
  ProviderUnavailableError,
  RadianEventResult,
  TestSetResult,
} from './einvoicing.port';
import type { RadianEventDocument } from './radian';
import { isSupportDocumentType } from '@vendeya/shared';
import { verifyHmacWebhook } from './simulated.provider';
import { buildUblXml, computeDocumentKey, qrString, type UblDocument } from './ubl';

/**
 * Adaptador para un proveedor tecnológico autorizado real (esqueleto).
 *
 * TODO por proveedor (cada uno tiene su API; ver checklist en docs/facturacion.md):
 *  - Autenticación (API key + secreto, OAuth, token por comercio) y URL por ambiente.
 *  - Formato de envío: XML UBL sin firmar (lo firma el proveedor) o JSON propio del proveedor.
 *  - Mapear la respuesta (trackingId/CUFE/estado) y los códigos de error de la DIAN a DianError.
 *  - Webhook: cabeceras y algoritmo de firma del proveedor (aquí: HMAC-SHA256 + timestamp).
 *  - Set de pruebas: endpoint de habilitación con el TestSetId que entrega la DIAN.
 *  - Verificar que el CUFE/CUDE devuelto coincida con el calculado localmente.
 * Toda salida HTTP pasa por safeFetch (lista blanca: solo el host de EINVOICING_PROVIDER_URL).
 */
export class LiveEInvoicingProvider implements EInvoicingProviderPort {
  readonly mode = 'live' as const;

  constructor(
    readonly name: string,
    private readonly baseUrl = env().EINVOICING_PROVIDER_URL,
  ) {}

  private assertConfigured(ctx: ProviderContext) {
    if (!this.baseUrl) throw new ProviderConfigError('El proveedor tecnológico real no está configurado en la plataforma (EINVOICING_PROVIDER_URL).');
    if (!ctx.credentials.apiKey || !ctx.credentials.apiSecret) throw new ProviderConfigError('Faltan las credenciales del proveedor tecnológico (API key y secreto).');
    if (!ctx.software.softwareId || !ctx.software.softwarePin) throw new ProviderConfigError('Faltan el identificador y el PIN del software registrados ante la DIAN.');
  }

  private async call(path: string, ctx: ProviderContext, body: unknown) {
    this.assertConfigured(ctx);
    let res: Response;
    try {
      res = await safeFetch(`${this.baseUrl}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ctx.credentials.apiKey}` },
        body: JSON.stringify(body),
        timeoutMs: 20_000,
      });
    } catch (e) {
      throw new ProviderUnavailableError(`Proveedor no disponible: ${(e as Error).message}`);
    }
    if (res.status >= 500 || res.status === 429) throw new ProviderUnavailableError(`Proveedor respondió ${res.status}`);
    if (res.status === 401 || res.status === 403) throw new ProviderConfigError('El proveedor rechazó las credenciales.');
    return (await res.json()) as Record<string, unknown>;
  }

  async send(doc: UblDocument, ctx: ProviderContext): Promise<ProviderSendResult> {
    if (isSupportDocumentType(doc.type)) {
      // TODO(proveedor): documento soporte (tipo 05) y nota de ajuste (95) con CUDS; ver docs/facturacion.md §10.
      throw new ProviderConfigError('El documento soporte electrónico aún no está conectado con el proveedor tecnológico real. Usa el modo simulado o pide a soporte la activación.');
    }
    // TODO(proveedor): adaptar el contrato real. Se envía el XML sin firmar y metadatos.
    const key = computeDocumentKey(doc, ctx.software);
    const qr = qrString(doc, key);
    const xml = buildUblXml(doc, ctx.software, key, qr);
    const r = await this.call('/documents', ctx, { environment: ctx.environment, type: doc.type, number: doc.fullNumber, xml: Buffer.from(xml).toString('base64') });
    const providerKey = String(r.cufe ?? r.cude ?? key);
    if (providerKey !== key) throw new ProviderConfigError('El CUFE/CUDE del proveedor no coincide con el calculado: revisa la clave técnica y el PIN del software.');
    return { trackingId: String(r.trackingId ?? r.id), documentKey: providerKey, qrData: String(r.qr ?? qr), xml: r.xml ? Buffer.from(String(r.xml), 'base64').toString('utf8') : xml, status: 'PENDING', errors: [] };
  }

  async getStatus(trackingId: string, ctx: ProviderContext): Promise<ProviderStatusResult> {
    // TODO(proveedor): endpoint real de consulta de estado.
    const r = await this.call(`/documents/${encodeURIComponent(trackingId)}/status`, ctx, {});
    const status = r.status === 'ACCEPTED' || r.status === 'REJECTED' || r.status === 'PENDING' ? r.status : 'UNKNOWN';
    return { status, errors: Array.isArray(r.errors) ? (r.errors as Array<{ code: string; message: string }>) : [] };
  }

  async sendTestSet(docs: UblDocument[], ctx: ProviderContext): Promise<TestSetResult> {
    if (!ctx.credentials.testSetId) throw new ProviderConfigError('Falta el TestSetId que entrega la DIAN para el set de pruebas.');
    // TODO(proveedor): endpoint real del set de pruebas de habilitación.
    const r = await this.call('/test-set', ctx, { testSetId: ctx.credentials.testSetId, count: docs.length });
    return r as unknown as TestSetResult;
  }

  /**
   * Eventos RADIAN (030/032/033/031) — PENDIENTE con el proveedor real. Lo que debe implementar:
   *  - Endpoint del proveedor para eventos (ApplicationResponse) con el CUFE de la factura recibida.
   *  - Firma XAdES del evento con el certificado del comercio (o el del proveedor, según contrato).
   *  - Datos de la persona que recibe el bien (032) y concepto del reclamo (031).
   *  - Respuesta síncrona de la DIAN (o por webhook) normalizada a RadianEventResult; CUDE igual al local.
   */
  async sendReceptionEvent(_ev: RadianEventDocument, ctx: ProviderContext): Promise<RadianEventResult> {
    this.assertConfigured(ctx);
    throw new ProviderConfigError('Los eventos RADIAN (acuse, recibo, aceptación y reclamo) aún no están conectados con el proveedor tecnológico real. Usa el modo simulado o pide a soporte la activación.');
  }

  verifyWebhook(rawBody: Buffer, headers: Record<string, string | string[] | undefined>, secret: string, now?: number) {
    // TODO(proveedor): ajustar cabeceras/algoritmo si el proveedor usa otro esquema de firma.
    return verifyHmacWebhook(rawBody, headers, secret, now);
  }
}
