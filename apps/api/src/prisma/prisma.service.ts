import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { als, ctx } from '../common/context';
import { env } from '../config/env';
import tenantModelList from '../tenant-models.json';

/** Modelos con columna merchantId (aislamiento automático + RLS). */
export const TENANT_MODELS = new Set<string>(tenantModelList as string[]);

const WHERE_OPS = new Set([
  'findUnique',
  'findUniqueOrThrow',
  'findFirst',
  'findFirstOrThrow',
  'findMany',
  'count',
  'aggregate',
  'groupBy',
  'update',
  'updateMany',
  'updateManyAndReturn',
  'delete',
  'deleteMany',
  'upsert',
]);

type AnyArgs = Record<string, any>;

/**
 * Inyecta el merchantId del contexto en where/data. El merchantId NUNCA sale del cliente:
 * cualquier merchantId recibido en los argumentos se sobrescribe con el del token.
 */
export function injectTenant(model: string, operation: string, args: AnyArgs | undefined, merchantId: string) {
  const a: AnyArgs = { ...(args ?? {}) };
  const field = model === 'Merchant' ? 'id' : 'merchantId';
  if (WHERE_OPS.has(operation)) a.where = { ...(a.where ?? {}), [field]: merchantId };
  if (operation === 'create') a.data = { ...(a.data ?? {}), [field]: merchantId };
  if (operation === 'createMany' || operation === 'createManyAndReturn') {
    const rows = Array.isArray(a.data) ? a.data : [a.data];
    a.data = rows.map((r: AnyArgs) => ({ ...r, [field]: merchantId }));
  }
  if (operation === 'upsert') a.create = { ...(a.create ?? {}), [field]: merchantId };
  if ((operation === 'update' || operation === 'updateMany' || operation === 'upsert') && a.data && field in a.data) {
    a.data = { ...a.data };
    delete a.data[field];
  }
  if (operation === 'upsert' && a.update && field in a.update) {
    a.update = { ...a.update };
    delete a.update[field];
  }
  return a;
}

function createTenantClient(base: PrismaClient) {
  return base.$extends({
    name: 'tenant-isolation',
    query: {
      $allModels: {
        async $allOperations(params) {
          const { model, operation } = params as unknown as { model: string; operation: string };
          const args = (params as unknown as { args: unknown }).args;
          const query = (params as unknown as { query: unknown }).query;
          const c = ctx();
          const merchantId = c.merchantId;
          if (!merchantId) {
            // Denegar por defecto: sin tenant no hay acceso a datos de negocio.
            throw new Error(`Acceso a ${model} sin contexto de comercio`);
          }
          const scoped = TENANT_MODELS.has(model) || model === 'Merchant';
          const finalArgs: unknown = scoped ? injectTenant(model, operation, args as unknown as AnyArgs, merchantId) : (args as unknown);
          const run = query as unknown as (a: unknown) => Prisma.PrismaPromise<unknown>;
          if (c.inTx) return run(finalArgs);
          // Segunda barrera: RLS de PostgreSQL con el tenant como variable de la transacción.
          const [, result] = await base.$transaction([
            base.$executeRaw`SELECT set_config('app.merchant_id', ${merchantId}, true)`,
            run(finalArgs),
          ]);
          return result;
        },
      },
    },
  });
}

export type TenantClient = ReturnType<typeof createTenantClient>;
export type Tx = Parameters<Parameters<TenantClient['$transaction']>[0]>[0];

@Injectable()
export class PrismaService implements OnModuleInit, OnModuleDestroy {
  /** Cliente con rol vendeya_app (RLS forzado). */
  readonly base: PrismaClient;
  /** Acceso de negocio: filtrado automático por comercio + RLS. Úsalo siempre por defecto. */
  readonly db: TenantClient;
  /**
   * Cliente de sistema (rol con BYPASSRLS). SOLO para: autenticación, resolución pública de
   * tienda por slug/dominio, enrutamiento de webhooks, jobs programados y panel de plataforma.
   */
  readonly system: PrismaClient;

  constructor() {
    const e = env();
    this.base = new PrismaClient({ datasourceUrl: e.DATABASE_URL, log: e.NODE_ENV === 'test' ? [] : ['warn'] });
    this.system = new PrismaClient({ datasourceUrl: e.DATABASE_URL_SYSTEM, log: e.NODE_ENV === 'test' ? [] : ['warn'] });
    this.db = createTenantClient(this.base);
  }

  async onModuleInit() {
    await Promise.all([this.base.$connect(), this.system.$connect()]);
  }

  async onModuleDestroy() {
    await Promise.all([this.base.$disconnect(), this.system.$disconnect()]);
  }

  /**
   * Transacción interactiva del comercio actual: fija app.merchant_id (RLS) y mantiene
   * la inyección automática de merchantId en cada consulta.
   */
  tx<T>(
    fn: (tx: Tx) => Promise<T>,
    opts?: { isolationLevel?: Prisma.TransactionIsolationLevel; timeout?: number; maxWait?: number },
  ): Promise<T> {
    const c = ctx();
    if (!c.merchantId) throw new Error('Transacción sin contexto de comercio');
    const merchantId = c.merchantId;
    return als.run({ ...c, inTx: true }, () =>
      this.db.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT set_config('app.merchant_id', ${merchantId}, true)`;
          return fn(tx as Tx);
        },
        { timeout: opts?.timeout ?? 15_000, maxWait: opts?.maxWait ?? 5_000, isolationLevel: opts?.isolationLevel },
      ),
    );
  }
}
