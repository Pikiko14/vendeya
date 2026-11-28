import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export type SignedEnvelope<T> = { payload: T; ts: number; sig: string };

function secret() {
  const s = process.env.INTERNAL_QUEUE_SECRET;
  if (!s || s.length < 24) throw new Error('INTERNAL_QUEUE_SECRET requerido (24+ caracteres)');
  return s;
}

/** Cola interna autenticada: cada mensaje va firmado con HMAC-SHA256 y marca de tiempo. */
export function sign<T>(payload: T): SignedEnvelope<T> {
  const ts = Date.now();
  return { payload, ts, sig: createHmac('sha256', secret()).update(`${ts}.${JSON.stringify(payload)}`).digest('hex') };
}

export function verify<T>(env: SignedEnvelope<T> | undefined, maxAgeMs = 10 * 60_000): T | null {
  if (!env || typeof env.sig !== 'string' || typeof env.ts !== 'number') return null;
  if (Math.abs(Date.now() - env.ts) > maxAgeMs) return null;
  const expected = Buffer.from(createHmac('sha256', secret()).update(`${env.ts}.${JSON.stringify(env.payload)}`).digest('hex'));
  const got = Buffer.from(env.sig);
  return expected.length === got.length && timingSafeEqual(expected, got) ? env.payload : null;
}

/** AES-256-GCM para las credenciales de sesión de Baileys guardadas en disco. */
export class SessionCipher {
  private readonly key: Buffer;
  constructor(raw = process.env.WA_SESSION_KEY ?? '') {
    if (raw.length < 32) throw new Error('WA_SESSION_KEY requerido (base64 de 32 bytes)');
    const b = Buffer.from(raw, 'base64');
    this.key = b.length === 32 ? b : createHash('sha256').update(raw).digest();
  }
  encrypt(plain: string): Buffer {
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', this.key, iv);
    const data = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
    return Buffer.concat([Buffer.from('VY1'), iv, c.getAuthTag(), data]);
  }
  decrypt(buf: Buffer): string {
    if (buf.subarray(0, 3).toString() !== 'VY1') throw new Error('Formato de sesión inválido');
    const iv = buf.subarray(3, 15);
    const tag = buf.subarray(15, 31);
    const d = createDecipheriv('aes-256-gcm', this.key, iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(buf.subarray(31)), d.final()]).toString('utf8');
  }
}
