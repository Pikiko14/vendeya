/**
 * Dominio público de la plataforma (donde viven las tiendas: DOMINIO/t/{slug} y {slug}.DOMINIO).
 * El panel se sirve en app.DOMINIO, así que se deriva del host actual. VITE_PUBLIC_DOMAIN lo fija
 * a mano; en localhost o una IP (desarrollo) se usa el dominio de referencia.
 */
function derive(): string {
  const fixed = import.meta.env.VITE_PUBLIC_DOMAIN as string | undefined;
  if (fixed) return fixed;
  const host = typeof window !== 'undefined' ? window.location.hostname : '';
  if (!host || host === 'localhost' || /^[\d.]+$/.test(host) || host.includes(':')) return 'vendeya.co';
  return host.replace(/^app\./, '');
}

export const PUBLIC_DOMAIN = derive();
