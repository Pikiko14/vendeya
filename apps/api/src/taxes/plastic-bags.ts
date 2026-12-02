import type { PrismaClient } from '@prisma/client';
import { plasticBagTax } from '@vendeya/shared';
import { seedTaxParamsB } from '../plans/plan-bootstrap';

/**
 * Impuesto a las bolsas plásticas de una venta (art. 512-15 E.T.): bolsas × tarifa del año (TaxNationalParams,
 * editable por la plataforma). Se guarda en el pedido (`plasticBagTax`) y se separa del ingreso al contabilizar
 * (cuenta 24950502); el total cobrado no cambia. Sin tarifa cargada para el año → 0 (la liquidación lo advierte).
 */
export async function plasticBagTaxFor(sys: PrismaClient, bags: number | null | undefined, at: Date, maxAmount: number): Promise<{ bags: number; tax: number }> {
  const n = Math.max(0, Math.trunc(bags ?? 0));
  if (!n) return { bags: 0, tax: 0 };
  const year = Number(new Date(at.getTime() - 5 * 3600_000).toISOString().slice(0, 4));
  let row = await sys.taxNationalParams.findUnique({ where: { year } });
  if (!row) {
    await seedTaxParamsB(sys);
    row = await sys.taxNationalParams.findUnique({ where: { year } });
  }
  const rate = (row?.config as { plasticBag?: { rate?: number | null } } | undefined)?.plasticBag?.rate ?? null;
  if (!rate) return { bags: n, tax: 0 };
  return { bags: n, tax: Math.min(Math.max(0, maxAmount), plasticBagTax(n, rate)) };
}
