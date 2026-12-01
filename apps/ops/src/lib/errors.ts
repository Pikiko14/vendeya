import { isAxiosError } from 'axios';

export type ApiErrorCode =
  | 'PLAN_FEATURE_REQUIRED'
  | 'PLAN_LIMIT_REACHED'
  | 'EMAIL_NOT_VERIFIED'
  | 'ACCOUNT_LOCKED'
  | 'VALIDATION_ERROR'
  | 'RATE_LIMITED'
  | 'NETWORK_ERROR'
  | (string & {});

export interface ApiErrorBody {
  statusCode: number;
  code: ApiErrorCode;
  message: string | string[];
  requestId?: string;
  feature?: string;
  resource?: string;
  details?: unknown;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;
  readonly messages: string[];
  readonly requestId?: string;
  readonly feature?: string;
  readonly resource?: string;
  /** Datos extra del error (p. ej. INSUFFICIENT_STOCK: variantId, available). */
  readonly details?: unknown;

  constructor(body: ApiErrorBody) {
    const messages = Array.isArray(body.message) ? body.message : [body.message];
    super(messages.join('. '));
    this.name = 'ApiError';
    this.status = body.statusCode;
    this.code = body.code;
    this.messages = messages.filter(Boolean);
    this.requestId = body.requestId;
    this.feature = body.feature;
    this.resource = body.resource;
    this.details = body.details;
  }
}

const GENERIC = 'Ocurrió un error inesperado. Intenta de nuevo.';

/** Normaliza cualquier error (Axios, red, código) a ApiError con mensajes en español. */
export function toApiError(e: unknown): ApiError {
  if (e instanceof ApiError) return e;
  if (isAxiosError(e)) {
    if (!e.response) {
      return new ApiError({ statusCode: 0, code: 'NETWORK_ERROR', message: 'No hay conexión con el servidor. Revisa tu internet.' });
    }
    const data = e.response.data as Partial<ApiErrorBody> | undefined;
    if (data && typeof data === 'object' && (data.message || data.code)) {
      return new ApiError({
        statusCode: data.statusCode ?? e.response.status,
        code: data.code ?? 'ERROR',
        message: data.message ?? GENERIC,
        requestId: data.requestId,
        feature: data.feature,
        resource: data.resource,
        details: data.details,
      });
    }
    return new ApiError({ statusCode: e.response.status, code: 'ERROR', message: GENERIC });
  }
  return new ApiError({ statusCode: 0, code: 'ERROR', message: GENERIC });
}

export function errorMessage(e: unknown): string {
  return toApiError(e).messages.join('. ') || GENERIC;
}
