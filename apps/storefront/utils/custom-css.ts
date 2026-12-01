import { sanitizeStoreCss } from '@vendeya/shared';

/**
 * CSS personalizado de la tienda (Pro/Distribuidor). Defensa en profundidad: aunque el API ya lo
 * entrega saneado y con alcance `.vy-store`, el catálogo lo VUELVE a sanear con el mismo
 * `sanitizeStoreCss` antes de inyectarlo (en el servidor para lo publicado y en el cliente para el
 * borrador de la vista previa). Si falla, no se inyecta nada. Se inserta como textContent de un
 * <style> con useHead (nunca v-html).
 * Este módulo (y el parser css-tree que arrastra) se carga SOLO con import() dinámico: en el
 * servidor y en la vista previa; el catálogo público no lo descarga en el navegador.
 */

export interface CustomCssResult {
  css: string;
  /** Primer error (para avisar al editor en la vista previa), o null. */
  error: string | null;
}

export function resolveCustomCss(source: unknown, assetsOrigin: unknown): CustomCssResult {
  if (typeof source !== 'string' || !source.trim()) return { css: '', error: null };
  let r: ReturnType<typeof sanitizeStoreCss>;
  try {
    r = sanitizeStoreCss(source, { assetsOrigin: typeof assetsOrigin === 'string' && assetsOrigin ? assetsOrigin : null });
  } catch {
    return { css: '', error: 'CSS personalizado inválido' };
  }
  if (!r.ok || !r.css) {
    const first = r.errors[0];
    return { css: '', error: first ? `CSS personalizado (línea ${first.line}): ${first.message}`.slice(0, 300) : r.ok ? null : 'CSS personalizado inválido' };
  }
  return { css: r.css, error: null };
}
