import type { PlanCode, PlanFeature } from '@vendeya/shared';
import { http } from '@/lib/api';
import type { EffectivePlan } from '@/lib/types';

export interface PublicPlan {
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
}

export interface Invoice {
  id: string;
  concept: string;
  amount: number;
  status: 'PENDING' | 'PAID' | 'FAILED';
  gatewayRef: string | null;
  createdAt: string;
  paidAt: string | null;
}

export interface SubscriptionInfo {
  subscription: { id: string; status: string; billingCycle: 'MONTHLY' | 'YEARLY'; currentPeriodEnd: string; plan: PublicPlan; invoices: Invoice[] };
  effective: EffectivePlan;
  usage: { locations: number; skus: number; users: number };
}

export interface Checkout {
  invoiceId?: string;
  reference?: string;
  amount?: number;
  checkoutUrl?: string;
  mode?: string;
  ok?: boolean;
  plan?: string;
}

export const billingApi = {
  plans: () => http.get<PublicPlan[]>('/billing/plans'),
  subscription: () => http.get<SubscriptionInfo>('/billing/subscription'),
  checkout: (planCode: PlanCode, cycle: 'MONTHLY' | 'YEARLY') => http.post<Checkout>('/billing/checkout', { planCode, cycle }),
  verifyPayment: (id: string) => http.get<{ status: string; reference: string; applied: boolean }>('/billing/verify', { params: { id } }),
  simulatePayment: (reference: string) => http.post<{ ok: boolean; plan?: string; duplicate?: boolean }>('/billing/simulate-payment', { reference }),
};

/** El concepto interno es "Etiqueta|planId|ciclo": se muestra solo la etiqueta. */
export const invoiceLabel = (concept: string) => concept.split('|')[0] || concept;
