import { PUBLIC_DOMAIN } from './domain';
import type { PlanCode, PlanFeature } from '@vendeya/shared';

/** Resumen comercial de planes (los límites reales vienen del backend en /auth/me). */
export const PLAN_CATALOG: { code: PlanCode; name: string; price: number; highlights: string[] }[] = [
  { code: 'FREE', name: 'Gratis', price: 0, highlights: ['1 sede, 50 productos', '1 usuario', 'Link de WhatsApp (wa.me)', 'Marca de agua VendeYa'] },
  { code: 'ENTREPRENEUR', name: 'Emprendedor', price: 39_900, highlights: ['1 sede, 500 productos', '2 usuarios', 'WhatsApp por QR', 'Asistente de ventas básico'] },
  {
    code: 'PRO',
    name: 'Pro',
    price: 89_900,
    highlights: ['3 sedes, 3.000 productos', '5 usuarios', 'WhatsApp Cloud API oficial', 'Campañas, pagos en línea y dominio propio',
      'Facturación electrónica DIAN', 'Punto de venta (POS) con arqueo', 'Contabilidad automática', 'Traslados y conteos'],
  },
  {
    code: 'DISTRIBUTOR',
    name: 'Distribuidor',
    price: 229_000,
    highlights: ['10 sedes, productos ilimitados', '15 usuarios', 'IA avanzada con 1.000 créditos', 'Preventa sin conexión y catálogo B2B', 'Chat multi-agente con SLA'],
  },
];

/** Plan mínimo que incluye cada función (para el mensaje "Mejora a …"). */
export const FEATURE_MIN_PLAN: Partial<Record<PlanFeature, PlanCode>> = {
  bot: 'ENTREPRENEUR',
  whatsappBaileys: 'ENTREPRENEUR',
  whatsappCloud: 'PRO',
  multiAgent: 'PRO',
  campaigns: 'PRO',
  transfers: 'PRO',
  stockCounts: 'PRO',
  onlinePayments: 'PRO',
  customDomain: 'PRO',
  sla: 'DISTRIBUTOR',
  ai: 'DISTRIBUTOR',
  offlinePresale: 'DISTRIBUTOR',
  privateCatalog: 'DISTRIBUTOR',
  unlimitedPriceLists: 'DISTRIBUTOR',
  eInvoicing: 'PRO',
  customCss: 'PRO',
  pos: 'PRO',
  accounting: 'PRO',
};

export const FEATURE_LABELS: Partial<Record<PlanFeature, string>> = {
  bot: 'Asistente de ventas',
  whatsappBaileys: 'WhatsApp por QR',
  whatsappCloud: 'WhatsApp Cloud API',
  multiAgent: 'Chat multi-agente',
  campaigns: 'Campañas de WhatsApp',
  transfers: 'Traslados entre sedes',
  stockCounts: 'Conteos de inventario',
  onlinePayments: 'Pagos en línea',
  customDomain: 'Dominio propio',
  sla: 'SLA de atención',
  ai: 'Inteligencia artificial',
  offlinePresale: 'Preventa sin conexión',
  privateCatalog: 'Catálogo privado por cliente',
  unlimitedPriceLists: 'Listas de precios ilimitadas',
  eInvoicing: 'Facturación electrónica DIAN',
  customCss: 'CSS personalizado de la tienda',
  pos: 'Punto de venta (POS)',
  accounting: 'Contabilidad',
};

export const SALES_EMAIL = `ventas@${PUBLIC_DOMAIN}`;
