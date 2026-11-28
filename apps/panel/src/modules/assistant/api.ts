import { http } from '@/lib/api';

export interface BotSettings {
  enabled?: boolean;
  name?: string;
  tone?: 'cercano' | 'formal';
  greeting?: string;
  offHoursMessage?: string;
  orderConfirmation?: string;
  botHours?: { from: number; to: number } | null;
  handoffKeywords?: string[];
  aiEnabled?: boolean;
}

export interface Faq {
  id: string;
  question: string;
  variants: string[];
  answer: string;
  active: boolean;
}

export interface Synonym {
  id: string;
  term: string;
  synonyms: string[];
}

export interface SimReply {
  text: string;
  actions?: { id: string; title: string; description?: string }[];
  handoff?: boolean;
}

export interface SimResult {
  conversationId: string;
  replies: SimReply[];
  state: string;
  cart: { variantId: string; saleUnitId?: string; quantity: number; label: string }[];
}

export const assistantApi = {
  settings: () => http.get<BotSettings>('/assistant/settings'),
  setSettings: (b: BotSettings) => http.put<BotSettings>('/assistant/settings', b),
  faqs: () => http.get<Faq[]>('/assistant/faqs'),
  createFaq: (b: Omit<Faq, 'id'>) => http.post<Faq>('/assistant/faqs', b),
  updateFaq: (id: string, b: Omit<Faq, 'id'>) => http.patch<Faq>(`/assistant/faqs/${id}`, b),
  deleteFaq: (id: string) => http.delete(`/assistant/faqs/${id}`),
  synonyms: () => http.get<Synonym[]>('/assistant/synonyms'),
  createSynonym: (b: { term: string; synonyms: string[] }) => http.post<Synonym>('/assistant/synonyms', b),
  deleteSynonym: (id: string) => http.delete(`/assistant/synonyms/${id}`),
  simulate: (b: { text: string; reset?: boolean; phone?: string; name?: string; channel?: 'WHATSAPP' | 'WEBCHAT' }) => http.post<SimResult>('/assistant/simulate', b),
};

export const STATE_LABELS: Record<string, string> = {
  IDLE: 'Inicio',
  BROWSE_CATEGORIES: 'Viendo categorías',
  BROWSE_PRODUCTS: 'Viendo productos',
  PICK_VARIANT: 'Eligiendo variante',
  ASK_QTY: 'Preguntando cantidad',
};
