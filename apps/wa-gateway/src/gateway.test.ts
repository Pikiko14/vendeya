import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.INTERNAL_QUEUE_SECRET = 'test_internal_queue_secret_0123456789';
process.env.WA_SESSION_KEY = Buffer.alloc(32, 7).toString('base64');

import { SessionCipher, sign, verify } from './security';
import { SimulatedSessions, type GatewayEvent } from './sessions';

test('mensajes de la cola interna firmados: alterados o vencidos se rechazan', () => {
  const env = sign({ type: 'send', to: '573001112233', text: 'hola' });
  assert.deepEqual(verify(env), env.payload);
  assert.equal(verify({ ...env, payload: { ...env.payload, to: '573009999999' } }), null);
  assert.equal(verify({ ...env, sig: env.sig.replace(/.$/, '0') }), null);
  assert.equal(verify({ ...env, ts: Date.now() - 3600_000 }), null);
});

test('credenciales de sesión cifradas (AES-256-GCM) y con integridad', () => {
  const c = new SessionCipher();
  const enc = c.encrypt('{"noiseKey":"secreto"}');
  assert.ok(!enc.toString('utf8').includes('secreto'));
  assert.equal(c.decrypt(enc), '{"noiseKey":"secreto"}');
  enc[enc.length - 1] ^= 1;
  assert.throws(() => c.decrypt(enc));
});

test('Baileys solo responde a quien escribe primero', async () => {
  const events: GatewayEvent[] = [];
  const written = new Set<string>();
  const s = new SimulatedSessions({
    emit: async (e) => void events.push(e),
    setQr: async () => undefined,
    markInbound: async (ch, p) => void written.add(`${ch}:${p}`),
    hasWrittenFirst: async (ch, p) => written.has(`${ch}:${p}`),
  });
  const ch = '11111111-1111-1111-1111-111111111111';
  await s.send({ merchantId: 'm', channelId: ch, to: '573001112233', text: 'Promo para todos', actions: [], messageId: 'x1' });
  assert.deepEqual(events.at(-1), { type: 'ack', merchantId: 'm', channelId: ch, messageId: 'x1', status: 'FAILED', error: 'El contacto no ha escrito primero' });
  written.add(`${ch}:573001112233`);
  await s.send({ merchantId: 'm', channelId: ch, to: '573001112233', text: 'Hola, ¿en qué te ayudo?', actions: [], messageId: 'x2' });
  const ack = events.at(-1) as Extract<GatewayEvent, { type: 'ack' }>;
  assert.equal(ack.status, 'SENT');
});
