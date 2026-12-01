import { createHash, timingSafeEqual } from 'node:crypto';
import { safeFetch } from '../common/http';

/**
 * Wompi (Bancolombia): Web Checkout con firma de integridad, verificación de eventos y consulta de
 * transacciones. Se usa en dos sitios: el cobro de planes (cuenta de Wompi de la plataforma, llaves en
 * variables de entorno) y los pagos de pedidos (cuenta de Wompi de cada comercio, llaves cifradas).
 * Docs: https://docs.wompi.co (Web Checkout, Firma de integridad, Eventos).
 */
export const WOMPI_CHECKOUT_URL = 'https://checkout.wompi.co/p/';

/** Las llaves de pruebas empiezan por pub_test_ / prv_test_; las de producción por pub_prod_ / prv_prod_. */
export const isSandboxKey = (publicKey: string) => publicKey.startsWith('pub_test_');

export const wompiApiBase = (publicKey: string) =>
  isSandboxKey(publicKey) ? 'https://sandbox.wompi.co/v1' : 'https://production.wompi.co/v1';

/** Firma de integridad: SHA256(referencia + monto en centavos + moneda + secreto de integridad). */
export function integritySignature(reference: string, amountInCents: number, currency: string, integritySecret: string) {
  return createHash('sha256').update(`${reference}${amountInCents}${currency}${integritySecret}`).digest('hex');
}

export function buildCheckoutUrl(p: {
  publicKey: string;
  integritySecret: string;
  reference: string;
  amountCOP: number;
  redirectUrl: string;
}) {
  if (!p.publicKey || !p.integritySecret) throw new Error('Faltan la llave pública o el secreto de integridad de Wompi');
  const amountInCents = Math.round(p.amountCOP) * 100;
  const params = new URLSearchParams({
    'public-key': p.publicKey,
    currency: 'COP',
    'amount-in-cents': String(amountInCents),
    reference: p.reference,
    'signature:integrity': integritySignature(p.reference, amountInCents, 'COP', p.integritySecret),
    'redirect-url': p.redirectUrl,
  });
  return `${WOMPI_CHECKOUT_URL}?${params.toString()}`;
}

export type WompiTransaction = { id: string; reference: string; status: string; amountCOP: number };

type WompiEvent = {
  event?: string;
  data?: { transaction?: Record<string, unknown> };
  signature?: { properties?: string[]; checksum?: string };
  timestamp?: number;
};

/**
 * Verifica un evento de Wompi: checksum = SHA256(valores de signature.properties + timestamp + secreto de
 * eventos). Devuelve la transacción solo si la firma es válida.
 */
export function verifyWompiEvent(rawBody: Buffer, eventsSecret: string): { valid: false } | { valid: true; transaction: WompiTransaction } {
  if (!eventsSecret) return { valid: false };
  let evt: WompiEvent;
  try {
    evt = JSON.parse(rawBody.toString('utf8')) as WompiEvent;
  } catch {
    return { valid: false };
  }
  const props = evt.signature?.properties;
  const checksum = evt.signature?.checksum;
  if (!Array.isArray(props) || !props.length || props.length > 20 || typeof checksum !== 'string' || typeof evt.timestamp !== 'number') {
    return { valid: false };
  }
  const values = props.map((path) =>
    String(path).split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), evt.data),
  );
  const expected = createHash('sha256').update(`${values.map((v) => String(v ?? '')).join('')}${evt.timestamp}${eventsSecret}`).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(checksum.toLowerCase());
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { valid: false };
  const t = evt.data?.transaction as { id?: string; reference?: string; status?: string; amount_in_cents?: number } | undefined;
  if (!t?.id || !t.reference || !t.status || typeof t.amount_in_cents !== 'number') return { valid: false };
  return { valid: true, transaction: { id: t.id, reference: t.reference, status: t.status, amountCOP: Math.round(t.amount_in_cents / 100) } };
}

/** Consulta una transacción en la API de Wompi (dominio en lista blanca de salida). */
export async function fetchWompiTransaction(publicKey: string, transactionId: string): Promise<WompiTransaction | null> {
  if (!/^[A-Za-z0-9-]{4,80}$/.test(transactionId)) return null;
  const res = await safeFetch(`${wompiApiBase(publicKey)}/transactions/${encodeURIComponent(transactionId)}`, {
    headers: { Authorization: `Bearer ${publicKey}` },
  });
  if (!res.ok) return null;
  const body = (await res.json()) as { data?: { id?: string; reference?: string; status?: string; amount_in_cents?: number } };
  const t = body.data;
  if (!t?.id || !t.reference || !t.status || typeof t.amount_in_cents !== 'number') return null;
  return { id: t.id, reference: t.reference, status: t.status, amountCOP: Math.round(t.amount_in_cents / 100) };
}
