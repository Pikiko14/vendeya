import { sanitizeStoreCss, type SanitizeCssResult } from '@vendeya/shared';

/**
 * Validación del CSS personalizado en el navegador (misma función que el API y el catálogo).
 * Se carga con `import()` solo cuando hay CSS, para no sumar el parser (css-tree) al resto del panel.
 */
export function checkCss(source: string, assetsOrigin: string | null): SanitizeCssResult {
  return sanitizeStoreCss(source, { assetsOrigin });
}
