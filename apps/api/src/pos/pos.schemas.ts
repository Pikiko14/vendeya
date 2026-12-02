import { ConflictException } from '@nestjs/common';
import type { Role } from '@vendeya/shared';
import { z } from 'zod';

/** Esquemas propios del API del POS (los de venta, turno, movimiento y cierre viven en @vendeya/shared). */

const name = z.string().trim().min(2).max(60).refine((v) => !/[<>]/.test(v), 'Nombre inválido');

export const registerCreateSchema = z.object({ name, locationId: z.string().uuid() }).strict();
export const registerUpdateSchema = z.object({ name: name.optional(), active: z.boolean().optional() }).strict();

export const posSettingsSchema = z
  .object({
    discountSupervisorPct: z.number().int().min(0).max(100).optional(),
    defaultDocument: z.enum(['POS', 'NONE']).optional(),
    receiptFooter: z.string().trim().max(300).refine((v) => !/[<>]/.test(v), 'Texto inválido').optional(),
    /** Permitir vender sin stock en línea (sobreventa marcada). Por defecto apagado; solo propietario/administrador. */
    allowOversell: z.boolean().optional(),
    /**
     * Diferencia de efectivo (pesos, valor absoluto) desde la cual cerrar caja exige PIN de supervisor y
     * motivo. 0 = cualquier diferencia lo exige. Solo propietario/administrador.
     */
    cashDiffSupervisorThreshold: z.number().int().min(0).max(100_000_000).optional(),
  })
  .strict();

export const customerCreateSchema = z
  .object({
    name: z.string().trim().min(2).max(80).refine((v) => !/[<>]/.test(v), 'Nombre inválido'),
    phone: z.string().regex(/^\+?[0-9 ()-]{7,20}$/, 'Celular inválido'),
    email: z.string().trim().email().max(160).optional(),
    document: z.string().regex(/^[0-9A-Za-z.-]{5,20}$/, 'Documento inválido').optional(),
  })
  .strict();

export const pinSchema = z
  .object({ pin: z.string().regex(/^\d{4,6}$/, 'El PIN debe tener entre 4 y 6 dígitos') })
  .strict()
  .refine((b) => !/^(\d)\1+$/.test(b.pin) && !'0123456789'.includes(b.pin) && !'9876543210'.includes(b.pin), { message: 'El PIN es demasiado fácil de adivinar', path: ['pin'] });

export const approveSchema = z
  .object({
    userEmail: z.string().trim().toLowerCase().email().max(160),
    pin: z.string().regex(/^\d{4,6}$/),
    action: z.enum(['discount', 'void', 'cash_close_diff']),
    amount: z.number().int().min(0).max(1_000_000_000),
    saleClientId: z.string().uuid().optional(),
  })
  .strict();

export const voidSchema = z
  .object({
    reason: z.string().trim().min(3).max(300).refine((v) => !/[<>]/.test(v), 'Texto inválido'),
    supervisorApproval: z.string().min(20).max(600),
  })
  .strict();

export const syncSchema = z
  .object({
    deviceId: z.string().regex(/^[a-zA-Z0-9-]{8,64}$/),
    ops: z
      .array(
        z
          .object({
            seq: z.number().int().min(0),
            kind: z.enum(['openSession', 'movement', 'sale', 'closeSession']),
            payload: z.record(z.unknown()),
          })
          .strict(),
      )
      .min(1)
      .max(500),
  })
  .strict();

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const reportQuerySchema = z.object({
  from: day.optional(),
  to: day.optional(),
  registerId: z.string().uuid().optional(),
  cashierId: z.string().uuid().optional(),
});

/** Roles que venden en el POS. El bodeguero no vende; el contador solo consulta reportes y tirillas. */
export const SELL_ROLES: Role[] = ['OWNER', 'ADMIN', 'SELLER', 'CASHIER'];
export const ADMIN_ROLES: Role[] = ['OWNER', 'ADMIN'];
/** Lectura de reportes, turnos e informes Z (el panel los muestra también al contador y a solo lectura). */
export const REPORT_ROLES: Role[] = ['OWNER', 'ADMIN', 'ACCOUNTANT', 'READONLY'];
/** Ven todos los turnos (solo lectura); cerrar el turno de otro usuario queda para dueño y administrador. */
export const isSupervisorRole = (r?: Role) => r === 'OWNER' || r === 'ADMIN' || r === 'ACCOUNTANT' || r === 'READONLY';

export function posConflict(message: string | string[], code: string, extra: Record<string, unknown> = {}): never {
  throw new ConflictException({ message, code, ...(Object.keys(extra).length ? { details: extra } : {}) });
}

/** Fecha/hora en Colombia (UTC-5) "YYYY-MM-DD HH:MM". */
export const bogota = (d: Date | null | undefined) => (d ? new Date(d.getTime() - 5 * 3600_000).toISOString().slice(0, 16).replace('T', ' ') : '');
export const bogotaDay = (d: Date) => new Date(d.getTime() - 5 * 3600_000).toISOString().slice(0, 10);
export const bogotaHour = (d: Date) => new Date(d.getTime() - 5 * 3600_000).getUTCHours();
/** Inicio del día de Colombia en UTC. */
export const dayStart = (date: string) => new Date(`${date}T05:00:00.000Z`);
