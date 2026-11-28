import { Global, Injectable, Module, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import { env } from '../config/env';

@Injectable()
export class RedisService implements OnModuleDestroy {
  readonly client: Redis;

  constructor() {
    this.client = new Redis(env().REDIS_URL, { maxRetriesPerRequest: 3, enableOfflineQueue: true, lazyConnect: false });
    this.client.on('error', () => undefined);
  }

  async onModuleDestroy() {
    await this.client.quit().catch(() => undefined);
  }

  /** Caché JSON con TTL (segundos). */
  async cached<T>(key: string, ttl: number, load: () => Promise<T>): Promise<T> {
    try {
      const hit = await this.client.get(key);
      if (hit) return JSON.parse(hit) as T;
    } catch {
      /* Redis caído: seguir sin caché */
    }
    const value = await load();
    this.client.set(key, JSON.stringify(value), 'EX', ttl).catch(() => undefined);
    return value;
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
