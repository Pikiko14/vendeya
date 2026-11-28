/** Enlace wa.me con mensaje prellenado (texto plano, codificado). */
export function waLink(phone: string | null | undefined, text: string): string | null {
  const digits = String(phone ?? '').replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 15) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text.slice(0, 1500))}`;
}
