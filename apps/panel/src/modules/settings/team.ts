import type { Role } from '@vendeya/shared';

/** Qué puede hacer cada rol (se muestra al invitar o editar a alguien). */
export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  OWNER: 'Control total, incluida la facturación y la pasarela de pagos.',
  ADMIN: 'Administra el comercio, el equipo y la configuración.',
  SELLER: 'Gestiona pedidos y clientes en sus sedes.',
  WAREHOUSE: 'Opera el inventario de sus sedes.',
  CHAT_AGENT: 'Atiende conversaciones en el Chat Center.',
  ACCOUNTANT: 'Emite y consulta facturas electrónicas, notas y reportes contables.',
  CASHIER: 'Vende en el punto de venta (POS) de su caja; sin acceso a costos ni a otras cajas.',
  READONLY: 'Consulta información sin modificarla.',
};

/** Propietarios y administradores ven todas las sedes; el resto necesita al menos una. */
export const roleNeedsLocation = (role: Role) => role !== 'OWNER' && role !== 'ADMIN';

export function locationScopeError(role: Role, locationIds: string[]): string | null {
  if (!roleNeedsLocation(role) || locationIds.length) return null;
  return role === 'CASHIER' ? 'Elige la sede donde está su caja' : 'Elige al menos una sede';
}

/** Aviso extra bajo el selector de sedes. */
export const locationHint = (role: Role | null | undefined) => (role === 'CASHIER' ? 'Solo podrá abrir turno en las cajas de estas sedes.' : undefined);
