import {
  DEFAULT_SECTIONS,
  findTemplate,
  SECTION_VARIANTS,
  SERIF_FONTS,
  STORE_TEMPLATES,
  TEMPLATE_CATEGORIES,
  THEME_FONTS,
  themeTokensSchema,
  type BenefitIcon,
  type SectionBackground,
  type SectionType,
  type StoreSection,
  type StoreTemplate,
  type TemplateCategory,
  type ThemeTokens,
} from '@vendeya/shared';
import { http } from '@/lib/api';
import { uploadFile } from '@/lib/download';

type SectionItem = NonNullable<StoreSection['items']>[number];
/** Elemento editable: el API devuelve `mediaUrl` firmado (solo para la vista previa). */
export type EditableItem = SectionItem & { mediaUrl?: string | null };
export type EditableSection = Omit<StoreSection, 'items'> & { mediaUrl?: string | null; items?: EditableItem[] };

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
  /** Información pública de la tienda (incluye `logoUrl` firmado). */
  publicInfo: (slug: string) => http.get<{ logoUrl: string | null; name: string }>(`/public/stores/${encodeURIComponent(slug)}`, { silent: true }),
  domain: () => http.get<DomainStatus>('/store/domain', { silent: true }),
  setDomain: (domain: string | null) => http.put<DomainStatus>('/store/domain', { domain }),
  verifyDomain: () => http.post<DomainStatus>('/store/domain/verify'),
};

/**
 * URL base del catálogo público. Por defecto, el mismo origen del panel: Caddy sirve /t/* desde el
 * storefront tanto en Docker (localhost:8088) como en el VPS. Solo el desarrollo con `vite dev`
 * necesita VITE_STOREFRONT_URL (p. ej. http://localhost:3001).
 */
export const STOREFRONT_URL =
  (import.meta.env.VITE_STOREFRONT_URL as string | undefined) || window.location.origin;

/** Familias de distribución de productos (control avanzado). */
export const TEMPLATE_INFO = {
  boutique: { label: 'Boutique', description: 'Imágenes grandes y estilo editorial' },
  grid: { label: 'Cuadrícula', description: 'Muchos productos en cuadrícula' },
  wholesale: { label: 'Mayorista', description: 'Lista compacta con cantidades rápidas' },
  menu: { label: 'Menú', description: 'Por categorías, ideal para restaurantes' },
} as const;

export const SECTION_LABELS: Record<SectionType, string> = {
  hero: 'Portada (banner principal)',
  announcement: 'Barra de anuncio',
  featured: 'Destacados',
  categories: 'Categorías',
  offers: 'Ofertas con cuenta regresiva',
  bestsellers: 'Más vendidos',
  banner: 'Banner promocional',
  benefits: 'Beneficios',
  gallery: 'Galería de fotos',
  brands: 'Marcas',
  testimonials: 'Testimonios',
  whatsapp: 'Llamado a WhatsApp',
  info: 'Información (horarios, zonas, pagos)',
  faq: 'Preguntas frecuentes',
  products: 'Todos los productos',
};

/** Tipos de sección que se pueden agregar más de una vez. */
export const REPEATABLE_SECTIONS: readonly SectionType[] = ['featured', 'banner', 'benefits', 'gallery', 'testimonials', 'faq'];
export const MAX_SECTIONS = 20;
export const MAX_ITEMS = 12;

export const VARIANT_LABELS: Record<string, string> = {
  gradient: 'Degradado',
  image: 'Imagen',
  split: 'Dividida',
  minimal: 'Minimal',
  centered: 'Centrada',
  editorial: 'Editorial',
  bar: 'Barra',
  accent: 'Acento',
  grid: 'Cuadrícula',
  carousel: 'Carrusel',
  showcase: 'Vitrina',
  chips: 'Chips',
  cards: 'Tarjetas',
  circles: 'Círculos',
  tiles: 'Mosaicos',
  reverse: 'Invertida',
  full: 'Ancho completo',
  card: 'Tarjeta',
  icons: 'Íconos',
  strip: 'Franja',
  mosaic: 'Mosaico',
  row: 'Fila',
  quote: 'Cita',
  columns: 'Columnas',
  compact: 'Compacta',
  accordion: 'Acordeón',
  default: 'Predeterminada',
};

export const BACKGROUND_LABELS: Record<SectionBackground, string> = {
  default: 'Fondo de la tienda',
  surface: 'Superficie',
  soft: 'Suave',
  primary: 'Color principal',
  accent: 'Color de acento',
  dark: 'Oscuro',
};

export const BENEFIT_ICON_LABELS: Record<BenefitIcon, string> = {
  truck: 'Envío',
  shield: 'Seguridad',
  card: 'Tarjeta',
  clock: 'Tiempo',
  gift: 'Regalo',
  star: 'Estrella',
  leaf: 'Natural',
  chat: 'Chat',
  store: 'Tienda',
  tag: 'Precio',
  heart: 'Corazón',
  sparkles: 'Brillo',
  cash: 'Efectivo',
  box: 'Caja',
};

export const MODE_LABELS = { light: 'Claro', dark: 'Oscuro', auto: 'Automático' } as const;
export const DENSITY_LABELS = { compact: 'Compacta', comfortable: 'Cómoda', spacious: 'Amplia' } as const;
export const CARD_LABELS = { minimal: 'Minimal', shadow: 'Con sombra', border: 'Con borde', 'full-image': 'Imagen completa' } as const;
export const HEADER_LABELS = { classic: 'Clásico', centered: 'Centrado', bold: 'Destacado', minimal: 'Minimal', split: 'Dividido' } as const;
export const BUTTON_LABELS = { rounded: 'Redondeado', pill: 'Píldora', square: 'Recto', outline: 'Contorno' } as const;
export const PATTERN_LABELS = { none: 'Ninguno', dots: 'Puntos', grid: 'Cuadrícula', waves: 'Ondas', diagonal: 'Diagonal', circles: 'Círculos' } as const;
export const HEADING_CASE_LABELS = { normal: 'Normal', upper: 'MAYÚSCULAS' } as const;
export const IMAGE_RATIO_LABELS = { auto: 'Automática', square: 'Cuadrada', portrait: 'Vertical', landscape: 'Horizontal' } as const;
export const GRID_COLUMN_LABELS = { auto: 'Auto', '2': '2', '3': '3', '4': '4', '5': '5' } as const;

/** Combinaciones de color sugeridas (un clic). */
export const SUGGESTED_PALETTES: { name: string; primary: string; accent: string; background: string }[] = [
  { name: 'Índigo', primary: '#4f46e5', accent: '#f59e0b', background: '#ffffff' },
  { name: 'Esmeralda', primary: '#047857', accent: '#facc15', background: '#f7fdf9' },
  { name: 'Terracota', primary: '#b4532a', accent: '#2f6f62', background: '#fdf8f3' },
  { name: 'Carbón', primary: '#111111', accent: '#c8a97e', background: '#faf8f5' },
  { name: 'Coral', primary: '#e11d48', accent: '#8b5cf6', background: '#fff7f5' },
  { name: 'Océano', primary: '#0369a1', accent: '#f97316', background: '#f5fafd' },
  { name: 'Lavanda', primary: '#7c3aed', accent: '#ec4899', background: '#faf7ff' },
  { name: 'Café', primary: '#6f4e37', accent: '#d4a373', background: '#fbf7f2' },
];

/** Texto inicial de una sección nueva. */
function defaultsFor(type: SectionType): Partial<EditableSection> {
  switch (type) {
    case 'announcement':
      return { title: 'Envíos a todo el país', background: 'primary' };
    case 'banner':
      return { title: 'Nueva temporada', subtitle: 'Descubre lo último que llegó a la tienda.', ctaLabel: 'Ver más', background: 'soft' };
    case 'benefits':
      return {
        items: [
          { icon: 'truck', title: 'Domicilios', body: 'Recibe en tu casa u oficina' },
          { icon: 'card', title: 'Paga como prefieras', body: 'Transferencia, tarjeta o efectivo' },
          { icon: 'chat', title: 'Atención por WhatsApp', body: 'Resolvemos tus dudas' },
        ],
      };
    case 'gallery':
      return { title: 'Galería', items: [] };
    case 'brands':
      return { title: 'Marcas que manejamos', items: [] };
    case 'whatsapp':
      return { title: '¿Tienes dudas?', subtitle: 'Escríbenos y te ayudamos con tu pedido.', ctaLabel: 'Escríbenos', background: 'primary' };
    default:
      return { title: SECTION_LABELS[type].split(' (')[0] };
  }
}

/** Crea una sección nueva con un id único. */
export function newSection(type: SectionType, existing: { id: string }[]): EditableSection {
  let n = 1;
  const id = () => (n === 1 ? type : `${type}-${n}`);
  while (existing.some((s) => s.id === id())) n++;
  return { id: id(), type, enabled: true, ...defaultsFor(type) };
}

/** Tipos que se pueden agregar ahora (los repetibles siempre; el resto si no existe). */
export function addableTypes(sections: { type: SectionType }[]): SectionType[] {
  return (Object.keys(SECTION_LABELS) as SectionType[]).filter((t) => REPEATABLE_SECTIONS.includes(t) || !sections.some((s) => s.type === t));
}

/** Datos limpios para el API: sin campos de vista previa (`mediaUrl`) ni vacíos. */
export function cleanSections(sections: EditableSection[]): StoreSection[] {
  return sections.map((s) => {
    const out: StoreSection = { id: s.id, type: s.type, enabled: s.enabled };
    if (s.variant && (SECTION_VARIANTS[s.type] as readonly string[]).includes(s.variant)) out.variant = s.variant;
    if (s.background && s.background !== 'default') out.background = s.background;
    if (s.title?.trim()) out.title = s.title.trim();
    if (s.subtitle?.trim()) out.subtitle = s.subtitle.trim();
    if (s.ctaLabel?.trim()) out.ctaLabel = s.ctaLabel.trim();
    if (s.mediaKey) out.mediaKey = s.mediaKey;
    if (s.endsAt) out.endsAt = new Date(s.endsAt).toISOString();
    const items = (s.items ?? [])
      .filter((i) => i.title?.trim() || i.mediaKey)
      .slice(0, MAX_ITEMS)
      .map((i) => {
        const it: SectionItem = { title: (i.title ?? '').trim() };
        if (i.body?.trim()) it.body = i.body.trim();
        if (i.author?.trim()) it.author = i.author.trim();
        if (i.icon) it.icon = i.icon;
        if (i.mediaKey) it.mediaKey = i.mediaKey;
        return it;
      });
    if (items.length) out.items = items;
    return out;
  });
}

/** Filtra el catálogo de plantillas por categoría y texto (nombre, descripción o categoría). */
export function filterTemplates(list: StoreTemplate[], opts: { category?: TemplateCategory | 'all' | null; q?: string }): StoreTemplate[] {
  const norm = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase();
  const q = norm(opts.q?.trim() ?? '');
  return list.filter(
    (t) =>
      (!opts.category || opts.category === 'all' || t.category === opts.category) &&
      (!q || norm(t.name).includes(q) || norm(t.description).includes(q) || norm(TEMPLATE_CATEGORIES[t.category]).includes(q)),
  );
}

/** Categorías con al menos una plantilla, con su conteo. */
export function templateCategoryCounts(list: StoreTemplate[] = STORE_TEMPLATES) {
  return (Object.keys(TEMPLATE_CATEGORIES) as TemplateCategory[])
    .map((c) => ({ value: c, label: TEMPLATE_CATEGORIES[c], count: list.filter((t) => t.category === c).length }))
    .filter((c) => c.count > 0);
}

/** ¿El comercio cambió los colores respecto a su plantilla (o a los predeterminados)? */
export function colorsCustomized(tokens: ThemeTokens): boolean {
  const base = (tokens.preset && findTemplate(tokens.preset)?.tokens) || themeTokensSchema.parse({});
  return (['primary', 'accent', 'background'] as const).some((k) => tokens[k].toLowerCase() !== base[k].toLowerCase());
}

/** ¿El comercio escribió textos o cargó imágenes propias en sus secciones? */
export function contentCustomized(tokens: ThemeTokens, sections: EditableSection[]): boolean {
  if (sections.some((s) => s.mediaKey || s.items?.some((i) => i.mediaKey || i.author))) return true;
  const base: StoreSection[] = (tokens.preset && findTemplate(tokens.preset)?.sections) || DEFAULT_SECTIONS;
  return sections.some((s) => {
    const b = base.find((x) => x.id === s.id);
    if (!b) return !!(s.title || s.subtitle || s.items?.length);
    return (s.title ?? '') !== (b.title ?? '') || (s.subtitle ?? '') !== (b.subtitle ?? '') || (s.ctaLabel ?? '') !== (b.ctaLabel ?? '');
  });
}

/** Carga una tipografía de la lista curada desde Google Fonts (solo nombres de `THEME_FONTS`). */
const loaded = new Set<string>();
export function loadFont(name: string) {
  if (loaded.has(name) || !(THEME_FONTS as readonly string[]).includes(name)) return;
  loaded.add(name);
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(name).replace(/%20/g, '+')}:wght@400;600;700&display=swap`;
  document.head.appendChild(link);
}

/** Pila tipográfica con respaldo serif o sans según la fuente. */
export function fontStack(name: string): string {
  const serif = (SERIF_FONTS as readonly string[]).includes(name);
  return `'${name}', ${serif ? 'Georgia, serif' : 'system-ui, sans-serif'}`;
}
