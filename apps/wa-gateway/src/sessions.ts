import makeWASocket, {
  DisconnectReason,
  downloadMediaMessage,
  fetchLatestBaileysVersion,
  generateWAMessageFromContent,
  makeCacheableSignalKeyStore,
  normalizeMessageContent,
  proto,
  type BinaryNode,
  type WAMessage,
  type WASocket,
} from '@whiskeysockets/baileys';
import { Boom } from '@hapi/boom';
import { buildInteractivePayload, formatReplyWithActions, resolveInteractiveInput, type BotAction } from '@vendeya/shared';
import { readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import pino from 'pino';
import QRCode from 'qrcode';
import { DEFAULT_ANTI_BAN, SerialQueue, SlidingWindowCounter, jitter, sleep, typingDelayMs } from './anti-ban';
import { hasCreds, useEncryptedAuthState } from './auth-state';
import { SessionCipher } from './security';

export type GatewayEvent =
  | { type: 'status'; merchantId: string; channelId: string; status: 'CONNECTED' | 'QR' | 'CONNECTING' | 'DISCONNECTED'; phone?: string; error?: string }
  | { type: 'inbound'; merchantId: string; channelId: string; from: string; name?: string; text: string; externalId: string; kind?: string; media?: { data: string; kind?: string; mime?: string; filename?: string } }
  | { type: 'ack'; merchantId: string; channelId: string; messageId: string; status: 'SENT' | 'FAILED'; externalId?: string; error?: string };

export interface Hooks {
  emit(evt: GatewayEvent): Promise<void>;
  setQr(channelId: string, dataUrl: string | null): Promise<void>;
  /** "Solo responde a quien escribe primero": registro de contactos que escribieron. */
  markInbound(channelId: string, phone: string): Promise<void>;
  hasWrittenFirst(channelId: string, phone: string): Promise<boolean>;
}

export interface SessionProvider {
  connect(merchantId: string, channelId: string): Promise<void>;
  disconnect(channelId: string, logout: boolean): Promise<void>;
  send(p: { merchantId: string; channelId: string; to: string; text: string; actions: BotAction[]; image?: string; audio?: string; audioMime?: string; voice?: boolean; quoted?: { externalId: string; fromMe: boolean; text: string }; document?: string; documentMime?: string; fileName?: string; messageId: string }): Promise<void>;
  restore(): Promise<void>;
  shutdown(): Promise<void>;
}

const anti = { ...DEFAULT_ANTI_BAN };

/** Anti-bloqueo compartido: cola serial por comercio, 18 msg/min por comercio y 8/min por chat. */
abstract class AntiBanSender {
  protected readonly queue = new SerialQueue();
  protected readonly rate = new SlidingWindowCounter();
  protected readonly lastOutbound = new Map<string, number>();

  constructor(protected readonly hooks: Hooks) {}

  async send(p: { merchantId: string; channelId: string; to: string; text: string; actions: BotAction[]; image?: string; audio?: string; audioMime?: string; voice?: boolean; quoted?: { externalId: string; fromMe: boolean; text: string }; document?: string; documentMime?: string; fileName?: string; messageId: string }) {
    const phone = p.to.replace(/\D/g, '');
    // Barrera en el gateway: Baileys nunca inicia conversaciones (prohibido en código).
    if (!(await this.hooks.hasWrittenFirst(p.channelId, phone))) {
      await this.hooks.emit({ type: 'ack', merchantId: p.merchantId, channelId: p.channelId, messageId: p.messageId, status: 'FAILED', error: 'El contacto no ha escrito primero' });
      return;
    }
    await this.queue.enqueue(p.merchantId, async () => {
      const mKey = `m:${p.merchantId}`;
      const cKey = `c:${p.channelId}:${phone}`;
      // Espera (no descarta) cuando se alcanza el límite por minuto.
      for (let i = 0; i < 30 && (this.rate.count(mKey) >= anti.maxPerMinuteTenant || this.rate.count(cKey) >= anti.maxPerMinuteChat); i++) await sleep(2000);
      const wait = anti.minGapMs - (Date.now() - (this.lastOutbound.get(p.merchantId) ?? 0));
      if (wait > 0) await sleep(wait + jitter(0, 400));
      try {
        const externalId = await this.deliver(p.channelId, phone, p.text, p.actions, p.image ? Buffer.from(p.image, 'base64') : undefined, p.audio ? { data: Buffer.from(p.audio, 'base64'), mime: p.audioMime ?? 'audio/ogg', voice: p.voice === true } : undefined, p.quoted, p.document ? { data: Buffer.from(p.document, 'base64'), mime: p.documentMime ?? 'application/pdf', fileName: p.fileName ?? 'documento.pdf' } : undefined);
        await this.hooks.emit({ type: 'ack', merchantId: p.merchantId, channelId: p.channelId, messageId: p.messageId, status: 'SENT', externalId });
      } catch (e) {
        await this.hooks.emit({ type: 'ack', merchantId: p.merchantId, channelId: p.channelId, messageId: p.messageId, status: 'FAILED', error: (e as Error).message.slice(0, 200) });
      } finally {
        this.lastOutbound.set(p.merchantId, Date.now());
        this.rate.push(mKey);
        this.rate.push(cKey);
      }
    });
  }

  protected abstract deliver(channelId: string, phone: string, text: string, actions: BotAction[], image?: Buffer, audio?: { data: Buffer; mime: string; voice: boolean }, quoted?: { externalId: string; fromMe: boolean; text: string }, document?: { data: Buffer; mime: string; fileName: string }): Promise<string>;
}

/** Modo simulado: sin conexión real a WhatsApp (desarrollo, demos y CI). */
export class SimulatedSessions extends AntiBanSender implements SessionProvider {
  private readonly connected = new Map<string, string>();

  async connect(merchantId: string, channelId: string) {
    await this.hooks.emit({ type: 'status', merchantId, channelId, status: 'QR' });
    await this.hooks.setQr(channelId, await QRCode.toDataURL(`VENDEYA-SIMULADO-${channelId}`));
    setTimeout(() => {
      this.connected.set(channelId, merchantId);
      void this.hooks.setQr(channelId, null);
      void this.hooks.emit({ type: 'status', merchantId, channelId, status: 'CONNECTED', phone: '573000000000' });
    }, 4000).unref();
  }
  async disconnect(channelId: string) {
    const merchantId = this.connected.get(channelId);
    this.connected.delete(channelId);
    if (merchantId) await this.hooks.emit({ type: 'status', merchantId, channelId, status: 'DISCONNECTED' });
  }
  protected async deliver(channelId: string, phone: string, text: string, _actions: BotAction[] = [], image?: Buffer, audio?: { data: Buffer; mime: string; voice: boolean }, _quoted?: unknown, document?: { data: Buffer; mime: string; fileName: string }) {
    await sleep(typingDelayMs(text, anti));
    console.log(`[simulado] ${channelId} → ***${phone.slice(-4)} (${image ? `imagen ${image.length} bytes, ` : ''}${audio ? `audio ${audio.data.length} bytes, ` : ''}${document ? `documento ${document.data.length} bytes, ` : ''}${text.length} caracteres)`);
    return `SIM-${Date.now()}`;
  }
  async restore() {}
  async shutdown() {}
}

type Session = { sock?: WASocket; merchantId: string; status: string; generation: number; attempt: number; timer?: NodeJS.Timeout };

/** Sesiones reales de Baileys (adaptado de app-calendar: reconexión, QR, botones con respaldo en texto). */
export class BaileysSessions extends AntiBanSender implements SessionProvider {
  private readonly sessions = new Map<string, Session>();
  private readonly logger = pino({ level: 'silent' });
  private readonly inboundTimers = new Map<string, { timer: NodeJS.Timeout; texts: string[] }>();
  private readonly cipher = new SessionCipher();

  constructor(hooks: Hooks, private readonly root = process.env.WA_SESSIONS_DIR ?? '/data/sessions') {
    super(hooks);
  }

  private dir(channelId: string) {
    if (!/^[0-9a-f-]{36}$/.test(channelId)) throw new Error('channelId inválido');
    return join(this.root, channelId);
  }

  async restore() {
    const dirs = await readdir(this.root).catch(() => [] as string[]);
    for (const channelId of dirs) {
      try {
        if (!(await hasCreds(this.dir(channelId)))) continue;
        const meta = JSON.parse(this.cipher.decrypt(await readFile(join(this.dir(channelId), 'meta.enc'))));
        await this.connect(meta.merchantId, channelId);
      } catch {
        /* sesión inválida: se ignora */
      }
    }
  }

  async connect(merchantId: string, channelId: string) {
    const prev = this.sessions.get(channelId);
    if (prev?.timer) clearTimeout(prev.timer);
    try {
      prev?.sock?.end(undefined);
    } catch {
      /* ignore */
    }
    const generation = (prev?.generation ?? 0) + 1;
    const session: Session = { merchantId, status: 'CONNECTING', generation, attempt: prev?.attempt ?? 0 };
    this.sessions.set(channelId, session);
    await this.hooks.emit({ type: 'status', merchantId, channelId, status: 'CONNECTING' });
    const dir = this.dir(channelId);
    const { state, saveCreds } = await useEncryptedAuthState(dir, this.cipher);
    await writeFile(join(dir, 'meta.enc'), this.cipher.encrypt(JSON.stringify({ merchantId })), { mode: 0o600 });
    const { version } = await fetchLatestBaileysVersion().catch(() => ({ version: undefined as never }));
    const sock = makeWASocket({
      version,
      auth: { creds: state.creds, keys: makeCacheableSignalKeyStore(state.keys, this.logger) },
      logger: this.logger,
      printQRInTerminal: false,
      syncFullHistory: false,
      markOnlineOnConnect: false,
      browser: ['VendeYa', 'Chrome', '120.0.0'],
      connectTimeoutMs: 60_000,
      keepAliveIntervalMs: 25_000,
    });
    session.sock = sock;
    sock.ev.on('creds.update', saveCreds);
    sock.ev.on('connection.update', (u) => void this.onUpdate(channelId, generation, u));
    sock.ev.on('messages.upsert', ({ messages, type }) => {
      if (type !== 'notify' || this.sessions.get(channelId)?.generation !== generation) return;
      for (const m of messages) this.scheduleInbound(channelId, m);
    });
  }

  private async onUpdate(channelId: string, generation: number, u: { connection?: string; lastDisconnect?: { error?: Error }; qr?: string }) {
    const s = this.sessions.get(channelId);
    if (!s || s.generation !== generation) return;
    if (u.qr) {
      s.status = 'QR';
      await this.hooks.setQr(channelId, await QRCode.toDataURL(u.qr));
      await this.hooks.emit({ type: 'status', merchantId: s.merchantId, channelId, status: 'QR' });
    }
    if (u.connection === 'open') {
      s.status = 'CONNECTED';
      s.attempt = 0;
      await this.hooks.setQr(channelId, null);
      const phone = s.sock?.user?.id?.split(':')[0]?.split('@')[0];
      await this.hooks.emit({ type: 'status', merchantId: s.merchantId, channelId, status: 'CONNECTED', phone });
    }
    if (u.connection === 'close') {
      const code = (u.lastDisconnect?.error as Boom | undefined)?.output?.statusCode;
      const loggedOut = code === DisconnectReason.loggedOut;
      s.status = 'DISCONNECTED';
      await this.hooks.emit({ type: 'status', merchantId: s.merchantId, channelId, status: 'DISCONNECTED', error: loggedOut ? 'Sesión cerrada desde el teléfono' : undefined });
      if (loggedOut) {
        await rm(this.dir(channelId), { recursive: true, force: true });
        this.sessions.delete(channelId);
        return;
      }
      // Reconexión automática con backoff exponencial (máx. 2 min).
      s.attempt += 1;
      const delay = Math.min(120_000, 2000 * 2 ** Math.min(s.attempt, 6)) + jitter(0, 1000);
      s.timer = setTimeout(() => void this.connect(s.merchantId, channelId), delay);
    }
  }

  /** Agrupación de mensajes entrantes del mismo chat (debounce) y solo chats privados. */
  private scheduleInbound(channelId: string, msg: WAMessage) {
    const jid = msg.key.remoteJid;
    if (msg.key.fromMe || !jid || !(jid.endsWith('@s.whatsapp.net') || jid.endsWith('@lid'))) return;
    const text = this.extractText(msg);
    if (!text) return;
    // Fotos, stickers, audios, videos y documentos se envían de inmediato con el archivo, sin agrupar.
    const content = normalizeMessageContent(msg.message);
    if (content?.imageMessage || content?.documentMessage || content?.audioMessage || content?.videoMessage || content?.stickerMessage) {
      void this.flushMedia(channelId, msg, text);
      return;
    }
    const key = `${channelId}:${jid}`;
    const pending = this.inboundTimers.get(key) ?? { timer: undefined as unknown as NodeJS.Timeout, texts: [] };
    clearTimeout(pending.timer);
    pending.texts.push(text);
    pending.timer = setTimeout(() => {
      this.inboundTimers.delete(key);
      void this.flushInbound(channelId, msg, pending.texts);
    }, anti.inboundDebounceMs);
    this.inboundTimers.set(key, pending);
  }

  /** Descarga el adjunto (máx. 16 MB) y lo envía en base64 dentro del sobre firmado hacia el API. */
  private async flushMedia(channelId: string, msg: WAMessage, text: string) {
    const s = this.sessions.get(channelId);
    if (!s?.sock) return;
    let data: string | undefined;
    const content = normalizeMessageContent(msg.message);
    try {
      const m = content?.imageMessage ?? content?.documentMessage ?? content?.audioMessage ?? content?.videoMessage ?? content?.stickerMessage;
      const size = Number(m?.fileLength ?? 0);
      if (size <= 16 * 1024 * 1024) {
        const buf = (await downloadMediaMessage(msg, 'buffer', {}, { logger: this.logger, reuploadRequest: s.sock.updateMediaMessage })) as Buffer;
        if (buf.length <= 16 * 1024 * 1024) data = buf.toString('base64');
      }
    } catch {
      data = undefined; // se registra el mensaje sin adjunto
    }
    const kind = content?.stickerMessage ? 'STICKER' : content?.imageMessage ? 'IMAGE' : content?.audioMessage ? 'AUDIO' : content?.videoMessage ? 'VIDEO' : 'DOCUMENT';
    const mime = (content?.imageMessage ?? content?.documentMessage ?? content?.audioMessage ?? content?.videoMessage ?? content?.stickerMessage)?.mimetype ?? undefined;
    const filename = content?.documentMessage?.fileName ?? undefined;
    await this.flushInbound(channelId, msg, [text], data ? { data, kind, mime: mime ?? undefined, filename } : undefined);
  }

  private async flushInbound(channelId: string, msg: WAMessage, texts: string[], media?: { data: string; kind?: string; mime?: string; filename?: string }) {
    const s = this.sessions.get(channelId);
    if (!s) return;
    const jid = msg.key.remoteJid!;
    const alt = (msg.key as { remoteJidAlt?: string; senderPn?: string }).remoteJidAlt ?? (msg.key as { senderPn?: string }).senderPn;
    const phone = (jid.endsWith('@lid') && alt ? alt : jid).split('@')[0].split(':')[0];
    try {
      await s.sock?.readMessages([msg.key]);
    } catch {
      /* ignore */
    }
    await this.hooks.markInbound(channelId, phone);
    await this.hooks.emit({ type: 'inbound', merchantId: s.merchantId, channelId, from: phone, name: msg.pushName ?? undefined, text: texts.join('\n').slice(0, 4000), externalId: msg.key.id ?? `${Date.now()}`, media });
  }

  private extractText(msg: WAMessage): string | null {
    const m = normalizeMessageContent(msg.message);
    if (!m) return null;
    const native = m.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson;
    if (native) {
      try {
        const p = JSON.parse(native) as { id?: string };
        if (p.id) return resolveInteractiveInput(p.id);
      } catch {
        /* ignore */
      }
    }
    const t =
      m.conversation ||
      m.extendedTextMessage?.text ||
      m.imageMessage?.caption ||
      m.videoMessage?.caption ||
      m.documentMessage?.caption ||
      m.buttonsResponseMessage?.selectedButtonId ||
      m.listResponseMessage?.singleSelectReply?.selectedRowId ||
      (m.imageMessage
        ? '[Imagen]'
        : m.audioMessage
          ? m.audioMessage.ptt ? '[Nota de voz]' : '[Audio]'
          : m.videoMessage
            ? '[Video]'
            : m.stickerMessage
              ? '[Sticker]'
              : m.documentMessage
                ? `[Documento${m.documentMessage.fileName ? ` ${String(m.documentMessage.fileName).slice(0, 120)}` : ''}]`
                : null);
    return t ? resolveInteractiveInput(t) : null;
  }

  protected async deliver(channelId: string, phone: string, text: string, actions: BotAction[], image?: Buffer, audio?: { data: Buffer; mime: string; voice: boolean }, quoted?: { externalId: string; fromMe: boolean; text: string }, document?: { data: Buffer; mime: string; fileName: string }) {
    const s = this.sessions.get(channelId);
    if (!s?.sock || s.status !== 'CONNECTED') throw new Error('WhatsApp (QR) no está conectado');
    const jid = `${phone}@s.whatsapp.net`;
    try {
      await s.sock.presenceSubscribe(jid);
      await s.sock.sendPresenceUpdate('composing', jid);
    } catch {
      /* presencia opcional */
    }
    const body = formatReplyWithActions(text, actions);
    await sleep(typingDelayMs(body, anti) + jitter(0, 350));
    let sent: WAMessage | undefined;
    if (image) sent = await s.sock.sendMessage(jid, { image, caption: text || undefined, mimetype: 'image/jpeg' });
    if (audio) sent = await s.sock.sendMessage(jid, { audio: audio.data, mimetype: audio.voice ? 'audio/ogg; codecs=opus' : audio.mime, ptt: audio.voice });
    // Documento (PDF de cotización, etc.) con nombre de archivo y texto como pie.
    if (document) sent = await s.sock.sendMessage(jid, { document: document.data, mimetype: document.mime, fileName: document.fileName, caption: text || undefined });
    if (!sent && actions.length && process.env.WA_INTERACTIVE_BUTTONS === 'true') {
      try {
        sent = await this.sendInteractive(s.sock, jid, body, actions);
      } catch {
        sent = undefined; // respaldo automático en texto numerado
      }
    }
    // Respuesta citada (como "Responder" en WhatsApp).
    const quote = quoted ? { quoted: { key: { remoteJid: jid, id: quoted.externalId, fromMe: quoted.fromMe }, message: { conversation: quoted.text } } as WAMessage } : undefined;
    if (!sent && body) sent = await s.sock.sendMessage(jid, { text: body }, quote);
    try {
      await s.sock.sendPresenceUpdate('paused', jid);
    } catch {
      /* ignore */
    }
    return sent?.key?.id ?? '';
  }

  private async sendInteractive(sock: WASocket, jid: string, text: string, actions: BotAction[]) {
    const payload = buildInteractivePayload(text, actions);
    const content = {
      viewOnceMessage: {
        message: {
          messageContextInfo: { deviceListMetadata: {}, deviceListMetadataVersion: 2 },
          interactiveMessage: proto.Message.InteractiveMessage.create({
            body: proto.Message.InteractiveMessage.Body.create({ text: payload.body }),
            footer: proto.Message.InteractiveMessage.Footer.create({ text: 'VendeYa' }),
            nativeFlowMessage: proto.Message.InteractiveMessage.NativeFlowMessage.create({
              buttons: payload.buttons.map((b) => proto.Message.InteractiveMessage.NativeFlowMessage.NativeFlowButton.create(b)),
            }),
          }),
        },
      },
    };
    const msg = generateWAMessageFromContent(jid, content as proto.IMessage, { userJid: sock.user?.id ?? '' });
    const nodes: BinaryNode[] = [
      { tag: 'biz', attrs: {}, content: [{ tag: 'interactive', attrs: { type: 'native_flow', v: '1' }, content: [{ tag: 'native_flow', attrs: { v: '9', name: 'mixed' } }] }] },
      { tag: 'bot', attrs: { biz_bot: '1' } },
    ];
    await sock.relayMessage(jid, msg.message!, { messageId: msg.key.id!, additionalNodes: nodes });
    return msg;
  }

  async disconnect(channelId: string, logout: boolean) {
    const s = this.sessions.get(channelId);
    if (s?.timer) clearTimeout(s.timer);
    try {
      if (logout) await s?.sock?.logout();
      else s?.sock?.end(undefined);
    } catch {
      /* ignore */
    }
    this.sessions.delete(channelId);
    if (logout) await rm(this.dir(channelId), { recursive: true, force: true });
    if (s) await this.hooks.emit({ type: 'status', merchantId: s.merchantId, channelId, status: 'DISCONNECTED' });
  }

  async shutdown() {
    for (const [id, s] of this.sessions) {
      if (s.timer) clearTimeout(s.timer);
      try {
        s.sock?.end(undefined);
      } catch {
        /* ignore */
      }
      this.sessions.delete(id);
    }
  }
}
