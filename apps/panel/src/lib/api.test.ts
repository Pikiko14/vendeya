import type { AxiosAdapter, InternalAxiosRequestConfig } from 'axios';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, configureApi } from './api';

function respond(config: InternalAxiosRequestConfig, status: number, data: unknown) {
  const response = { data, status, statusText: String(status), headers: {}, config, request: {} };
  if (status >= 400) {
    return Promise.reject(Object.assign(new Error(`HTTP ${status}`), { isAxiosError: true, config, response }));
  }
  return Promise.resolve(response);
}

describe('interceptor de Axios', () => {
  const original = api.defaults.adapter;
  afterEach(() => {
    api.defaults.adapter = original;
  });

  it('adjunta el Bearer, refresca una sola vez ante 401 concurrentes y reintenta', async () => {
    let token = 'expirado';
    const seen: string[] = [];
    const refresh = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 5));
      token = 'nuevo';
      return token;
    });
    let inflight: Promise<string | null> | null = null;
    configureApi({
      getToken: () => token,
      refresh: () => (inflight ??= refresh().finally(() => (inflight = null))),
      onAuthFailure: vi.fn(),
    });
    const adapter: AxiosAdapter = (config) => {
      const auth = String(config.headers.get('Authorization'));
      seen.push(auth);
      return auth === 'Bearer nuevo' ? respond(config, 200, { ok: true }) : respond(config, 401, { statusCode: 401, code: 'UNAUTHORIZED', message: 'No autorizado' });
    };
    api.defaults.adapter = adapter;

    const [a, b] = await Promise.all([api.get('/merchant'), api.get('/locations')]);
    expect(a.data).toEqual({ ok: true });
    expect(b.data).toEqual({ ok: true });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(seen.filter((s) => s === 'Bearer expirado')).toHaveLength(2);
    expect(seen.filter((s) => s === 'Bearer nuevo')).toHaveLength(2);
  });

  it('si el refresh falla, avisa (ir a /login) y rechaza con ApiError', async () => {
    const onAuthFailure = vi.fn();
    configureApi({ getToken: () => 't', refresh: async () => null, onAuthFailure });
    api.defaults.adapter = (config) => respond(config, 401, { statusCode: 401, code: 'UNAUTHORIZED', message: 'No autorizado' });
    await expect(api.get('/merchant')).rejects.toMatchObject({ name: 'ApiError', status: 401 });
    expect(onAuthFailure).toHaveBeenCalledTimes(1);
  });

  it('notifica códigos especiales como PLAN_LIMIT_REACHED', async () => {
    const onApiError = vi.fn();
    configureApi({ getToken: () => 't', refresh: async () => 't', onAuthFailure: vi.fn(), onApiError });
    api.defaults.adapter = (config) => respond(config, 403, { statusCode: 403, code: 'PLAN_LIMIT_REACHED', message: 'Límite', requestId: 'r' });
    await expect(api.post('/locations', {})).rejects.toMatchObject({ code: 'PLAN_LIMIT_REACHED' });
    expect(onApiError).toHaveBeenCalledWith(expect.objectContaining({ code: 'PLAN_LIMIT_REACHED' }), expect.anything());
  });
});
