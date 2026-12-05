import { http } from '@/lib/api';
import { uploadFile } from '@/lib/download';
import type { Paged } from '@/lib/types';

export interface AiStatus {
  allowed: boolean;
  upgradeTo: string | null;
  balance: number;
  provider: string;
  usageLast30Days: { feature: string; calls: number; credits: number }[];
  packs: { code: string; credits: number; priceCOP: number }[];
  /** null si el plan no tiene IA. */
  ownKey: OwnKeyStatus | null;
}

/** Llave propia de Claude: el API nunca devuelve la llave, solo "sk-ant-…XXXX". */
export interface OwnKeyStatus {
  configured: boolean;
  masked: string | null;
  setAt: string | null;
  canManage: boolean;
  month: { calls: number; inputTokens: number; outputTokens: number; cachedTokens: number; costUsd: number };
}

export interface ProductSuggestion {
  name: string;
  brand: string | null;
  category: string | null;
  description: string | null;
  attributes: { name: string; values: string[] }[];
}

export interface AiJob {
  status: 'QUEUED' | 'RUNNING' | 'DONE' | 'FAILED';
  items?: { name: string; price: number; unit: string | null }[];
  error?: string;
}

export interface ReceiptResult {
  result: string;
  extracted: { amount: number | null; date: string | null; reference: string | null; bank: string | null; confidence: number };
  expected: number;
  reason: string;
}

export interface UsageRow {
  id: string;
  feature: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  credits: number;
  success: boolean;
  cacheHit: string | null;
  ownKey?: boolean;
  createdAt: string;
}

export const aiApi = {
  status: () => http.get<AiStatus>('/ai/status'),
  productFromPhoto: (file: File, barcode?: string) =>
    uploadFile<{ suggestion: ProductSuggestion; cached: boolean; note: string }>('/ai/product-from-photo', file, 'file', undefined, barcode ? { barcode } : undefined),
  priceList: (file: File) => uploadFile<{ jobId: string; status: string }>('/ai/price-list', file),
  job: (id: string) => http.get<AiJob>(`/ai/jobs/${id}`),
  orderFromText: (text: string) => http.post<{ items: { productId: string; quantity: number; note: string | null }[]; note: string }>('/ai/order-from-text', { text }),
  receipt: (paymentId: string, hint?: string) => http.post<ReceiptResult>(`/ai/receipts/${paymentId}`, hint ? { hint } : {}),
  marketing: (b: { goal: string; productId?: string; channel: string; tone?: string }) => http.post<{ texts: string[]; note: string }>('/ai/marketing-copy', b),
  usage: (params: Record<string, unknown>) => http.get<Paged<UsageRow>>('/ai/usage', { params }),
  saveOwnKey: (apiKey: string) => http.put<OwnKeyStatus>('/ai/own-key', { apiKey }),
  removeOwnKey: () => http.delete<OwnKeyStatus>('/ai/own-key'),
  purchase: (code: string) => http.post<{ ok: boolean; credits: number; balance: number }>('/ai/credits/purchase', { code }),
};

export const AI_FEATURE_LABELS: Record<string, string> = {
  vision: 'Productos desde foto',
  extraction: 'Extracción (pedidos y listas)',
  bot: 'Bot con IA',
  marketing: 'Textos de marketing',
  receipt: 'Lectura de comprobantes',
};
