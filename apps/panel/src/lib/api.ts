import axios, { AxiosHeaders, type AxiosError, type AxiosRequestConfig, type InternalAxiosRequestConfig } from 'axios';
import { toApiError, type ApiError } from './errors';

/**
 * Cliente HTTP del panel.
 * - El token de acceso vive SOLO en memoria (store de Pinia); aquí se lee mediante un hook.
 * - 401 → refresh single-flight y un único reintento. Si el refresh falla → onAuthFailure.
 */
export const api = axios.create({
  baseURL: '/api',
  withCredentials: true,
  timeout: 30_000,
  headers: { Accept: 'application/json' },
});

type AuthHooks = {
  getToken: () => string | null;
  refresh: () => Promise<string | null>;
  onAuthFailure: () => void;
  onApiError?: (err: ApiError, config?: AxiosRequestConfig) => void;
};

let hooks: AuthHooks = {
  getToken: () => null,
  refresh: async () => null,
  onAuthFailure: () => undefined,
};

export function configureApi(h: AuthHooks) {
  hooks = h;
}

/** Endpoints que nunca disparan un refresh automático. */
const NO_REFRESH = ['/auth/login', '/auth/register', '/auth/refresh', '/auth/logout', '/auth/mfa/verify', '/invitations/accept'];

/** Cabecera anti-CSRF exigida por los endpoints que usan la cookie de refresh. */
export const CSRF_HEADER = { 'X-Vendeya-Csrf': '1' } as const;

declare module 'axios' {
  interface AxiosRequestConfig {
    /** Evita que el interceptor muestre diálogos globales (p. ej. mejora de plan). */
    silent?: boolean;
    _retry?: boolean;
  }
}

api.interceptors.request.use((config: InternalAxiosRequestConfig) => {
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
    const config = error.config as (InternalAxiosRequestConfig & { _retry?: boolean; silent?: boolean }) | undefined;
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
    const apiErr = toApiError(error);
    if (!config?.silent) hooks.onApiError?.(apiErr, config);
    return Promise.reject(apiErr);
  },
);

/** Helpers tipados: devuelven directamente `data`. */
export const http = {
  get: <T>(url: string, config?: AxiosRequestConfig) => api.get<T>(url, config).then((r) => r.data),
  post: <T>(url: string, body?: unknown, config?: AxiosRequestConfig) => api.post<T>(url, body, config).then((r) => r.data),
  put: <T>(url: string, body?: unknown, config?: AxiosRequestConfig) => api.put<T>(url, body, config).then((r) => r.data),
  patch: <T>(url: string, body?: unknown, config?: AxiosRequestConfig) => api.patch<T>(url, body, config).then((r) => r.data),
  delete: <T = void>(url: string, config?: AxiosRequestConfig) => api.delete<T>(url, config).then((r) => r.data),
};
