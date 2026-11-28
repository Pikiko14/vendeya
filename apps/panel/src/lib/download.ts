import { api } from './api';

/** Descarga un archivo autenticado (Excel, PDF, JSON) sin exponer el token en la URL. */
export async function downloadFile(url: string, filename: string, params?: Record<string, unknown>) {
  const r = await api.get<Blob>(url, { responseType: 'blob', params });
  saveBlob(r.data, filename);
}

/** Abre un archivo autenticado (p. ej. PDF) en una pestaña nueva mediante una URL blob temporal. */
export async function openFile(url: string) {
  const win = window.open('', '_blank');
  const r = await api.get<Blob>(url, { responseType: 'blob' });
  const href = URL.createObjectURL(r.data);
  if (win) win.location.href = href;
  else window.location.assign(href);
  setTimeout(() => URL.revokeObjectURL(href), 60_000);
}

export function saveBlob(blob: Blob, filename: string) {
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 10_000);
}

export function saveJson(data: unknown, filename: string) {
  saveBlob(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), filename);
}

/** Sube un archivo como multipart (campo `file` por defecto). */
export async function uploadFile<T>(url: string, file: File, field = 'file', extra?: Record<string, string>, params?: Record<string, unknown>) {
  const fd = new FormData();
  fd.append(field, file);
  for (const [k, v] of Object.entries(extra ?? {})) fd.append(k, v);
  const r = await api.post<T>(url, fd, { params });
  return r.data;
}

/** Clave de idempotencia para crear pedidos sin duplicados ante reintentos. */
export function idempotencyKey() {
  return crypto.randomUUID();
}
