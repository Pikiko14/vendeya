/**
 * Página promocional (raíz del dominio público): planes leídos del API y textos derivados.
 * Funciones puras para poder probarlas sin Nuxt.
 */

/** Forma de GET /api/billing/plans (BillingService.publicPlans). */
export interface PublicPlan {
  code: string;
  name: string;
  priceMonthly: number;
  priceYearly: number;
  maxLocations: number;
  maxSkus: number | null;
  maxUsers: number;
  maxPriceLists: number | null;
  maxWhatsappNumbers: number;
  campaignRecipientsMonthly: number;
  aiCreditsMonthly: number;
  features: string[];
}

export interface LandingData {
  plans: PublicPlan[];
  /** La tienda de ejemplo existe y es pública (si no, el botón lleva a "Cómo funciona"). */
  demoStore: string | null;
}

/** Nombre sencillo de cada función de plan (las técnicas o internas no se muestran). */
export const FEATURE_TEXT: Record<string, string> = {
  bot: 'Asistente de ventas que responde por WhatsApp',
  whatsappBaileys: 'Tu WhatsApp conectado con código QR',
  whatsappCloud: 'WhatsApp oficial de Meta (Cloud API)',
  multiAgent: 'Varias personas atendiendo el mismo chat',
  campaigns: 'Campañas de WhatsApp a tus clientes',
  transfers: 'Traslados de mercancía entre sedes',
  stockCounts: 'Conteos de inventario',
  onlinePayments: 'Pagos en línea con Wompi',
  customDomain: 'Tu propio dominio (tutienda.com)',
  sla: 'Tiempos de respuesta medidos en el chat',
  ai: 'Inteligencia artificial (créditos incluidos)',
  offlinePresale: 'Preventa en ruta sin internet',
  privateCatalog: 'Catálogo privado por cliente',
  unlimitedPriceLists: 'Listas de precios ilimitadas',
  eInvoicing: 'Facturación electrónica DIAN',
  customCss: 'Diseño avanzado con CSS',
  pos: 'Punto de venta (POS), también sin internet',
  accounting: 'Contabilidad automática',
};

/** Orden en que se muestran las funciones (lo más vendedor primero). */
const FEATURE_ORDER = [
  'pos',
  'eInvoicing',
  'accounting',
  'bot',
  'whatsappCloud',
  'whatsappBaileys',
  'onlinePayments',
  'campaigns',
  'multiAgent',
  'customDomain',
  'transfers',
  'stockCounts',
  'ai',
  'offlinePresale',
  'privateCatalog',
  'unlimitedPriceLists',
  'sla',
  'customCss',
];

const nf = new Intl.NumberFormat('es-CO');

/** $ 39.900 (pesos, sin decimales). */
export function cop(n: number): string {
  return `$${nf.format(Math.round(n))}`;
}

/** Límites del plan en palabras ("Hasta 500 productos", "Productos ilimitados"…). */
export function planLimits(p: PublicPlan): string[] {
  const out: string[] = [];
  out.push(p.maxSkus == null ? 'Productos ilimitados' : `Hasta ${nf.format(p.maxSkus)} productos`);
  out.push(p.maxLocations === 1 ? '1 sede' : `Hasta ${p.maxLocations} sedes`);
  out.push(p.maxUsers === 1 ? '1 usuario' : `Hasta ${p.maxUsers} usuarios`);
  if (p.maxWhatsappNumbers > 0) out.push(p.maxWhatsappNumbers === 1 ? '1 número de WhatsApp' : `${p.maxWhatsappNumbers} números de WhatsApp`);
  if (p.campaignRecipientsMonthly > 0) out.push(`${nf.format(p.campaignRecipientsMonthly)} mensajes de campaña al mes`);
  if (p.aiCreditsMonthly > 0) out.push(`${nf.format(p.aiCreditsMonthly)} créditos de IA al mes`);
  return out;
}

/** Funciones del plan en lenguaje sencillo, ordenadas. Ignora códigos desconocidos o internos. */
export function planFeatures(p: PublicPlan): string[] {
  const set = new Set(p.features);
  // Con WhatsApp oficial no hace falta mostrar también el de QR.
  if (set.has('whatsappCloud')) set.delete('whatsappBaileys');
  return FEATURE_ORDER.filter((f) => set.has(f)).map((f) => FEATURE_TEXT[f]!);
}

/** Lo que traen todos los planes (base del producto). */
export const BASE_INCLUDED = ['Catálogo en línea con tu marca', 'Pedidos que llegan a tu WhatsApp', 'Inventario y clientes'];

/** Meses que se ahorran pagando el año (p. ej. 2 cuando el año cuesta 10 meses). 0 si no hay ahorro. */
export function yearlySavingsMonths(p: PublicPlan): number {
  if (p.priceMonthly <= 0 || p.priceYearly <= 0) return 0;
  const saved = p.priceMonthly * 12 - p.priceYearly;
  if (saved <= 0) return 0;
  return Math.floor(saved / p.priceMonthly + 0.05);
}

/** Precio que se muestra: mensual, o el anual dividido en 12 (redondeado al peso). */
export function displayPrice(p: PublicPlan, cycle: 'monthly' | 'yearly'): { main: number; note: string } {
  if (p.priceMonthly <= 0) return { main: 0, note: 'Para siempre' };
  if (cycle === 'yearly' && p.priceYearly > 0) return { main: Math.round(p.priceYearly / 12), note: `al mes · ${cop(p.priceYearly)} al año` };
  return { main: p.priceMonthly, note: 'al mes' };
}

/** El plan que se resalta: el primero con punto de venta (el más completo para un comercio). */
export function highlightedPlan(plans: PublicPlan[]): string | null {
  return plans.find((p) => p.features.includes('pos'))?.code ?? null;
}

/** Valida y normaliza la respuesta del API (nunca confía en la forma). */
export function sanitizePlans(raw: unknown): PublicPlan[] {
  if (!Array.isArray(raw)) return [];
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);
  return raw
    .filter((p): p is Record<string, unknown> => !!p && typeof p === 'object' && typeof (p as { code?: unknown }).code === 'string' && typeof (p as { name?: unknown }).name === 'string')
    .slice(0, 8)
    .map((p) => ({
      code: String(p.code).slice(0, 40),
      name: String(p.name).slice(0, 60),
      priceMonthly: num(p.priceMonthly),
      priceYearly: num(p.priceYearly),
      maxLocations: Math.max(1, num(p.maxLocations)),
      maxSkus: p.maxSkus == null ? null : num(p.maxSkus),
      maxUsers: Math.max(1, num(p.maxUsers)),
      maxPriceLists: p.maxPriceLists == null ? null : num(p.maxPriceLists),
      maxWhatsappNumbers: num(p.maxWhatsappNumbers),
      campaignRecipientsMonthly: num(p.campaignRecipientsMonthly),
      aiCreditsMonthly: num(p.aiCreditsMonthly),
      features: Array.isArray(p.features) ? p.features.filter((f): f is string => typeof f === 'string') : [],
    }));
}

/** Origen del panel (registro e ingreso): primero de NUXT_PUBLIC_PANEL_ORIGINS o el propio sitio. */
export function panelOrigin(panelOrigins: string, siteUrl: string): string {
  for (const raw of panelOrigins.split(',')) {
    try {
      const u = new URL(raw.trim());
      if (u.protocol === 'https:' || u.protocol === 'http:') return u.origin;
    } catch {
      /* siguiente */
    }
  }
  try {
    return new URL(siteUrl).origin;
  } catch {
    return '';
  }
}

/** Dominio de marca para el correo de contacto (sin www). */
export function contactEmail(siteUrl: string): string {
  try {
    const host = new URL(siteUrl).hostname.replace(/^www\./, '');
    return /^[a-z0-9.-]+\.[a-z]{2,}$/.test(host) ? `ventas@${host}` : 'ventas@vendeya.co';
  } catch {
    return 'ventas@vendeya.co';
  }
}
