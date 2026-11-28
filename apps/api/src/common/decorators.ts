import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { PlanFeature, Role } from '@vendeya/shared';
import { ctx, RequestContext } from './context';

export const IS_PUBLIC = 'isPublic';
/** Endpoint sin autenticación (todo lo demás requiere token: denegar por defecto). */
export const Public = () => SetMetadata(IS_PUBLIC, true);

export const ROLES_KEY = 'roles';
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

export const PLAN_FEATURE_KEY = 'planFeature';
/** Función de plan validada en el backend. */
export const RequireFeature = (feature: PlanFeature) => SetMetadata(PLAN_FEATURE_KEY, feature);

export const PLATFORM_ADMIN = 'platformAdmin';
export const PlatformAdmin = () => SetMetadata(PLATFORM_ADMIN, true);

export const NO_MERCHANT = 'noMerchant';
/** Endpoint autenticado que no requiere comercio seleccionado (perfil, cambio de comercio). */
export const NoMerchant = () => SetMetadata(NO_MERCHANT, true);

export const VERIFIED_EMAIL = 'verifiedEmail';
/** Acción sensible: exige correo verificado. */
export const RequireVerifiedEmail = () => SetMetadata(VERIFIED_EMAIL, true);

export const Ctx = createParamDecorator((_: unknown, _ec: ExecutionContext): RequestContext => ctx());
