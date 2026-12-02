import { HttpException, Injectable, UnauthorizedException } from '@nestjs/common';
import * as argon2 from 'argon2';
import { randomUUID } from 'node:crypto';
import { AlertService, AuditService } from '../audit/audit.service';
import { ctx, requireMerchantId } from '../common/context';
import { CryptoService } from '../common/crypto.service';
import { RedisService } from '../common/redis.service';
import { env } from '../config/env';
import { PrismaService, Tx } from '../prisma/prisma.service';
import { approveSchema, pinSchema } from './pos.schemas';

const TOKEN_TTL_MS = 10 * 60_000;
const MAX_FAILED = 5;
const LOCK_MS = 15 * 60_000;
/** Ventas offline: el token debía estar vigente a la hora de la venta y tener menos de 72 h. */
const OFFLINE_MAX_AGE_MS = 72 * 3600_000;

export type ApprovalAction = 'discount' | 'void' | 'cash_close_diff';
type ApprovalPayload = { j: string; m: string; s: string; a: ApprovalAction; amt: number; c?: string; e: number };

export type VerifiedApproval = { approvalId: string; supervisorId: string };

/**
 * Aprobaciones de supervisor del POS (descuentos sobre el umbral, anulaciones y cierres de caja con
 * diferencia sobre el umbral): PIN propio de 4–6
 * dígitos (argon2, bloqueo tras 5 intentos) → token HMAC de 10 minutos, de un solo uso (fila
 * PosApproval consumida dentro de la transacción de la venta/anulación) y limitado a la acción,
 * al monto máximo y, opcionalmente, a la venta.
 */
@Injectable()
export class PosSupervisorService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
    private readonly alerts: AlertService,
    private readonly redis: RedisService,
  ) {}

  private secret() {
    return `${env().JWT_ACCESS_SECRET}:pos-approval`;
  }

  async setPin(body: unknown) {
    const { pin } = pinSchema.parse(body);
    const userId = ctx().userId!;
    const pinHash = await argon2.hash(pin, { type: argon2.argon2id });
    const existing = await this.prisma.db.posSupervisorPin.findFirst({ where: { userId } });
    if (existing) await this.prisma.db.posSupervisorPin.update({ where: { id: existing.id }, data: { pinHash, failedAttempts: 0, lockedUntil: null } });
    else await this.prisma.db.posSupervisorPin.create({ data: { userId, pinHash } as never });
    await this.audit.log('pos.supervisor.pin_set', 'PosSupervisorPin', userId, null, { userId });
    return { ok: true };
  }

  async approve(body: unknown) {
    const dto = approveSchema.parse(body);
    const merchantId = requireMerchantId();
    // Límite adicional por comercio + correo (además del throttler HTTP): 10 intentos cada 15 min.
    const hits = await this.redis.hit(`pos-approve:${merchantId}:${dto.userEmail}`, 900).catch(() => 0);
    if (hits > 10) throw new HttpException({ message: 'Demasiados intentos de aprobación. Espera unos minutos.', code: 'RATE_LIMITED' }, 429);
    const denied = async (reason: string) => {
      await this.audit.log('pos.supervisor.denied', 'PosApproval', null, null, { userEmail: dto.userEmail, action: dto.action, amount: dto.amount, reason });
      throw new UnauthorizedException({ message: 'Supervisor o PIN incorrecto', code: 'SUPERVISOR_DENIED' });
    };
    const user = await this.prisma.system.user.findUnique({ where: { email: dto.userEmail }, select: { id: true, name: true, deletedAt: true } });
    if (!user || user.deletedAt) return denied('usuario');
    const member = await this.prisma.db.membership.findFirst({ where: { userId: user.id, active: true, role: { in: ['OWNER', 'ADMIN'] } }, select: { id: true } });
    if (!member) return denied('rol');
    const pin = await this.prisma.db.posSupervisorPin.findFirst({ where: { userId: user.id } });
    if (!pin) return denied('sin PIN');
    if (pin.lockedUntil && pin.lockedUntil > new Date()) {
      throw new HttpException({ message: 'El PIN del supervisor está bloqueado temporalmente por intentos fallidos.', code: 'PIN_LOCKED' }, 423);
    }
    const ok = await argon2.verify(pin.pinHash, dto.pin).catch(() => false);
    if (!ok) {
      const failed = pin.failedAttempts + 1;
      const lock = failed >= MAX_FAILED;
      await this.prisma.db.posSupervisorPin.update({ where: { id: pin.id }, data: { failedAttempts: lock ? 0 : failed, lockedUntil: lock ? new Date(Date.now() + LOCK_MS) : null } });
      if (lock) await this.alerts.raise('pos.supervisor_pin_locked', 'MEDIUM', { supervisorId: user.id }, merchantId);
      return denied('PIN');
    }
    if (pin.failedAttempts) await this.prisma.db.posSupervisorPin.update({ where: { id: pin.id }, data: { failedAttempts: 0, lockedUntil: null } });
    const expiresAt = new Date(Date.now() + TOKEN_TTL_MS);
    const row = await this.prisma.db.posApproval.create({
      data: { id: randomUUID(), supervisorId: user.id, requestedById: ctx().userId ?? null, action: dto.action, amount: dto.amount, saleClientId: dto.saleClientId ?? null, expiresAt } as never,
    });
    const payload: ApprovalPayload = { j: row.id, m: merchantId, s: user.id, a: dto.action, amt: dto.amount, ...(dto.saleClientId ? { c: dto.saleClientId } : {}), e: expiresAt.getTime() };
    const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const token = `${encoded}.${this.crypto.hmac(this.secret(), encoded)}`;
    await this.audit.log('pos.supervisor.approve', 'PosApproval', row.id, null, { supervisorId: user.id, action: dto.action, amount: dto.amount, saleClientId: dto.saleClientId ?? null });
    return { token, expiresAt, supervisorName: user.name, action: dto.action, amount: dto.amount };
  }

  /**
   * Verifica la firma y el alcance del token (sin consumirlo). `at` = hora de la venta para ventas
   * offline (el token debía estar vigente en ese momento).
   */
  verify(token: string | undefined, need: { action: ApprovalAction; amount: number; saleClientId?: string; offlineAt?: Date }): (VerifiedApproval & { ok: true }) | { ok: false; reason: string } {
    if (!token || !/^[A-Za-z0-9_-]{20,500}\.[a-f0-9]{64}$/.test(token)) return { ok: false, reason: 'Falta la aprobación del supervisor' };
    const [encoded, sig] = token.split('.') as [string, string];
    if (!this.crypto.safeEqual(sig, this.crypto.hmac(this.secret(), encoded))) return { ok: false, reason: 'Aprobación inválida' };
    let p: ApprovalPayload;
    try {
      p = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as ApprovalPayload;
    } catch {
      return { ok: false, reason: 'Aprobación inválida' };
    }
    if (p.m !== requireMerchantId()) return { ok: false, reason: 'Aprobación de otro comercio' };
    if (p.a !== need.action) return { ok: false, reason: 'La aprobación es para otra acción' };
    if (p.amt < need.amount) return { ok: false, reason: 'El monto supera el aprobado por el supervisor' };
    if (p.c && need.saleClientId && p.c !== need.saleClientId) return { ok: false, reason: p.a === 'cash_close_diff' ? 'La aprobación es para otro turno' : 'La aprobación es para otra venta' };
    const now = Date.now();
    if (need.offlineAt) {
      const at = need.offlineAt.getTime();
      if (p.e < at || p.e - TOKEN_TTL_MS > at + 60_000 || p.e < now - OFFLINE_MAX_AGE_MS) return { ok: false, reason: `La aprobación no estaba vigente a la hora de ${p.a === 'cash_close_diff' ? 'cerrar la caja' : 'la venta'}` };
    } else if (p.e < now) return { ok: false, reason: 'La aprobación del supervisor venció' };
    return { ok: true, approvalId: p.j, supervisorId: p.s };
  }

  /** Consume el token dentro de la transacción (un solo uso). Devuelve false si ya se usó. */
  async consume(tx: Tx, approvalId: string, usedForId: string) {
    const r = await tx.posApproval.updateMany({ where: { id: approvalId, usedAt: null }, data: { usedAt: new Date(), usedForId } });
    return r.count === 1;
  }
}
