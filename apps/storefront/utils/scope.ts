/**
 * Clase de alcance del CSS personalizado. Es el mismo valor que STORE_SCOPE_CLASS de
 * @vendeya/shared (lo comprueba tests/banner.test.ts), pero se declara aquí para no arrastrar al
 * navegador el módulo del saneador (css-tree, ~200 KB) solo por una constante.
 */
export const STORE_SCOPE = 'vy-store';
