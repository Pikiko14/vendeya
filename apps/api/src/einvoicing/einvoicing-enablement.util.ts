import type { EnablementStep } from '@vendeya/shared';
import { requireMerchantId } from '../common/context';
import type { PrismaService } from '../prisma/prisma.service';

export type EnablementStatus = 'PENDING' | 'IN_PROGRESS' | 'DONE';

/**
 * Marca un paso de la habilitación de facturación electrónica del comercio actual. Función sin dependencias de módulos
 * Nest: la usan Facturación (formularios, proveedor) y los datos fiscales unificados (paso «RUT» al completar el emisor)
 * sin importaciones circulares.
 */
export async function markEnablementStep(
  prisma: PrismaService,
  step: EnablementStep,
  status: EnablementStatus,
  notes?: string,
) {
  await prisma.db.eInvoiceEnablementStep.upsert({
    where: { merchantId_step: { merchantId: requireMerchantId(), step } },
    create: { step, status, notes, completedAt: status === 'DONE' ? new Date() : null } as never,
    update: {
      status,
      ...(notes !== undefined ? { notes } : {}),
      completedAt: status === 'DONE' ? new Date() : null,
    },
  });
}

/** Marca «RUT» como hecho si aún no lo está (no cambia la fecha de un paso ya completado). */
export async function markRutDone(prisma: PrismaService) {
  const row = await prisma.db.eInvoiceEnablementStep.findFirst({
    where: { step: 'RUT' },
    select: { status: true },
  });
  if (row?.status !== 'DONE') await markEnablementStep(prisma, 'RUT', 'DONE');
}
