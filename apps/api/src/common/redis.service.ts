import { Global, Injectable, Logger, Module, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import { env } from '../config/env';

@Injectable()
export class RedisService implements OnModuleDestroy {
  readonly client: Redis;
  private readonly logger = new Logger('Redis');

  constructor() {
    this.client = new Redis(env().REDIS_URL, { maxRetriesPerRequest: 3, enableOfflineQueue: true, lazyConnect: false });
    this.client.on('error', () => undefined);
  }

  async onModuleDestroy() {
    await this.client.quit().catch(() => undefined);
  }

  private readonly inflight = new Map<string, Promise<unknown>>();

  /** Caché JSON con TTL y "single-flight": peticiones simultáneas de la misma clave comparten una sola carga (evita estampidas). */
  async cached<T>(key: string, ttl: number, load: () => Promise<T>): Promise<T> {
    try {
      const hit = await this.client.get(key);
      if (hit) return JSON.parse(hit) as T;
    } catch {
      /* Redis caído: seguir sin caché */
    }
    const running = this.inflight.get(key) as Promise<T> | undefined;
    if (running) return running;
    const p = load()
      .then((value) => {
        this.client.set(key, JSON.stringify(value), 'EX', ttl).catch(() => undefined);
        return value;
      })
      .finally(() => this.inflight.delete(key));
    this.inflight.set(key, p);
    return p;
  }

  async del(...keys: string[]) {
    if (keys.length) await this.client.del(...keys).catch(() => undefined);
  }

  /** Invalida por prefijo usando SCAN (nunca KEYS). */
  async delPrefix(prefix: string) {
    let cursor = '0';
    do {
      const [next, keys] = await this.client.scan(cursor, 'MATCH', `${prefix}*`, 'COUNT', 200);
      cursor = next;
      if (keys.length) await this.client.del(...keys);
    } while (cursor !== '0');
  }

  /**
   * Ejecuta `fn` con un candado distribuido (Redis SET NX PX): procesos y workers distintos no
   * ejecutan a la vez la misma clave. Si no se obtiene en `waitMs`, ejecuta igual (nunca se pierde
   * el trabajo) y lo avisa. Solo libera el candado propio (token).
   */
  async withLock<T>(key: string, fn: () => Promise<T>, opts: { ttlMs?: number; waitMs?: number } = {}): Promise<T> {
    const ttl = opts.ttlMs ?? 60_000;
    const deadline = Date.now() + (opts.waitMs ?? 45_000);
    const token = `${process.pid}:${Date.now()}:${Math.random().toString(36).slice(2)}`;
    let locked = false;
    for (let delay = 50; ; delay = Math.min(delay * 2, 500)) {
      locked = (await this.client.set(key, token, 'PX', ttl, 'NX').catch(() => null)) === 'OK';
      if (locked || Date.now() >= deadline) break;
      await new Promise((r) => setTimeout(r, delay));
    }
    if (!locked) this.logger.warn(`Candado ${key} ocupado: se continúa sin él`);
    try {
      return await fn();
    } finally {
      if (locked) {
        await this.client
          .eval("if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end", 1, key, token)
          .catch(() => undefined);
      }
    }
  }

  /** Contador de ventana fija. Devuelve el valor tras incrementar. */
  async hit(key: string, windowSec: number): Promise<number> {
    const n = await this.client.incr(key);
    if (n === 1) await this.client.expire(key, windowSec);
    return n;
  }
}

@Global()
@Module({ providers: [RedisService], exports: [RedisService] })
export class RedisModule {}
