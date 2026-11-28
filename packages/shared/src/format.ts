/** Formato de moneda colombiana: $1.234.567 (sin decimales). */
export function formatCOP(value: number | string | null | undefined): string {
  const n = Math.round(Number(value ?? 0));
  const sign = n < 0 ? '-' : '';
  const digits = Math.abs(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${sign}$${digits}`;
}

const BOGOTA_OFFSET_MS = -5 * 60 * 60 * 1000; // Colombia no tiene horario de verano.

/** Fecha en hora de Bogotá con formato DD/MM/AAAA. */
export function formatDate(value: Date | string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '';
  const d = new Date(new Date(value).getTime() + BOGOTA_OFFSET_MS);
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${d.getUTCFullYear()}`;
}

/** Fecha y hora en Bogotá: DD/MM/AAAA HH:mm. */
export function formatDateTime(value: Date | string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '';
  const d = new Date(new Date(value).getTime() + BOGOTA_OFFSET_MS);
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mi = String(d.getUTCMinutes()).padStart(2, '0');
  return `${formatDate(value)} ${hh}:${mi}`;
}

/** Partes de fecha/hora en Bogotá (para reglas de horario). */
export function bogotaParts(at: Date = new Date()) {
  const d = new Date(at.getTime() + BOGOTA_OFFSET_MS);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    weekday: d.getUTCDay(), // 0 = domingo
    minutes: d.getUTCHours() * 60 + d.getUTCMinutes(),
    isoDate: `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`,
  };
}

/** Normaliza un celular colombiano a formato E.164 sin '+': 573001234567. */
export function normalizeColombianPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let digits = String(raw).replace(/\D/g, '');
  if (digits.startsWith('0057')) digits = digits.slice(4);
  if (digits.length === 10 && digits.startsWith('3')) digits = `57${digits}`;
  if (digits.length === 12 && digits.startsWith('573')) return digits;
  // Números internacionales: aceptar 8-15 dígitos.
  if (digits.length >= 8 && digits.length <= 15 && !digits.startsWith('57')) return digits;
  return null;
}

export function maskPhone(phone: string | null | undefined): string {
  if (!phone) return '';
  return phone.length <= 4 ? '****' : `${'*'.repeat(phone.length - 4)}${phone.slice(-4)}`;
}

/** Plantillas de texto con variables {nombre}, {total}, {pedido}. Escapa nada: es texto plano. */
export function renderTemplate(template: string, vars: Record<string, string | number | undefined>): string {
  return template.replace(/\{(\w+)\}/g, (m, key: string) =>
    vars[key] !== undefined && vars[key] !== null ? String(vars[key]) : m,
  );
}

export function slugify(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}
