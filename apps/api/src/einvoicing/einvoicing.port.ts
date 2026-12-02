import type { RadianEventDocument } from './radian';
import type { Environment, SoftwareInfo, UblDocument } from './ubl';

/**
 * Puerto del proveedor tecnológico autorizado por la DIAN. VendeYa nunca firma ni transmite
 * directamente: el proveedor firma (XAdES-EPES con su certificado o el del comercio), valida
 * contra la DIAN y notifica el resultado (acuse) por webhook. Mismo patrón que MetaPort,
 * PaymentGatewayPort y AiPort.
 */
export interface EInvoicingProviderPort {
  readonly name: string;
  readonly mode: 'simulated' | 'live';
  /** Envía el documento. Respuesta síncrona del proveedor; el acuse de la DIAN llega por webhook. */
  send(doc: UblDocument, ctx: ProviderContext): Promise<ProviderSendResult>;
  /** Consulta de estado (conciliación si un webhook no llegó). */
  getStatus(trackingId: string, ctx: ProviderContext): Promise<ProviderStatusResult>;
  /** Set de pruebas de habilitación (ambiente de habilitación de la DIAN). */
  sendTestSet(docs: UblDocument[], ctx: ProviderContext): Promise<TestSetResult>;
  /**
   * Evento RADIAN sobre una factura RECIBIDA (030 acuse, 032 recibo del bien, 033 aceptación, 031 reclamo).
   * Respuesta síncrona: la DIAN valida el evento al recibirlo (el simulado acepta de forma determinística).
   * El documento soporte y su nota de ajuste NO usan un método aparte: van por `send` con su tipo.
   */
  sendReceptionEvent(ev: RadianEventDocument, ctx: ProviderContext): Promise<RadianEventResult>;
  /** Verifica la firma de un webhook del proveedor (HMAC, tiempo constante, ventana anti-replay). */
  verifyWebhook(rawBody: Buffer, headers: Record<string, string | string[] | undefined>, secret: string, now?: number): WebhookVerification;
}

export type ProviderContext = {
  merchantId: string;
  environment: Environment;
  software: SoftwareInfo;
  credentials: ProviderCredentials;
  /** Intento de envío (1 = primero). */
  attempt: number;
};

export type ProviderCredentials = { apiKey?: string; apiSecret?: string; softwareId?: string; softwarePin?: string; testSetId?: string };

export type DianError = { code: string; message: string };

export type ProviderSendResult = {
  trackingId: string;
  /** CUFE/CUDE que calculó el proveedor (debe coincidir con el nuestro). */
  documentKey: string;
  qrData: string;
  xml: string;
  /** PENDING: el acuse llega por webhook. ACCEPTED/REJECTED: respuesta síncrona (algunos proveedores). */
  status: 'PENDING' | 'ACCEPTED' | 'REJECTED';
  errors: DianError[];
};

export type RadianEventResult = {
  trackingId: string;
  /** CUDE del evento (debe coincidir con el calculado). */
  cude: string;
  xml: string;
  status: 'ACCEPTED' | 'REJECTED';
  errors: DianError[];
  /** Respuesta de la DIAN normalizada (código y descripción del estado). */
  dianResponse: { statusCode: string; statusDescription: string; isValid: boolean; respondedAt: string };
};

export type ProviderStatusResult = { status: 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'UNKNOWN'; errors: DianError[] };

export type TestSetResult = {
  testSetId: string;
  accepted: number;
  rejected: number;
  results: Array<{ type: string; fullNumber: string; status: 'ACCEPTED' | 'REJECTED'; documentKey: string; errors: DianError[] }>;
};

export type WebhookVerification = { valid: true; event: ProviderWebhookEvent } | { valid: false; reason: 'SIGNATURE' | 'STALE' | 'MALFORMED' };

/** Evento normalizado del proveedor. */
export type ProviderWebhookEvent = {
  eventId: string;
  trackingId: string;
  documentKey?: string;
  status: 'ACCEPTED' | 'REJECTED';
  errors: DianError[];
  occurredAt: string;
};

/** Error transitorio (proveedor/DIAN no disponible): el documento sigue en cola y se reintenta. */
export class ProviderUnavailableError extends Error {
  readonly code = 'PROVIDER_UNAVAILABLE';
}

/** Error de configuración (credenciales, URL): no se reintenta hasta que se corrija. */
export class ProviderConfigError extends Error {
  readonly code = 'PROVIDER_NOT_CONFIGURED';
}

export const SIGNATURE_HEADER = 'x-provider-signature';
export const TIMESTAMP_HEADER = 'x-provider-timestamp';
/** Ventana anti-replay de los webhooks (5 minutos). */
export const WEBHOOK_WINDOW_MS = 5 * 60_000;
