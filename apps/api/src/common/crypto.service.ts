import { Global, Injectable, Module } from '@nestjs/common';
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { env } from '../config/env';

function deriveKey(raw: string): Buffer {
  const b = Buffer.from(raw, 'base64');
  // Si no es base64 de 32 bytes, derivar con SHA-256 (compatibilidad); en producción usar 32 bytes aleatorios.
  return b.length === 32 ? b : createHash('sha256').update(raw).digest();
}

/**
 * AES-256-GCM para secretos de terceros (tokens de Meta, llaves de pasarela, credenciales de Baileys,
 * documentos de identidad). Formato: v1:<kid>:<iv>:<tag>:<data>. Rotación: la llave anterior se
 * conserva en APP_ENCRYPTION_KEY_PREVIOUS para descifrar mientras se re-cifra (ver docs/security.md).
 */
@Injectable()
export class CryptoService {
  private readonly current: { kid: string; key: Buffer };
  private readonly keys = new Map<string, Buffer>();

  constructor() {
    const e = env();
    const key = deriveKey(e.APP_ENCRYPTION_KEY);
    const kid = createHash('sha256').update(key).digest('hex').slice(0, 8);
    this.current = { kid, key };
    this.keys.set(kid, key);
    if (e.APP_ENCRYPTION_KEY_PREVIOUS) {
      const prev = deriveKey(e.APP_ENCRYPTION_KEY_PREVIOUS);
      this.keys.set(createHash('sha256').update(prev).digest('hex').slice(0, 8), prev);
    }
  }

  encrypt(plain: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.current.key, iv);
    const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    return ['v1', this.current.kid, iv.toString('base64'), cipher.getAuthTag().toString('base64'), data.toString('base64')].join(':');
  }

  decrypt(payload: string | null | undefined): string | null {
    if (!payload) return null;
    const [v, kid, iv, tag, data] = payload.split(':');
    const key = this.keys.get(kid);
    if (v !== 'v1' || !key || !iv || !tag || !data) return null;
    try {
      const d = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'));
      d.setAuthTag(Buffer.from(tag, 'base64'));
      return Buffer.concat([d.update(Buffer.from(data, 'base64')), d.final()]).toString('utf8');
    } catch {
      return null;
    }
  }

  needsRotation(payload: string | null | undefined) {
    return !!payload && payload.split(':')[1] !== this.current.kid;
  }

  /** Hash para tokens opacos (refresh, verificación, invitaciones). */
  sha256(value: string) {
    return createHash('sha256').update(value).digest('hex');
  }

  randomToken(bytes = 32) {
    return randomBytes(bytes).toString('base64url');
  }

  hmac(secret: string, data: string | Buffer) {
    return createHmac('sha256', secret).update(data).digest('hex');
  }

  safeEqual(a: string, b: string) {
    const x = Buffer.from(a);
    const y = Buffer.from(b);
    return x.length === y.length && timingSafeEqual(x, y);
  }
}

@Global()
@Module({ providers: [CryptoService], exports: [CryptoService] })
export class CryptoModule {}
