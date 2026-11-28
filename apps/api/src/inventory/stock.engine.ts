import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ctx, requireMerchantId } from '../common/context';
import type { Tx } from '../prisma/prisma.service';

export class InsufficientStockError extends ConflictException {
  constructor(public readonly variantId: string, public readonly locationId: string) {
    super({ message: 'No hay stock suficiente para completar la operación', code: 'INSUFFICIENT_STOCK', variantId });
  }
}

type MoveRef = { referenceType?: string; referenceId?: string; note?: string; lot?: string; lotExpiresAt?: Date | null };

/**
 * Motor de inventario. REGLA CRÍTICA: nunca vender lo que no hay.
 * Todas las salidas usan UPDATE condicional (WHERE onHand - reserved >= qty) dentro de la
 * transacción del llamador; PostgreSQL serializa por bloqueo de fila, así que bajo concurrencia
 * solo las operaciones que caben en el disponible tienen éxito. Cada cambio deja un movimiento
 * inmutable en el kardex con el saldo resultante. Además hay CHECK constraints en la tabla.
 */
@Injectable()
export class StockEngine {
  async ensureLevel(tx: Tx, variantId: string, locationId: string) {
    const merchantId = requireMerchantId();
    await tx.$executeRaw`
      INSERT INTO "StockLevel" (id, "merchantId", "variantId", "locationId", "onHand", reserved, "minStock", "avgCost", version, "updatedAt")
      VALUES (gen_random_uuid(), ${merchantId}::uuid, ${variantId}::uuid, ${locationId}::uuid, 0, 0, 0, 0, 0, now())
      ON CONFLICT ("variantId", "locationId") DO NOTHING`;
  }

  private async movement(
    tx: Tx,
    type: string,
    variantId: string,
    locationId: string,
    quantity: number,
    balanceAfter: number,
    unitCost: number | Prisma.Decimal | null,
    ref: MoveRef,
  ) {
    await tx.inventoryMovement.create({
      data: {
        variantId,
        locationId,
        type,
        quantity,
        balanceAfter,
        unitCost: unitCost === null ? null : new Prisma.Decimal(unitCost),
        referenceType: ref.referenceType,
        referenceId: ref.referenceId,
        note: ref.note?.slice(0, 300),
        lot: ref.lot,
        lotExpiresAt: ref.lotExpiresAt ?? null,
        userId: ctx().userId ?? null,
      } as never,
    });
  }

  /** Entrada (compra, devolución, traslado entrada, ajuste positivo) con costo promedio ponderado. */
  async receive(
    tx: Tx,
    p: { variantId: string; locationId: string; quantity: number; unitCost?: number | null; type: string } & MoveRef,
  ) {
    if (!Number.isInteger(p.quantity) || p.quantity <= 0) throw new ConflictException('Cantidad inválida');
    const merchantId = requireMerchantId();
    await this.ensureLevel(tx, p.variantId, p.locationId);
    const rows = p.unitCost === null || p.unitCost === undefined
      ? await tx.$queryRaw<Array<{ onHand: number; avgCost: Prisma.Decimal }>>`
          UPDATE "StockLevel" SET "onHand" = "onHand" + ${p.quantity}, version = version + 1, "updatedAt" = now()
          WHERE "merchantId" = ${merchantId}::uuid AND "variantId" = ${p.variantId}::uuid AND "locationId" = ${p.locationId}::uuid
          RETURNING "onHand", "avgCost"`
      : await tx.$queryRaw<Array<{ onHand: number; avgCost: Prisma.Decimal }>>`
          UPDATE "StockLevel" SET
            "avgCost" = ROUND((("onHand" * "avgCost") + (${p.quantity}::numeric * ${p.unitCost}::numeric)) / ("onHand" + ${p.quantity}), 2),
            "onHand" = "onHand" + ${p.quantity}, version = version + 1, "updatedAt" = now()
          WHERE "merchantId" = ${merchantId}::uuid AND "variantId" = ${p.variantId}::uuid AND "locationId" = ${p.locationId}::uuid
          RETURNING "onHand", "avgCost"`;
    const row = rows[0];
    await this.movement(tx, p.type, p.variantId, p.locationId, p.quantity, row.onHand, p.unitCost ?? row.avgCost, p);
    if (p.lot) {
      await tx.$executeRaw`
        INSERT INTO "StockLot" (id, "merchantId", "variantId", "locationId", lot, "expiresAt", quantity, "createdAt")
        VALUES (gen_random_uuid(), ${merchantId}::uuid, ${p.variantId}::uuid, ${p.locationId}::uuid, ${p.lot}, ${p.lotExpiresAt ?? null}, ${p.quantity}, now())
        ON CONFLICT ("variantId", "locationId", lot) DO UPDATE SET quantity = "StockLot".quantity + EXCLUDED.quantity`;
    }
    return row;
  }

  /** Salida directa (venta de mostrador, traslado salida, merma, ajuste negativo). Condicional al disponible. */
  async issue(tx: Tx, p: { variantId: string; locationId: string; quantity: number; type: string } & MoveRef) {
    if (!Number.isInteger(p.quantity) || p.quantity <= 0) throw new ConflictException('Cantidad inválida');
    const merchantId = requireMerchantId();
    const rows = await tx.$queryRaw<Array<{ onHand: number; avgCost: Prisma.Decimal }>>`
      UPDATE "StockLevel" SET "onHand" = "onHand" - ${p.quantity}, version = version + 1, "updatedAt" = now()
      WHERE "merchantId" = ${merchantId}::uuid AND "variantId" = ${p.variantId}::uuid AND "locationId" = ${p.locationId}::uuid
        AND "onHand" - reserved >= ${p.quantity}
      RETURNING "onHand", "avgCost"`;
    if (!rows.length) throw new InsufficientStockError(p.variantId, p.locationId);
    await this.movement(tx, p.type, p.variantId, p.locationId, -p.quantity, rows[0].onHand, rows[0].avgCost, p);
    return rows[0];
  }

  /** Reserva para un pedido: aumenta "reservado" solo si hay disponible. */
  async reserve(tx: Tx, variantId: string, locationId: string, quantity: number) {
    const merchantId = requireMerchantId();
    const n = await tx.$executeRaw`
      UPDATE "StockLevel" SET reserved = reserved + ${quantity}, version = version + 1, "updatedAt" = now()
      WHERE "merchantId" = ${merchantId}::uuid AND "variantId" = ${variantId}::uuid AND "locationId" = ${locationId}::uuid
        AND "onHand" - reserved >= ${quantity}`;
    if (n !== 1) throw new InsufficientStockError(variantId, locationId);
  }

  /** Libera una reserva (pedido vencido o cancelado). */
  async release(tx: Tx, variantId: string, locationId: string, quantity: number) {
    const merchantId = requireMerchantId();
    await tx.$executeRaw`
      UPDATE "StockLevel" SET reserved = GREATEST(reserved - ${quantity}, 0), version = version + 1, "updatedAt" = now()
      WHERE "merchantId" = ${merchantId}::uuid AND "variantId" = ${variantId}::uuid AND "locationId" = ${locationId}::uuid`;
  }

  /** Convierte una reserva en venta: descuenta físico y reservado a la vez. */
  async consume(tx: Tx, p: { variantId: string; locationId: string; quantity: number } & MoveRef) {
    const merchantId = requireMerchantId();
    const rows = await tx.$queryRaw<Array<{ onHand: number; avgCost: Prisma.Decimal }>>`
      UPDATE "StockLevel" SET "onHand" = "onHand" - ${p.quantity}, reserved = reserved - ${p.quantity},
        version = version + 1, "updatedAt" = now()
      WHERE "merchantId" = ${merchantId}::uuid AND "variantId" = ${p.variantId}::uuid AND "locationId" = ${p.locationId}::uuid
        AND reserved >= ${p.quantity} AND "onHand" >= ${p.quantity}
      RETURNING "onHand", "avgCost"`;
    if (!rows.length) throw new InsufficientStockError(p.variantId, p.locationId);
    await this.movement(tx, 'SALE', p.variantId, p.locationId, -p.quantity, rows[0].onHand, rows[0].avgCost, p);
    return rows[0];
  }

  async available(tx: Tx, variantId: string, locationId: string) {
    const l = await tx.stockLevel.findFirst({ where: { variantId, locationId }, select: { onHand: true, reserved: true } });
    return l ? l.onHand - l.reserved : 0;
  }
}
