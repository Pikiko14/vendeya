import { Logger } from '@nestjs/common';
import { WA_LIMITS, interactiveBody, paginateActions, type BotAction } from '@vendeya/shared';
import { randomUUID } from 'node:crypto';
import { safeFetch } from '../common/http';
import { env } from '../config/env';

/** Error de la Graph API con su estado HTTP y código de Meta. */
export class MetaApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: number,
  ) {
    super(message);
  }

  /** Límites de velocidad, saturación o fallas temporales de Meta: vale la pena reintentar. */
  get retryable() {
    return this.status === 429 || this.status >= 500 || [1, 2, 4, 17, 341, 613, 80007, 130429, 131016, 131048, 131056].includes(this.code ?? -1);
  }
}

export type CloudCreds = { phoneNumberId: string; accessToken: string; wabaId?: string };
export type SendResult = { messageId: string };

/** Puerto de WhatsApp Cloud API (Meta). Adaptador simulado (dev/pruebas) y adaptador Graph real. */
export interface MetaPort {
  /** replyTo: wamid del mensaje que se cita (respuesta como en WhatsApp). */
  sendText(creds: CloudCreds, to: string, text: string, replyTo?: string): Promise<SendResult>;
  sendInteractive(creds: CloudCreds, to: string, text: string, actions: BotAction[], page?: number): Promise<SendResult>;
  /** Imagen JPEG/PNG (se sube a Meta y se envía por id). */
  sendImage(creds: CloudCreds, to: string, image: Buffer, mime: string, caption?: string): Promise<SendResult>;
  /** Audio (OGG/Opus se muestra como nota de voz). */
  sendAudio(creds: CloudCreds, to: string, audio: Buffer, mime: string): Promise<SendResult>;
  /** Documento (PDF) con nombre de archivo visible para el cliente y pie de texto opcional. */
  sendDocument(creds: CloudCreds, to: string, data: Buffer, mime: string, filename: string, caption?: string): Promise<SendResult>;
  sendTemplate(creds: CloudCreds, to: string, template: { name: string; language: string; variables: string[]; buttonUrlSuffix?: string }): Promise<SendResult>;
  exchangeCode(code: string): Promise<{ accessToken: string }>;
  subscribeApp(creds: CloudCreds): Promise<void>;
  /** Número visible y nombre verificado del número conectado (para no pedírselos al comercio). */
  phoneInfo(creds: CloudCreds): Promise<{ displayPhoneNumber?: string; verifiedName?: string }>;
  /** Registra el número en Cloud API (paso obligatorio tras el Embedded Signup) con un PIN de verificación en dos pasos. */
  registerPhone(creds: CloudCreds, pin: string): Promise<void>;
  createTemplate(creds: CloudCreds, t: { name: string; category: string; language: string; body: string; buttons: unknown[] }): Promise<{ id: string; status: string }>;
  templateStatus(creds: CloudCreds, metaTemplateId: string): Promise<{ status: string; reason?: string }>;
  /** Descarga un adjunto entrante (imagen/documento) por su media id. null si no aplica o es muy grande. */
  downloadMedia(creds: CloudCreds, mediaId: string): Promise<Buffer | null>;
}

const cut = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n - 1)}…`);

/** Payload interactivo de Cloud API: ≤3 botones de respuesta o lista paginada. */
export function cloudInteractive(text: string, actions: BotAction[], page = 1) {
  const body = { text: interactiveBody(text) };
  if (actions.length <= WA_LIMITS.quickReplies) {
    return {
      type: 'button',
      body,
      action: { buttons: actions.map((a) => ({ type: 'reply', reply: { id: a.id, title: cut(a.title, WA_LIMITS.buttonTitle) } })) },
    };
  }
  const { rows, page: p, totalPages } = paginateActions(actions, page);
  return {
    type: 'list',
    body,
    action: {
      button: totalPages > 1 ? `Ver opciones ${p}/${totalPages}` : 'Ver opciones',
      sections: [
        {
          title: 'Opciones',
          rows: rows.map((a) => ({ id: a.id, title: cut(a.title, WA_LIMITS.rowTitle), description: a.description ? cut(a.description, WA_LIMITS.rowDescription) : undefined })),
        },
      ],
    },
  };
}

export class SimulatedMeta implements MetaPort {
  async downloadMedia() {
    return null;
  }
  private readonly logger = new Logger('MetaSimulated');
  /** Bandeja de salida en memoria para pruebas y el simulador. */
  static outbox: Array<{ to: string; kind: string; payload: unknown; at: Date }> = [];

  private push(to: string, kind: string, payload: unknown): SendResult {
    SimulatedMeta.outbox.push({ to, kind, payload, at: new Date() });
    if (SimulatedMeta.outbox.length > 500) SimulatedMeta.outbox.shift();
    this.logger.debug(`→ ${kind} a ***${to.slice(-4)}`);
    return { messageId: `wamid.SIM${randomUUID().replace(/-/g, '')}` };
  }
  async sendText(_c: CloudCreds, to: string, text: string, replyTo?: string) {
    return this.push(to, 'text', { text, replyTo });
  }
  async sendInteractive(_c: CloudCreds, to: string, text: string, actions: BotAction[], page = 1) {
    return this.push(to, 'interactive', cloudInteractive(text, actions, page));
  }
  async sendTemplate(_c: CloudCreds, to: string, t: { name: string; language: string; variables: string[] }) {
    return this.push(to, 'template', t);
  }
  async sendImage(_c: CloudCreds, to: string, image: Buffer, mime: string, caption?: string) {
    return this.push(to, 'image', { bytes: image.length, mime, caption });
  }
  async sendAudio(_c: CloudCreds, to: string, audio: Buffer, mime: string) {
    return this.push(to, 'audio', { bytes: audio.length, mime });
  }
  async sendDocument(_c: CloudCreds, to: string, data: Buffer, mime: string, filename: string, caption?: string) {
    return this.push(to, 'document', { bytes: data.length, mime, filename, caption });
  }
  async exchangeCode(code: string) {
    if (!code || code === 'invalid') throw new Error('Código de Embedded Signup inválido');
    return { accessToken: `SIMULATED-TOKEN-${randomUUID()}` };
  }
  async subscribeApp() {
    /* simulado */
  }
  async phoneInfo() {
    return { displayPhoneNumber: '+57 300 000 0000', verifiedName: 'Mi negocio (simulado)' };
  }
  async registerPhone() {
    /* simulado */
  }
  async createTemplate(_c: CloudCreds, t: { name: string; body: string }) {
    // Simulación de la revisión de Meta: rechaza plantillas con enlaces acortados o variables vacías.
    const rejected = /bit\.ly|tinyurl|\{\{\s*\}\}/i.test(t.body);
    return { id: `sim-tpl-${randomUUID().slice(0, 8)}`, status: rejected ? 'REJECTED' : 'PENDING' };
  }
  async templateStatus() {
    return { status: 'APPROVED' };
  }
}

export class GraphMeta implements MetaPort {
  private get base() {
    return `https://graph.facebook.com/${env().META_GRAPH_VERSION}`;
  }

  private async call(path: string, token: string, init: { method?: string; body?: unknown } = {}) {
    const res = await safeFetch(`${this.base}/${path}`, {
      method: init.method ?? 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: init.body ? JSON.stringify(init.body) : undefined,
      timeoutMs: 15_000,
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, any>;
    if (!res.ok) throw new MetaApiError(`Meta ${res.status}: ${String(data?.error?.message ?? 'error').slice(0, 200)}`, res.status, typeof data?.error?.code === 'number' ? data.error.code : undefined);
    return data;
  }

  async downloadMedia(c: CloudCreds, mediaId: string) {
    if (!/^[0-9]{5,30}$/.test(mediaId)) return null;
    const info = await this.call(mediaId, c.accessToken, { method: 'GET' });
    const url = String(info.url ?? '');
    if (!url.startsWith('https://') || Number(info.file_size ?? 0) > 16 * 1024 * 1024) return null;
    // La URL del medio (lookaside.fbsbx.com) exige el mismo token; dominio en lista blanca de salida.
    const res = await safeFetch(url, { headers: { Authorization: `Bearer ${c.accessToken}` }, timeoutMs: 20_000 });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.length > 16 * 1024 * 1024 ? null : buf;
  }

  private async message(c: CloudCreds, payload: Record<string, unknown>) {
    const data = await this.call(`${c.phoneNumberId}/messages`, c.accessToken, { body: { messaging_product: 'whatsapp', ...payload } });
    return { messageId: String(data.messages?.[0]?.id ?? '') };
  }

  /** Sube un archivo a /media y devuelve su id. */
  private async upload(c: CloudCreds, data: Buffer, mime: string, filename: string) {
    const form = new FormData();
    form.append('messaging_product', 'whatsapp');
    form.append('type', mime);
    form.append('file', new Blob([new Uint8Array(data)], { type: mime }), filename);
    const res = await safeFetch(`${this.base}/${c.phoneNumberId}/media`, { method: 'POST', headers: { Authorization: `Bearer ${c.accessToken}` }, body: form, timeoutMs: 45_000 });
    const up = (await res.json().catch(() => ({}))) as Record<string, any>;
    if (!res.ok || !up.id) throw new MetaApiError(`Meta ${res.status}: ${String(up?.error?.message ?? 'no se pudo subir el archivo').slice(0, 200)}`, res.status, typeof up?.error?.code === 'number' ? up.error.code : undefined);
    return String(up.id);
  }

  async sendImage(c: CloudCreds, to: string, image: Buffer, mime: string, caption?: string) {
    const id = await this.upload(c, image, mime, mime === 'image/png' ? 'foto.png' : 'foto.jpg');
    return this.message(c, { to, type: 'image', image: { id, ...(caption ? { caption: caption.slice(0, 1024) } : {}) } });
  }

  async sendAudio(c: CloudCreds, to: string, audio: Buffer, mime: string) {
    const id = await this.upload(c, audio, mime, mime === 'audio/ogg' ? 'nota.ogg' : mime === 'audio/mpeg' ? 'audio.mp3' : 'audio.m4a');
    return this.message(c, { to, type: 'audio', audio: { id } });
  }

  async sendDocument(c: CloudCreds, to: string, data: Buffer, mime: string, filename: string, caption?: string) {
    const id = await this.upload(c, data, mime, filename);
    return this.message(c, { to, type: 'document', document: { id, filename: filename.slice(0, 240), ...(caption ? { caption: caption.slice(0, 1024) } : {}) } });
  }

  sendText(c: CloudCreds, to: string, text: string, replyTo?: string) {
    return this.message(c, { to, type: 'text', text: { body: text.slice(0, 4096), preview_url: false }, ...(replyTo ? { context: { message_id: replyTo } } : {}) });
  }
  sendInteractive(c: CloudCreds, to: string, text: string, actions: BotAction[], page = 1) {
    return this.message(c, { to, type: 'interactive', interactive: cloudInteractive(text, actions, page) });
  }
  sendTemplate(c: CloudCreds, to: string, t: { name: string; language: string; variables: string[]; buttonUrlSuffix?: string }) {
    const components: unknown[] = [];
    if (t.variables.length) components.push({ type: 'body', parameters: t.variables.map((v) => ({ type: 'text', text: v.slice(0, 1000) })) });
    if (t.buttonUrlSuffix) components.push({ type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: t.buttonUrlSuffix }] });
    return this.message(c, { to, type: 'template', template: { name: t.name, language: { code: t.language }, components } });
  }
  async exchangeCode(code: string) {
    const e = env();
    const qs = new URLSearchParams({ client_id: e.META_APP_ID ?? '', client_secret: e.META_APP_SECRET, code });
    const res = await safeFetch(`${this.base}/oauth/access_token?${qs.toString()}`, { method: 'GET' });
    const data = (await res.json()) as { access_token?: string };
    if (!data.access_token) throw new Error('No se pudo completar el registro con Meta');
    return { accessToken: data.access_token };
  }
  async subscribeApp(c: CloudCreds) {
    if (c.wabaId) await this.call(`${c.wabaId}/subscribed_apps`, c.accessToken);
  }
  async phoneInfo(c: CloudCreds) {
    const d = await this.call(`${c.phoneNumberId}?fields=display_phone_number,verified_name`, c.accessToken, { method: 'GET' });
    return { displayPhoneNumber: d.display_phone_number ? String(d.display_phone_number).slice(0, 20) : undefined, verifiedName: d.verified_name ? String(d.verified_name).slice(0, 60) : undefined };
  }
  async registerPhone(c: CloudCreds, pin: string) {
    await this.call(`${c.phoneNumberId}/register`, c.accessToken, { body: { messaging_product: 'whatsapp', pin } });
  }
  async createTemplate(c: CloudCreds, t: { name: string; category: string; language: string; body: string; buttons: unknown[] }) {
    const components: unknown[] = [{ type: 'BODY', text: t.body }];
    if (Array.isArray(t.buttons) && t.buttons.length) components.push({ type: 'BUTTONS', buttons: t.buttons });
    const data = await this.call(`${c.wabaId}/message_templates`, c.accessToken, { body: { name: t.name, category: t.category, language: t.language, components } });
    return { id: String(data.id), status: String(data.status ?? 'PENDING') };
  }
  async templateStatus(c: CloudCreds, id: string) {
    const data = await this.call(`${id}?fields=status,rejected_reason`, c.accessToken, { method: 'GET' });
    return { status: String(data.status), reason: data.rejected_reason ? String(data.rejected_reason) : undefined };
  }
}
