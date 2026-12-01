import axios, { AxiosHeaders, type AxiosError, type AxiosRequestConfig, type InternalAxiosRequestConfig } from 'axios';
import { ApiError, toApiError } from './errors';
import { isOnline } from './network';

/**
 * Cliente HTTP de la app operativa (mismo patrón que el panel):
 * - Token de acceso SOLO en memoria (store de Pinia) leído mediante un hook.
 * - 401 → refresh single-flight y un único reintento.
 * - Sin conexión (real o simulada) → falla de inmediato con NETWORK_ERROR.
 */
export const api = axios.create({
  baseURL: '/api',
  withCredentials: true,
  timeout: 20_000,
  headers: { Accept: 'application/json' },
});

type AuthHooks = {
  getToken: () => string | null;
  refresh: () => Promise<string | null>;
  onAuthFailure: () => void;
};

let hooks: AuthHooks = { getToken: () => null, refresh: async () => null, onAuthFailure: () => undefined };

export function configureApi(h: AuthHooks) {
  hooks = h;
}

// /pos/supervisor/approve responde 401 cuando el PIN del supervisor es incorrecto: NO es la sesión del cajero.
const NO_REFRESH = ['/auth/login', '/auth/refresh', '/auth/logout', '/auth/mfa/verify', '/pos/supervisor/approve'];
export const CSRF_HEADER = { 'X-Vendeya-Csrf': '1' } as const;

declare module 'axios' {
  interface AxiosRequestConfig {
    _retry?: boolean;
  }
}

api.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  if (!isOnline.value) {
    return Promise.reject(new ApiError({ statusCode: 0, code: 'NETWORK_ERROR', message: 'Sin conexión' }));
  }
  const token = hooks.getToken();
  if (token) {
    config.headers = AxiosHeaders.from(config.headers);
    config.headers.set('Authorization', `Bearer ${token}`);
  }
  return config;
});

api.interceptors.response.use(
  (r) => r,
  async (error: AxiosError) => {
    const config = error.config as (InternalAxiosRequestConfig & { _retry?: boolean }) | undefined;
    const url = config?.url ?? '';
    if (error.response?.status === 401 && config && !config._retry && !NO_REFRESH.some((p) => url.startsWith(p))) {
      config._retry = true;
      const token = await hooks.refresh().catch(() => null);
      if (token) {
        config.headers = AxiosHeaders.from(config.headers);
        config.headers.set('Authorization', `Bearer ${token}`);
        return api.request(config);
      }
      hooks.onAuthFailure();
    }
    return Promise.reject(toApiError(error));
  },
);

export const http = {
  get: <T>(url: string, config?: AxiosRequestConfig) => api.get<T>(url, config).then((r) => r.data),
  post: <T>(url: string, body?: unknown, config?: AxiosRequestConfig) => api.post<T>(url, body, config).then((r) => r.data),
  put: <T>(url: string, body?: unknown, config?: AxiosRequestConfig) => api.put<T>(url, body, config).then((r) => r.data),
};
