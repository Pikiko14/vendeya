import { http } from '@/lib/api';

export type ChannelStatus = 'CONNECTED' | 'QR' | 'CONNECTING' | 'DISCONNECTED' | 'PENDING';

export interface Channel {
  id: string;
  type: 'WHATSAPP' | 'WEBCHAT' | 'INSTAGRAM' | 'EMAIL';
  provider: 'BAILEYS' | 'CLOUD' | 'WEB';
  name: string;
  locationId: string | null;
  phoneNumber: string | null;
  externalId: string | null;
  wabaId: string | null;
  status: ChannelStatus;
  riskAcceptedAt: string | null;
  lastError: string | null;
  createdAt: string;
  qr: string | null;
}

export interface WaTemplate {
  id: string;
  channelId: string | null;
  name: string;
  category: 'UTILITY' | 'MARKETING';
  language: string;
  body: string;
  variables: string[];
  status: 'DRAFT' | 'PENDING' | 'APPROVED' | 'REJECTED';
  rejectionReason: string | null;
  createdAt: string;
}

export interface UsageSummary {
  month: string;
  tariffs: { freeServicePerMonth: number; serviceCOP: number; utilityCOP: number; marketingCOP: number };
  channels: {
    id: string;
    name: string;
    provider: string;
    phoneNumber: string | null;
    serviceMessages: number;
    freeServicePerMonth: number;
    freePercentUsed: number;
    templatesUtility: number;
    templatesMarketing: number;
    referralConversations: number;
    estimatedCostCOP: number;
    alert80: boolean;
  }[];
}

export const whatsappApi = {
  channels: () => http.get<Channel[]>('/whatsapp/channels'),
  riskNotice: () => http.get<{ text: string }>('/whatsapp/risk-notice'),
  createBaileys: (b: { name: string; locationId?: string; acceptRisk: boolean }) => http.post<Channel>('/whatsapp/channels/baileys', b),
  connect: (id: string) => http.post<Channel>(`/whatsapp/channels/${id}/connect`),
  disconnect: (id: string, logout = false) => http.post(`/whatsapp/channels/${id}/disconnect`, undefined, { params: { logout: String(logout) } }),
  remove: (id: string) => http.delete(`/whatsapp/channels/${id}`),
  cloudConfig: () => http.get<{ appId: string | null; configId: string | null; mode: string; graphVersion: string }>('/whatsapp/cloud/config'),
  embedded: (b: { code: string; phoneNumberId: string; wabaId: string; phoneNumber?: string; name?: string; locationId?: string }) => http.post<Channel>('/whatsapp/cloud/embedded-signup', b),
  update: (id: string, b: { name?: string; locationId?: string | null }) => http.patch<Channel>(`/whatsapp/channels/${id}`, b),
  manual: (b: { phoneNumberId: string; wabaId: string; accessToken: string; phoneNumber?: string; name?: string; locationId?: string }) => http.post<Channel>('/whatsapp/cloud/manual', b),
  templates: () => http.get<WaTemplate[]>('/whatsapp/templates', { silent: true }),
  createTemplate: (b: { name: string; category: string; language?: string; body: string; channelId?: string }) => http.post<WaTemplate>('/whatsapp/templates', b),
  submitTemplate: (id: string) => http.post<WaTemplate>(`/whatsapp/templates/${id}/submit`),
  syncTemplate: (id: string) => http.post<WaTemplate>(`/whatsapp/templates/${id}/sync`),
  deleteTemplate: (id: string) => http.delete(`/whatsapp/templates/${id}`),
  usage: () => http.get<UsageSummary>('/whatsapp/usage'),
  simulateInbound: (id: string, b: { from: string; name?: string; text: string }) => http.post(`/whatsapp/channels/${id}/simulate-inbound`, b),
};

export const CHANNEL_STATUS: Record<ChannelStatus, { label: string; variant: 'success' | 'warning' | 'danger' | 'default' }> = {
  CONNECTED: { label: 'Conectado', variant: 'success' },
  QR: { label: 'Esperando QR', variant: 'warning' },
  CONNECTING: { label: 'Conectando…', variant: 'warning' },
  DISCONNECTED: { label: 'Desconectado', variant: 'danger' },
  PENDING: { label: 'Pendiente', variant: 'default' },
};

export const PROVIDER_LABELS: Record<Channel['provider'], string> = { BAILEYS: 'WhatsApp (QR)', CLOUD: 'WhatsApp Cloud API', WEB: 'Chat web' };

export const TEMPLATE_STATUS: Record<WaTemplate['status'], { label: string; variant: 'success' | 'warning' | 'danger' | 'default' }> = {
  DRAFT: { label: 'Borrador', variant: 'default' },
  PENDING: { label: 'En revisión de Meta', variant: 'warning' },
  APPROVED: { label: 'Aprobada', variant: 'success' },
  REJECTED: { label: 'Rechazada', variant: 'danger' },
};

/** Variables {{1}}, {{2}}… usadas en el cuerpo de una plantilla. */
export function templateVarCount(body: string) {
  const nums = [...body.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1]));
  return nums.length ? Math.max(...nums) : 0;
}
