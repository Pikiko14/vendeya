import { http } from '@/lib/api';
import type { Paged } from '@/lib/types';

export interface CustomerListItem {
  id: string;
  name: string;
  phone: string;
  neighborhood: string | null;
  tags: string[];
  ordersCount: number;
  totalSpent: number;
  avgTicket: number;
  lastOrderAt: string | null;
  priceListId: string | null;
  marketingOptIn: boolean;
  createdAt: string;
}

export interface Consent {
  id: string;
  type: 'ORDER_DATA' | 'MARKETING';
  granted: boolean;
  source: string;
  text: string;
  createdAt: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  document: string | null;
  addresses: { address: string; neighborhood?: string; label?: string }[];
  neighborhood: string | null;
  priceListId: string | null;
  creditLimit: number;
  visitDays: number[];
  tags: string[];
  notes: string | null;
  locationId: string | null;
  totalSpent: number;
  ordersCount: number;
  avgTicket: number;
  lastOrderAt: string | null;
  createdAt: string;
  orders: { id: string; number: number; status: string; total: number; createdAt: string; channel: string }[];
  consents: Consent[];
  conversations: { id: string; status: string; lastMessageAt: string; channelId: string }[];
}

export interface CustomerInput {
  name?: string;
  phone?: string;
  email?: string;
  document?: string;
  neighborhood?: string;
  priceListId?: string | null;
  creditLimit?: number;
  visitDays?: number[];
  tags?: string[];
  notes?: string;
  locationId?: string | null;
  addresses?: { address: string; neighborhood?: string; label?: string }[];
}

export const customersApi = {
  list: (params: Record<string, unknown>) => http.get<Paged<CustomerListItem>>('/customers', { params }),
  get: (id: string) => http.get<Customer>(`/customers/${id}`),
  create: (body: CustomerInput & { name: string; phone: string }) => http.post<Customer>('/customers', body),
  update: (id: string, body: CustomerInput) => http.patch<Customer>(`/customers/${id}`, body),
  remove: (id: string) => http.delete(`/customers/${id}`),
  consent: (id: string, type: Consent['type'], granted: boolean) => http.post<Consent>(`/customers/${id}/consents`, { type, granted }),
  exportData: (id: string) => http.get<unknown>(`/customers/${id}/data-export`),
  anonymize: (id: string) => http.post<{ ok: boolean }>(`/customers/${id}/anonymize`),
};

/** Estado vigente de cada consentimiento (el historial viene ordenado del más reciente al más antiguo). */
export function currentConsent(consents: Consent[], type: Consent['type']) {
  return consents.find((c) => c.type === type) ?? null;
}

export const CONSENT_SOURCE_LABELS: Record<string, string> = {
  CATALOG: 'Catálogo',
  WHATSAPP: 'WhatsApp',
  PANEL: 'Panel',
  OPT_OUT: 'Solicitud de baja',
  WEBCHAT: 'Chat web',
};
