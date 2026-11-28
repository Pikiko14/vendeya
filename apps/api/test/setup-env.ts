import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

// Carga .env local y redirige todo a la base de pruebas (vendeya_test).
const envFile = join(__dirname, '..', '.env');
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}
const toTest = (url?: string) => (url ? url.replace(/\/vendeya(\?|$)/, '/vendeya_test$1') : url);
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = toTest(process.env.DATABASE_URL);
process.env.DATABASE_URL_SYSTEM = toTest(process.env.DATABASE_URL_SYSTEM);
process.env.DATABASE_URL_MIGRATE = toTest(process.env.DATABASE_URL_MIGRATE);
process.env.REDIS_URL = (process.env.REDIS_URL ?? 'redis://localhost:6379').replace(/\/\d*$/, '') + '/5';
process.env.META_APP_SECRET = 'test_meta_app_secret';
process.env.META_VERIFY_TOKEN = 'test_verify_token';
process.env.META_MODE = 'simulated';
process.env.AI_MODE = 'simulated';
process.env.WA_GATEWAY_MODE = 'simulated';
process.env.COOKIE_SECURE = 'false';
