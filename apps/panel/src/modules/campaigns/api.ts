import { http } from '@/lib/api';

export type CampaignStatus = 'DRAFT' | 'SCHEDULED' | 'SENDING' | 'SENT' | 'CANCELLED';

export interface Segment {
  tags?: string[];
  lastPurchase?: { minDays?: number; maxDays?: number };
  productIds?: string[];
  locationId?: string;
  zoneId?: string;
  priceListId?: string;
  visitDays?: number[];
}

export interface Campaign {
  id: string;
  channelId: string;
  templateId: string;
  name: string;
  segment: Segment & { productSlug?: string | null };
  variables: Record<string, string>;
  status: CampaignStatus;
  scheduledAt: string | null;
  budgetCap: number;
  estimatedCost: number;
  recipientsCount: number;
  confirmedAt: string | null;
  sentAt: string | null;
  createdAt: string;
}

export interface CampaignPreview {
  recipients: number;
  estimatedCostCOP: number;
  tariffCOP: number;
  monthlyLimit: number;
  monthlyRemaining: number;
  sample: { name: string; phone: string }[];
  recommendation: string;
}

export interface CampaignResults {
  campaign: Campaign;
  sent: number;
  delivered: number;
  read: number;
  failed: number;
  optedOut: number;
  pending: number;
  replies: number;
  clicks: number;
  attributedOrders: number;
  attributedRevenue: number;
  attributionWindowDays: number;
}

export const campaignsApi = {
  list: () => http.get<Campaign[]>('/campaigns', { silent: true }),
  preview: (segment: Segment) => http.post<CampaignPreview>('/campaigns/preview', segment, { silent: true }),
  create: (b: { name: string; channelId: string; templateId: string; segment: Segment; variables: Record<string, string>; productSlug?: string; budgetCap: number; scheduledAt?: string }) =>
    http.post<Campaign & { preview: CampaignPreview }>('/campaigns', b),
  get: (id: string) => http.get<Campaign>(`/campaigns/${id}`),
  results: (id: string) => http.get<CampaignResults>(`/campaigns/${id}/results`),
  confirm: (id: string, acknowledgedCost: number) => http.post(`/campaigns/${id}/confirm`, { confirm: true, acknowledgedCost }),
  cancel: (id: string) => http.post(`/campaigns/${id}/cancel`),
};

export const CAMPAIGN_STATUS: Record<CampaignStatus, { label: string; variant: 'default' | 'primary' | 'success' | 'warning' | 'danger' }> = {
  DRAFT: { label: 'Borrador', variant: 'default' },
  SCHEDULED: { label: 'Programada', variant: 'primary' },
  SENDING: { label: 'Enviando', variant: 'warning' },
  SENT: { label: 'Enviada', variant: 'success' },
  CANCELLED: { label: 'Cancelada', variant: 'danger' },
};
