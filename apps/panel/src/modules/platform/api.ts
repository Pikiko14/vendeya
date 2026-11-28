import type { PlanCode, PlanFeature } from '@vendeya/shared';
import { http } from '@/lib/api';
import type { Paged } from '@/lib/types';

export interface PlatformMetrics {
  merchants: number;
  byPlan: { code: PlanCode; name: string; count: number }[];
  mrrCOP: number;
  ordersLast30Days: number;
  gmvLast30DaysCOP: number;
  messagesLast30Days: number;
  ai: { calls: number; costUsd: number; credits: number };
  whatsapp: { estimatedCostCOP: number | null; serviceMessages: number | null; templatesMarketing: number | null; templatesUtility: number | null };
  recentAlerts: Alert[];
}

export interface Alert {
  id: string;
  merchantId: string | null;
  type: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | string;
  details: Record<string, unknown> | null;
  createdAt: string;
}

export interface PlatformMerchant {
  id: string;
  name: string;
  slug: string;
  status: 'ACTIVE' | 'SUSPENDED';
  businessType: string;
  city: string | null;
  createdAt: string;
  subscription: { status: string; billingCycle: string; currentPeriodEnd: string; plan: { code: PlanCode; name: string } } | null;
}

export interface PlatformPlan {
  id: string;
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
  active: boolean;
  sortOrder: number;
}

export type SettingKey = 'waTariffs' | 'aiCreditPacks' | 'aiModels' | 'aiCreditCost';

export interface Costs {
  month: string;
  ai: { merchant: string; calls: number; costUsd: number; credits: number | null; tokens: number }[];
  whatsapp: { merchant: string; estimatedCostCOP: number | null; serviceMessages: number | null; templatesMarketing: number | null }[];
}

export const platformApi = {
  metrics: () => http.get<PlatformMetrics>('/platform/metrics'),
  merchants: (params: Record<string, unknown>) => http.get<Paged<PlatformMerchant>>('/platform/merchants', { params }),
  setStatus: (id: string, status: 'ACTIVE' | 'SUSPENDED', reason?: string) => http.patch(`/platform/merchants/${id}/status`, { status, reason }),
  setPlan: (id: string, planCode: PlanCode, months: number) => http.put(`/platform/merchants/${id}/plan`, { planCode, months }),
  plans: () => http.get<PlatformPlan[]>('/platform/plans'),
  editPlan: (code: string, b: Partial<PlatformPlan>) => http.patch<PlatformPlan>(`/platform/plans/${code}`, b),
  setting: <T>(key: SettingKey) => http.get<T | null>(`/platform/settings/${key}`),
  setSetting: <T>(key: SettingKey, value: T) => http.put<T>(`/platform/settings/${key}`, { value }),
  alerts: (params: Record<string, unknown>) => http.get<Alert[]>('/platform/alerts', { params }),
  costs: () => http.get<Costs>('/platform/costs'),
};

export const ALERT_LABELS: Record<string, string> = {
  'auth.login_failures': 'Muchos intentos fallidos de inicio de sesión',
  'orders.captcha_failed': 'Captcha fallido en pedidos públicos',
  'inventory.large_adjustment': 'Ajuste de inventario grande',
  'whatsapp.free_tier_80': 'WhatsApp: 80% del cupo gratis',
};
