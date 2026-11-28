import { z } from 'zod';

/** Misma regla del backend (ASVS 2.1): 10–128 caracteres, con letras y números. */
export const PASSWORD_MSG = 'Entre 10 y 128 caracteres, con letras y números';
export const passwordSchema = z
  .string({ required_error: 'Escribe una contraseña' })
  .min(10, PASSWORD_MSG)
  .max(128, PASSWORD_MSG)
  .regex(/[A-Za-z]/, PASSWORD_MSG)
  .regex(/\d/, PASSWORD_MSG);

export const emailSchema = z
  .string({ required_error: 'Escribe tu correo' })
  .trim()
  .min(1, 'Escribe tu correo')
  .max(160, 'Correo demasiado largo')
  .email('Correo inválido');

export const phoneSchema = z
  .string()
  .trim()
  .regex(/^\+?[0-9 ()-]{7,20}$/, 'Teléfono inválido');

export const optionalPhone = z
  .string()
  .trim()
  .optional()
  .or(z.literal(''))
  .refine((v) => !v || /^\+?[0-9 ()-]{7,20}$/.test(v), 'Teléfono inválido');

export const otpSchema = z.string().trim().regex(/^\d{6}$/, 'El código tiene 6 dígitos');

export const BUSINESS_TYPE_LABELS: Record<string, string> = {
  RETAIL: 'Tienda / minimercado',
  RESTAURANT: 'Restaurante / comidas',
  FASHION: 'Moda y accesorios',
  DISTRIBUTOR: 'Distribuidor mayorista',
  SERVICES: 'Servicios',
  OTHER: 'Otro',
};

/** Fuerza de contraseña (0–4) para el indicador visual. */
export function passwordStrength(p: string): number {
  let s = 0;
  if (p.length >= 10) s++;
  if (p.length >= 14) s++;
  if (/[a-z]/.test(p) && /[A-Z]/.test(p)) s++;
  if (/\d/.test(p) && /[^A-Za-z0-9]/.test(p)) s++;
  return Math.min(4, s);
}

/** Los métodos que requieren datos de cuenta deben tenerlos para mostrarse al comprador. */
export function paymentMethodsError(methods: { code: string; enabled: boolean; accountKey?: string }[]): string | null {
  const needKey = ['BRE_B', 'NEQUI', 'DAVIPLATA', 'TRANSFER'];
  const missing = methods.filter((m) => m.enabled && needKey.includes(m.code) && !m.accountKey?.trim());
  if (missing.length) return 'Completa la llave, número o cuenta de los métodos activos.';
  if (!methods.some((m) => m.enabled)) return 'Activa al menos un método de pago.';
  return null;
}
