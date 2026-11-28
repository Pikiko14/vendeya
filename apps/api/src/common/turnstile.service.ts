import { Injectable } from '@nestjs/common';
import { env } from '../config/env';
import { safeFetch } from './http';

/** Puerto de captcha invisible (Cloudflare Turnstile). Adaptador simulado y real. */
@Injectable()
export class TurnstileService {
  async verify(token: string | undefined, ip?: string): Promise<boolean> {
    const e = env();
    if (e.TURNSTILE_MODE === 'simulated') {
      // Simulado: exige un token presente; "fail" simula un bot.
      return !!token && token !== 'fail';
    }
    if (!token || !e.TURNSTILE_SECRET) return false;
    const body = new URLSearchParams({ secret: e.TURNSTILE_SECRET, response: token, ...(ip ? { remoteip: ip } : {}) });
    try {
      const res = await safeFetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body, timeoutMs: 5000 });
      const data = (await res.json()) as { success?: boolean };
      return data.success === true;
    } catch {
      return false;
    }
  }
}
