import { ForbiddenException } from '@nestjs/common';
import { ctx } from './context';

/** Permisos por sede: null = todas. */
export function allowedLocations(): string[] | null {
  const c = ctx();
  return c.locationIds === undefined ? null : c.locationIds;
}

export function assertLocationAccess(locationId: string | null | undefined) {
  if (!locationId) return;
  const allowed = allowedLocations();
  if (allowed && !allowed.includes(locationId)) throw new ForbiddenException('No tienes acceso a esta sede');
}

/** Filtro Prisma por sede para el usuario actual. */
export function locationFilter(field = 'locationId'): Record<string, unknown> {
  const allowed = allowedLocations();
  return allowed ? { [field]: { in: allowed } } : {};
}
