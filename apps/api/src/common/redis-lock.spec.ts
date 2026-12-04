import { RedisService } from './redis.service';

/** Cliente Redis falso con SET NX PX y el script de liberación por token. */
function fakeRedis() {
  const store = new Map<string, string>();
  return {
    store,
    async set(key: string, val: string, _px: string, _ttl: number, _nx: string) {
      if (store.has(key)) return null;
      store.set(key, val);
      return 'OK';
    },
    async eval(_script: string, _n: number, key: string, token: string) {
      if (store.get(key) === token) return store.delete(key) ? 1 : 0;
      return 0;
    },
  };
}

describe('candado por conversación', () => {
  const svc = Object.create(RedisService.prototype) as RedisService;
  const warn = jest.fn();
  const client = fakeRedis();
  Object.assign(svc, { client, logger: { warn } });

  it('procesa en orden los mensajes de un mismo cliente aunque lleguen a la vez', async () => {
    const order: string[] = [];
    const job = (id: string, ms: number) =>
      svc.withLock('lock:chat-in:c1:573001', async () => {
        order.push(`inicio ${id}`);
        await new Promise((r) => setTimeout(r, ms));
        order.push(`fin ${id}`);
      });
    await Promise.all([job('a', 60), new Promise((r) => setTimeout(r, 5)).then(() => job('b', 10))]);
    expect(order).toEqual(['inicio a', 'fin a', 'inicio b', 'fin b']);
    expect(client.store.size).toBe(0);
  });

  it('clientes distintos no se esperan entre sí', async () => {
    const t0 = Date.now();
    await Promise.all(['x', 'y', 'z'].map((k) => svc.withLock(`lock:${k}`, () => new Promise((r) => setTimeout(r, 80)))));
    expect(Date.now() - t0).toBeLessThan(200);
  });

  it('si el candado no se libera, sigue igual (no pierde el mensaje)', async () => {
    client.store.set('lock:pegado', 'otro');
    const r = await svc.withLock('lock:pegado', async () => 'procesado', { waitMs: 100 });
    expect(r).toBe('procesado');
    expect(warn).toHaveBeenCalled();
    expect(client.store.get('lock:pegado')).toBe('otro');
  });
});
