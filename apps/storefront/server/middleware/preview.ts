/**
 * Páginas en vista previa del editor (`?vy_preview=1`): nunca en caché compartida ni indexadas.
 * (El borrador no viaja en la petición: lo envía el panel por postMessage al navegador.)
 */
export default defineEventHandler((event) => {
  if (getQuery(event).vy_preview === undefined) return;
  setResponseHeaders(event, { 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow' });
});
