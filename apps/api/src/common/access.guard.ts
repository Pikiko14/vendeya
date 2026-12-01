import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { PlanFeature, Role } from '@vendeya/shared';
import type { Request } from 'express';
import { PlansService } from '../plans/plans.service';
import { PrismaService } from '../prisma/prisma.service';
import { als } from './context';
import {
  IS_PUBLIC,
  NO_MERCHANT,
  PLAN_FEATURE_KEY,
  PLATFORM_ADMIN,
  ROLES_KEY,
  VERIFIED_EMAIL,
} from './decorators';
import { RedisService } from './redis.service';

export type AccessPayload = { sub: string; mid?: string; sid: string; typ: 'access' };

type CachedPrincipal = {
  isPlatformAdmin: boolean;
  emailVerified: boolean;
  deleted: boolean;
  membership: { role: Role; allLocations: boolean; locationIds: string[] } | null;
  merchantActive: boolean;
};

export const principalCacheKey = (userId: string, merchantId?: string) => `principal:${userId}:${merchantId ?? '-'}`;
export const revokedSessionKey = (sid: string) => `revoked-session:${sid}`;

/**
 * Guard global: autenticación JWT + contexto de tenant + RBAC + plan + verificación de correo.
 * Denegar por defecto: solo los endpoints @Public() pasan sin token.
 */
@Injectable()
export class AccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly plans: PlansService,
  ) {}

  private meta<T>(key: string, context: ExecutionContext): T | undefined {
    return this.reflector.getAllAndOverride<T>(key, [context.getHandler(), context.getClass()]);
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true; // websockets usan su propio middleware
    if (this.meta<boolean>(IS_PUBLIC, context)) return true;

    const req = context.switchToHttp().getRequest<Request>();
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw new UnauthorizedException('Sesión requerida');
    let payload: AccessPayload;
    try {
      payload = await this.jwt.verifyAsync<AccessPayload>(header.slice(7), {
        algorithms: ['HS256'],
        issuer: 'vendeya',
        audience: 'vendeya-api',
      });
    } catch {
      throw new UnauthorizedException('Sesión expirada');
    }
    if (payload.typ !== 'access') throw new UnauthorizedException('Token inválido');
    if (await this.redis.client.exists(revokedSessionKey(payload.sid)).catch(() => 0)) {
      throw new UnauthorizedException('Sesión revocada');
    }

    const principal = await this.loadPrincipal(payload.sub, payload.mid);
    if (principal.deleted) throw new UnauthorizedException('Usuario inactivo');

    const store = als.getStore();
    if (store) {
      store.userId = payload.sub;
      store.sessionId = payload.sid;
      store.isPlatformAdmin = principal.isPlatformAdmin;
    }

    if (this.meta<boolean>(PLATFORM_ADMIN, context)) {
      if (!principal.isPlatformAdmin) throw new ForbiddenException('Solo administradores de plataforma');
      return true;
    }

    if (this.meta<boolean>(VERIFIED_EMAIL, context) && !principal.emailVerified) {
      throw new ForbiddenException({ message: 'Verifica tu correo para realizar esta acción', code: 'EMAIL_NOT_VERIFIED' });
    }

    if (this.meta<boolean>(NO_MERCHANT, context)) return true;

    if (!payload.mid || !principal.membership) throw new ForbiddenException('Selecciona un comercio');
    if (!principal.merchantActive) throw new ForbiddenException({ message: 'Comercio suspendido', code: 'MERCHANT_SUSPENDED' });
    const m = principal.membership;
    const plan = await this.plans.planFor(payload.mid);
    if (store) {
      store.merchantId = payload.mid;
      store.role = m.role;
      // El contador (ACCOUNTANT) ve todas las sedes: la contabilidad es del comercio completo.
      // El cajero (CASHIER) queda SIEMPRE limitado a las sedes asignadas (aunque tenga allLocations).
      store.locationIds =
        m.role === 'CASHIER' ? m.locationIds : m.allLocations || m.role === 'OWNER' || m.role === 'ADMIN' || m.role === 'ACCOUNTANT' ? null : m.locationIds;
      store.planCode = plan.code;
    }

    const roles = this.meta<Role[]>(ROLES_KEY, context);
    if (roles?.length && !roles.includes(m.role)) throw new ForbiddenException('No tienes permiso para esta acción');
    // Cajero: denegado por defecto. Solo entra a los endpoints que lo nombran en @Roles (punto de venta).
    if (m.role === 'CASHIER' && !roles?.includes('CASHIER')) {
      throw new ForbiddenException({ message: 'Tu rol de cajero solo tiene acceso al punto de venta', code: 'CASHIER_POS_ONLY' });
    }
    // Solo lectura por defecto: READONLY y ACCOUNTANT solo escriben donde @Roles los incluye explícitamente
    // (el contador emite facturas y notas, pero no toca catálogo, inventario ni pedidos).
    if (!roles?.length && (m.role === 'READONLY' || m.role === 'ACCOUNTANT') && req.method !== 'GET') {
      throw new ForbiddenException('Tu rol es de solo lectura');
    }

    const feature = this.meta<PlanFeature>(PLAN_FEATURE_KEY, context);
    if (feature && !plan.features.includes(feature)) {
      throw new ForbiddenException({
        message: `Tu plan ${plan.name} no incluye esta función. Mejora tu plan para usarla.`,
        code: 'PLAN_FEATURE_REQUIRED',
        feature,
      });
    }
    return true;
  }

  private async loadPrincipal(userId: string, merchantId?: string): Promise<CachedPrincipal> {
    return this.redis.cached(principalCacheKey(userId, merchantId), 60, async () => {
      const user = await this.prisma.system.user.findUnique({
        where: { id: userId },
        select: { isPlatformAdmin: true, emailVerifiedAt: true, deletedAt: true },
      });
      const membership = merchantId
        ? await this.prisma.system.membership.findFirst({
            where: { userId, merchantId, active: true },
            select: { role: true, allLocations: true, locationIds: true, merchant: { select: { status: true, deletedAt: true } } },
          })
        : null;
      return {
        isPlatformAdmin: !!user?.isPlatformAdmin,
        emailVerified: !!user?.emailVerifiedAt,
        deleted: !user || !!user.deletedAt,
        membership: membership
          ? { role: membership.role as Role, allLocations: membership.allLocations, locationIds: membership.locationIds }
          : null,
        merchantActive: !!membership && membership.merchant.status === 'ACTIVE' && !membership.merchant.deletedAt,
      };
    });
  }
}
