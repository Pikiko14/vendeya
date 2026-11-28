import type { Availability } from '~/types/api';

/** Nunca se muestra stock exacto: solo estados. */
export function availabilityLabel(a: Availability | string, onDemandDays?: number | null): string {
  switch (a) {
    case 'AVAILABLE':
      return 'Disponible';
    case 'LAST_UNITS':
      return '¡Últimas unidades!';
    case 'SOLD_OUT':
      return 'Agotado';
    case 'ON_DEMAND':
      return onDemandDays ? `Bajo pedido (${onDemandDays} ${onDemandDays === 1 ? 'día' : 'días'})` : 'Bajo pedido';
    case 'PRESALE':
      return 'Preventa';
    default:
      return 'No disponible';
  }
}

export function availabilityTone(a: Availability | string): 'ok' | 'warn' | 'off' | 'info' {
  if (a === 'AVAILABLE') return 'ok';
  if (a === 'LAST_UNITS') return 'warn';
  if (a === 'SOLD_OUT') return 'off';
  return 'info';
}

export const canBuy = (a: Availability | string) => a !== 'SOLD_OUT';

/** Iniciales para placeholders de imagen. */
export function initials(name: string): string {
  const words = name
    .replace(/[^\p{L}\p{N} ]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 0 && !/^(de|del|la|el|y|con|x)$/i.test(w));
  return ((words[0]?.[0] ?? '') + (words[1]?.[0] ?? '')).toUpperCase() || '•';
}

/** Tono estable (0-359) a partir de un texto, para variar los degradados de placeholder. */
export function hueFrom(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) % 360;
  return h;
}

/** Solo data-URIs de imagen en base64 (se usan dentro de url() en un estilo). */
export function safeBlur(value: string | null | undefined): string | null {
  if (!value || value.length > 20_000) return null;
  return /^data:image\/(png|jpeg|jpg|webp|gif|avif);base64,[A-Za-z0-9+/=]+$/.test(value) ? value : null;
}
