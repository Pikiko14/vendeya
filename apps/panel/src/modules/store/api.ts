import type { StoreSection, ThemeTokens } from '@vendeya/shared';
import { http } from '@/lib/api';
import { uploadFile } from '@/lib/download';

export type EditableSection = StoreSection & { mediaUrl?: string | null };

export interface DomainStatus {
  domain: string | null;
  verified: boolean;
  instructions: { txt: { name: string; value: string }; cname: { name: string; value: string } } | null;
  defaultUrls: string[];
  checked?: boolean;
}

export const storeApi = {
  theme: () => http.get<{ tokens: ThemeTokens }>('/store/theme'),
  setTheme: (tokens: ThemeTokens) => http.put<{ tokens: ThemeTokens }>('/store/theme', tokens),
  page: () => http.get<{ sections: EditableSection[] }>('/store/page'),
  setPage: (sections: StoreSection[]) => http.put<{ sections: EditableSection[] }>('/store/page', { sections }),
  media: (file: File) => uploadFile<{ key: string; url: string; blurDataUrl?: string }>('/store/media', file),
  logo: (file: File) => uploadFile<{ key: string; url: string }>('/store/logo', file),
  domain: () => http.get<DomainStatus>('/store/domain', { silent: true }),
  setDomain: (domain: string | null) => http.put<DomainStatus>('/store/domain', { domain }),
  verifyDomain: () => http.post<DomainStatus>('/store/domain/verify'),
};

export const STOREFRONT_URL = (import.meta.env.VITE_STOREFRONT_URL as string | undefined) ?? 'http://localhost:3001';

export const TEMPLATE_INFO = {
  boutique: { label: 'Boutique', description: 'Moda: imágenes grandes y estilo editorial' },
  grid: { label: 'Grid', description: 'Muchos productos en cuadrícula' },
  wholesale: { label: 'Mayorista', description: 'Lista compacta con cantidades rápidas' },
  menu: { label: 'Menú', description: 'Restaurantes: por categorías con horario' },
} as const;

export const SECTION_LABELS: Record<StoreSection['type'], string> = {
  hero: 'Portada (banner)',
  featured: 'Destacados',
  categories: 'Categorías',
  offers: 'Ofertas con cuenta regresiva',
  bestsellers: 'Más vendidos',
  testimonials: 'Testimonios',
  info: 'Información (horarios, zonas, pagos)',
  faq: 'Preguntas frecuentes',
  products: 'Todos los productos',
};

/** Carga una tipografía de la lista curada desde Google Fonts (solo nombres de la lista blanca). */
const loaded = new Set<string>();
export function loadFont(name: string) {
  if (loaded.has(name) || !/^[A-Za-z ]{2,40}$/.test(name)) return;
  loaded.add(name);
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(name).replace(/%20/g, '+')}:wght@400;600;700&display=swap`;
  document.head.appendChild(link);
}
