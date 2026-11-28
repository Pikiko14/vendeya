import type { PrismaClient } from '@prisma/client';

/** Catálogo, inventario, clientes, pedidos y conversaciones demo (se amplía en cada fase). */
export async function seedCatalog(
  _sys: PrismaClient,
  _merchantId: string,
  _slug: string,
  _locationIds: string[],
  _ownerId: string,
) {
  // Fase 2+: productos, variantes, stock, clientes, pedidos y conversaciones.
}
