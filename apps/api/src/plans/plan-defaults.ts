import type { PlanCode, PlanFeature } from '@vendeya/shared';

export type PlanDefault = {
  code: PlanCode;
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
  features: PlanFeature[];
  sortOrder: number;
};

/** Tabla de planes inicial (sección 11). Vive en la BD y se edita desde el panel de plataforma. */
export const PLAN_DEFAULTS: PlanDefault[] = [
  {
    code: 'FREE',
    name: 'Gratis',
    priceMonthly: 0,
    priceYearly: 0,
    maxLocations: 1,
    maxSkus: 50,
    maxUsers: 1,
    maxPriceLists: 1,
    maxWhatsappNumbers: 0,
    campaignRecipientsMonthly: 0,
    aiCreditsMonthly: 0,
    features: ['watermark'],
    sortOrder: 1,
  },
  {
    code: 'ENTREPRENEUR',
    name: 'Emprendedor',
    priceMonthly: 39_900,
    priceYearly: 39_900 * 10,
    maxLocations: 1,
    maxSkus: 500,
    maxUsers: 15,
    maxPriceLists: 1,
    maxWhatsappNumbers: 1,
    campaignRecipientsMonthly: 0,
    aiCreditsMonthly: 0,
    features: ['bot', 'whatsappBaileys'],
    sortOrder: 2,
  },
  {
    code: 'PRO',
    name: 'Pro',
    priceMonthly: 89_900,
    priceYearly: 89_900 * 10,
    maxLocations: 3,
    maxSkus: 3000,
    maxUsers: 30,
    maxPriceLists: 3,
    maxWhatsappNumbers: 1,
    campaignRecipientsMonthly: 2000,
    aiCreditsMonthly: 0,
    features: ['bot', 'whatsappCloud', 'multiAgent', 'campaigns', 'transfers', 'stockCounts', 'onlinePayments', 'customDomain', 'eInvoicing', 'customCss', 'pos', 'accounting'],
    sortOrder: 3,
  },
  {
    code: 'DISTRIBUTOR',
    name: 'Distribuidor',
    priceMonthly: 229_000,
    priceYearly: 229_000 * 10,
    maxLocations: 10,
    maxSkus: null,
    maxUsers: 100,
    maxPriceLists: null,
    maxWhatsappNumbers: 5,
    campaignRecipientsMonthly: 10_000,
    aiCreditsMonthly: 1000,
    features: [
      'bot',
      'whatsappCloud',
      'multiAgent',
      'sla',
      'campaigns',
      'ai',
      'transfers',
      'stockCounts',
      'onlinePayments',
      'customDomain',
      'offlinePresale',
      'privateCatalog',
      'unlimitedPriceLists',
      'eInvoicing',
      'customCss',
      'pos',
      'accounting',
    ],
    sortOrder: 4,
  },
];

/** Tarifas por defecto (COP) editables en el panel de plataforma. */
export const DEFAULT_PLATFORM_SETTINGS = {
  waTariffs: { marketingCOP: 110, utilityCOP: 25, serviceCOP: 0, freeServicePerMonth: 1000 },
  aiCreditPacks: [
    { code: 'AI_500', credits: 500, priceCOP: 49_000 },
    { code: 'AI_2000', credits: 2000, priceCOP: 169_000 },
  ],
  aiModels: { bot: 'claude-haiku-5-5', extraction: 'claude-haiku-5-5', vision: 'claude-haiku-5-5', marketing: 'claude-sonnet-5-5' },
  aiCreditCost: { bot: 1, extraction: 2, vision: 3, marketing: 3, image: 5 },
};

/**
 * Parámetros tributarios por año (también en las migraciones). Validados contra la fuente oficial (ver
 * docs/contabilidad.md); la plataforma los edita en /platform/fiscal-years. Las bases por fecha de Compras
 * están en WITHHOLDING_PERIODS (shared) y se editan en /platform/withholding-periods/:year.
 */
export const FISCAL_YEAR_DEFAULTS = [
  {
    year: 2025,
    uvt: 49_799,
    retefuenteRateBp: 250,
    retefuenteBaseUvt: 10,
    reteivaRateBp: 1500,
    reteivaBaseUvt: 10,
    source: 'UVT: Resolución DIAN 000193 de 2024. Bases: Decreto 0572 de 2025 desde el 1 jun 2025',
    verified: true,
    notes: 'Bases de la mayor parte del año (1 jun–31 dic 2025: 10 UVT). Del 1 ene al 31 may 2025 rigieron 27 UVT (compras) y 4 UVT (servicios); Compras usa la línea de tiempo por fecha (WITHHOLDING_PERIODS).',
  },
  {
    year: 2026,
    uvt: 52_374,
    retefuenteRateBp: 250,
    retefuenteBaseUvt: 10,
    reteivaRateBp: 1500,
    reteivaBaseUvt: 10,
    source: 'UVT: Resolución DIAN 000238 del 15 dic 2025. Bases: Decreto 0572 de 2025',
    verified: true,
    notes: 'Bases de la mayor parte del año (10 UVT). Del 8 may al 30 jun 2026 el Decreto 0572 estuvo suspendido (Auto Consejo de Estado 7 may 2026; Comunicado DIAN 070): rigieron 27 UVT y 4 UVT. Reactivado desde el 1 jul 2026 según asesores (la DIAN no fija la fecha).',
  },
];
