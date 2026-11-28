import { AsyncLocalStorage } from 'node:async_hooks';
import type { Role } from '@vendeya/shared';

export type RequestContext = {
  requestId?: string;
  ip?: string;
  userId?: string;
  merchantId?: string;
  role?: Role;
  sessionId?: string;
  /** null = todas las sedes */
  locationIds?: string[] | null;
  isPlatformAdmin?: boolean;
  planCode?: string;
  inTx?: boolean;
};

export const als = new AsyncLocalStorage<RequestContext>();

export function ctx(): RequestContext {
  return als.getStore() ?? {};
}

/** Ejecuta `fn` en el contexto de un comercio (jobs, webhooks, bot, tests). */
export function runAsMerchant<T>(merchantId: string, fn: () => Promise<T>, extra: Partial<RequestContext> = {}) {
  const parent = als.getStore() ?? {};
  // `await` dentro del contexto: las consultas de Prisma son perezosas y deben ejecutarse aquí.
  return als.run({ ...parent, ...extra, merchantId, inTx: false }, async () => await fn());
}

export function requireMerchantId(): string {
  const id = ctx().merchantId;
  if (!id) throw new Error('Contexto de comercio requerido');
  return id;
}
