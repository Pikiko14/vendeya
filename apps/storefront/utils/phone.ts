import { normalizeColombianPhone } from '@vendeya/shared';

export interface PhoneCheck {
  ok: boolean;
  /** E.164 sin '+': 573001234567 */
  normalized: string | null;
  error: string | null;
}

/** Valida un celular colombiano (10 dígitos que empiezan por 3, con o sin +57). */
export function checkColombianMobile(raw: string | null | undefined): PhoneCheck {
  const value = String(raw ?? '').trim();
  if (!value) return { ok: false, normalized: null, error: 'Escribe tu número de celular' };
  if (!/^\+?[0-9 ()-]{7,20}$/.test(value)) return { ok: false, normalized: null, error: 'Usa solo números, por ejemplo 300 123 4567' };
  const normalized = normalizeColombianPhone(value);
  if (!normalized || !/^573\d{9}$/.test(normalized)) {
    return { ok: false, normalized: null, error: 'Ingresa un celular colombiano válido de 10 dígitos que empiece por 3' };
  }
  return { ok: true, normalized, error: null };
}

/** 573001234567 → 300 123 4567 */
export function formatMobile(normalized: string | null | undefined): string {
  const d = String(normalized ?? '').replace(/\D/g, '');
  const local = d.startsWith('57') && d.length === 12 ? d.slice(2) : d;
  if (local.length !== 10) return local;
  return `${local.slice(0, 3)} ${local.slice(3, 6)} ${local.slice(6)}`;
}
