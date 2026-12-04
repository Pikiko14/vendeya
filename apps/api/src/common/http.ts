import { env } from '../config/env';

/**
 * A10 SSRF: lista blanca de destinos salientes. El sistema NUNCA hace fetch de URLs enviadas por
 * usuarios; todas las integraciones pasan por aquí.
 */
const ALLOWED_HOSTS = new Set([
  'graph.facebook.com',
  'lookaside.fbsbx.com', // descarga de adjuntos de WhatsApp Cloud API
  'api.anthropic.com',
  'api.openai.com', // generación de fotos de producto (IMAGE_AI_MODE=live)
  'challenges.cloudflare.com',
  'production.wompi.co',
  'sandbox.wompi.co',
  'secure.epayco.co',
  'apify.epayco.co',
  'api.telegram.org',
]);

function internalHosts() {
  const hosts = new Set<string>();
  try {
    hosts.add(new URL(env().GOTENBERG_URL).hostname);
  } catch {
    /* ignore */
  }
  return hosts;
}

/** Proveedor tecnológico de facturación electrónica (configurado por la plataforma, nunca por el usuario). */
function configuredHosts() {
  const hosts = new Set<string>();
  const url = env().EINVOICING_PROVIDER_URL;
  if (url) {
    try {
      hosts.add(new URL(url).hostname);
    } catch {
      /* ignore */
    }
  }
  return hosts;
}

export class EgressBlockedError extends Error {}

export async function safeFetch(url: string, init: RequestInit & { timeoutMs?: number } = {}) {
  const u = new URL(url);
  const internal = internalHosts();
  if (!ALLOWED_HOSTS.has(u.hostname) && !internal.has(u.hostname) && !configuredHosts().has(u.hostname)) {
    throw new EgressBlockedError(`Destino saliente no permitido: ${u.hostname}`);
  }
  if (!internal.has(u.hostname) && u.protocol !== 'https:') throw new EgressBlockedError('Solo HTTPS');
  const { timeoutMs = 10_000, ...rest } = init;
  return fetch(u, { ...rest, redirect: 'error', signal: AbortSignal.timeout(timeoutMs) });
}
