import {
  CATEGORY_SHAPES,
  DEFAULT_SECTIONS,
  GLOBAL_TEXTS,
  PRODUCT_PICK_SECTIONS,
  SECTION_TEXTS,
  findTemplate,
  SECTION_VARIANTS,
  SERIF_FONTS,
  STORE_TEMPLATES,
  TEMPLATE_CATEGORIES,
  THEME_FONTS,
  themeTokensSchema,
  type BannerOptions,
  type BannerSlide,
  type BenefitIcon,
  type CategoryDisplay,
  type ComponentStyle,
  type HeroOptions,
  type SectionButton,
  type SectionStyle,
  type StoreCopy,
  type StoreDesign,
  type SectionBackground,
  type SectionType,
  type StoreSection,
  type StoreTemplate,
  type TemplateCategory,
  type ThemeTokens,
} from '@vendeya/shared';

type CardStyle = ThemeTokens['cardStyle'];
type HeaderStyle = ThemeTokens['headerStyle'];
type Pattern = ThemeTokens['pattern'];
type Motion = ThemeTokens['motion'];
import { http } from '@/lib/api';
import { uploadFile } from '@/lib/download';

type SectionItem = NonNullable<StoreSection['items']>[number];
/** Elemento editable: el API devuelve `mediaUrl` firmado (solo para la vista previa). */
export type EditableItem = SectionItem & { mediaUrl?: string | null };
/** Banner editable: el API devuelve `mediaUrl` / `mediaUrlMobile` firmados (solo vista previa). */
export type EditableSlide = BannerSlide & { mediaUrl?: string | null; mediaUrlMobile?: string | null };
/** Estilo editable: `bgMediaUrl` firmado de la imagen de fondo (solo vista previa). */
export type EditableStyle = SectionStyle & { bgMediaUrl?: string | null };
/** Opciones del hero editables: `mediaUrlMobile` firmado (solo vista previa). */
export type EditableHero = HeroOptions & { mediaUrlMobile?: string | null };
export type EditableSection = Omit<StoreSection, 'items' | 'slides' | 'style' | 'hero'> & {
  mediaUrl?: string | null;
  /** Imagen móvil del hero (firmada, solo vista previa; el API puede enviarla aquí o en `hero`). */
  mediaUrlMobile?: string | null;
  items?: EditableItem[];
  slides?: EditableSlide[];
  style?: EditableStyle;
  hero?: EditableHero;
};

/** CSS personalizado del diseño (Pro / Distribuidor). */
export type CustomCss = NonNullable<StoreDesign['customCss']>;
export interface CssIssue {
  line: number;
  column: number;
  message: string;
}

/** Diseño tal como lo devuelve el API (con `mediaUrl` firmado en secciones y elementos). */
export interface EditableDesign {
  tokens: ThemeTokens;
  sections: EditableSection[];
  copy: StoreCopy;
  customCss?: CustomCss;
}
export interface DesignState {
  published: EditableDesign;
  draft: EditableDesign | null;
  draftUpdatedAt: string | null;
  publishedAt: string | null;
}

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
  /** Editor visual: diseño publicado + borrador (autoguardado). */
  design: () => http.get<DesignState>('/store/design'),
  saveDraft: (design: StoreDesign) => http.put<{ ok: true; draftUpdatedAt: string }>('/store/design/draft', design, { silent: true }),
  discardDraft: () => http.delete<DesignState>('/store/design/draft'),
  publish: (design?: StoreDesign) => http.post<DesignState>('/store/design/publish', design ?? {}),
  /** Valida el CSS personalizado en el servidor (fuente de verdad, exige el plan). */
  validateCss: (source: string) => http.post<{ ok: boolean; css: string; errors: CssIssue[] }>('/store/custom-css/validate', { source }, { silent: true }),
  media: (file: File) => uploadFile<{ key: string; url: string; blurDataUrl?: string }>('/store/media', file),
  logo: (file: File) => uploadFile<{ key: string; url: string }>('/store/logo', file),
  /** Información pública de la tienda (incluye `logoUrl` firmado). */
  publicInfo: (slug: string) => http.get<{ logoUrl: string | null; name: string; categories?: { name: string; slug: string }[] }>(`/public/stores/${encodeURIComponent(slug)}`, { silent: true }),
  domain: () => http.get<DomainStatus>('/store/domain', { silent: true }),
  setDomain: (domain: string | null) => http.put<DomainStatus>('/store/domain', { domain }),
  verifyDomain: () => http.post<DomainStatus>('/store/domain/verify'),
  /** "Mis plantillas" (guardadas por el comercio). */
  savedTemplates: () => http.get<SavedTemplate[]>('/store/templates', { silent: true }),
  saveTemplate: (b: { name: string; source: 'AI' | 'EDITOR'; prompt?: string; design: StoreDesign }) => http.post<SavedTemplate>('/store/templates', b),
  renameTemplate: (id: string, name: string) => http.patch<{ id: string; name: string }>(`/store/templates/${id}`, { name }),
  deleteTemplate: (id: string) => http.delete<{ ok: true }>(`/store/templates/${id}`),
  /** "Crear plantilla con IA" (usa créditos de IA; errores manejados con `aiTemplateError`). */
  generateTemplate: (description: string, attempt = 0, opts: { images?: boolean } = {}) =>
    http.post<AiTemplateProposal>('/store/templates/ai', { description, attempt, ...(opts.images ? { images: true } : {}) }, { silent: true }),
  /** "Ajustar con IA" sobre el borrador: tienda completa, una sección (por id) o una sección nueva. */
  adjustDesign: (b: { instruction: string; design: StoreDesign; scope: AiAdjustScope; sectionId?: string; position?: number }) =>
    http.post<AiAdjustResult>('/store/templates/ai/adjust', b, { silent: true }),
  /** Imágenes con IA para portada, banners y galería (créditos de imagen por cada una generada). */
  generateImages: (b: { design: StoreDesign; description?: string; sectionId?: string }) => http.post<AiImagesResult>('/store/templates/ai/images', b, { silent: true }),
};

// ───────────── Mis plantillas y plantillas con IA ─────────────

export interface SavedTemplate {
  id: string;
  name: string;
  /** AI = creada con IA; EDITOR = guardada desde el diseño de la tienda. */
  source: 'AI' | 'EDITOR';
  prompt: string | null;
  design: EditableDesign;
  createdAt: string;
  updatedAt: string;
}

/** Lo que incluye un diseño de la IA (para mostrarlo antes de usarlo). */
export interface AiDesignSummary {
  sections: { id: string; type: SectionType; title: string | null; enabled: boolean }[];
  /** Productos reales del comercio que usa (destacados, ofertas, más vendidos). */
  products: { id: string; name: string }[];
  categories: { id: string; name: string }[];
  brands: string[];
  /** Fotos de productos usadas en portada, banners o galería. */
  productPhotos: number;
  /** Hay testimonios de ejemplo (ocultos) para reemplazar por opiniones reales. */
  sampleTestimonials: boolean;
}
/** Estimado de imágenes con IA (antes de cobrar). */
export interface AiImageEstimate {
  slots: number;
  creditsEach: number;
  total: number;
}

export interface AiTemplateProposal {
  name: string;
  design: EditableDesign;
  /** true = salió de la caché (misma descripción): no usó créditos. */
  cached: boolean;
  /** Avisos: qué se omitió y por qué (sin ofertas, CSS fuera del plan…). */
  notes?: string[];
  summary?: AiDesignSummary;
  images?: AiImageEstimate;
  /** Créditos de IA que quedan después de generar. */
  balance: number;
}

export type AiAdjustScope = 'store' | 'section' | 'newSection';
export interface AiAdjustResult {
  scope: AiAdjustScope;
  /** Diseño completo (alcance «store»). */
  design?: EditableDesign;
  /** Sección nueva o modificada (alcances «section» y «newSection»). */
  section?: EditableSection;
  position?: number;
  /** Id de la sección que se reemplaza (alcance «section»). */
  replaces?: string | null;
  notes: string[];
  cached: boolean;
  summary?: AiDesignSummary;
  images?: AiImageEstimate;
  balance: number;
}
export interface AiImagesResult {
  design: EditableDesign;
  generated: number;
  failed: number;
  credits: number;
  balance: number;
  message?: string;
}

/** Créditos que usa cada plantilla con IA (valor por defecto del API; el superadmin puede cambiarlo). */
export const AI_TEMPLATE_CREDITS = 3;
/** Créditos por sección con IA (nueva o cambiada). */
export const AI_SECTION_CREDITS = 1;
/** Créditos por imagen generada con IA (la llave propia de Claude no cubre imágenes). */
export const AI_IMAGE_CREDITS = 5;
/** Máximo de imágenes que genera una plantilla (portada, banners y galería). */
export const AI_MAX_IMAGES = 6;

/** Ejemplos de cambios para «Ajustar con IA». */
export const AI_ADJUST_EXAMPLES = ['Pon todo en verde', 'Agrega preguntas frecuentes sobre domicilios', 'Quita el banner de ofertas', 'Cambia los textos a un tono más formal'];
/** Ejemplos para «Nueva sección con IA». */
export const AI_SECTION_EXAMPLES = ['Una sección de preguntas sobre domicilios', 'Un banner de ofertas de fin de mes', 'Mis productos más vendidos en carrusel', 'Las marcas que manejo'];
/** Ejemplos para «Cambiar diseño con IA» de una sección. */
export const AI_SECTION_EDIT_EXAMPLES = ['Hazla más llamativa', 'Cambia a 3 columnas', 'Fondo oscuro y texto más corto', 'Centra el texto'];

/**
 * Resumen en lenguaje sencillo de lo que cambió entre dos diseños (para el aviso después de ajustar
 * con IA). Lista corta: secciones agregadas o quitadas, colores, letras y textos.
 */
export function describeDesignChanges(before: { tokens: ThemeTokens; sections: { id: string; type: SectionType; title?: string | null }[]; copy?: Record<string, string> }, after: typeof before): string[] {
  const out: string[] = [];
  const label = (s: { type: SectionType; title?: string | null }) => s.title?.trim() || SECTION_LABELS[s.type].split(' (')[0]!;
  const ids = new Set(before.sections.map((s) => s.id));
  const next = new Set(after.sections.map((s) => s.id));
  const added = after.sections.filter((s) => !ids.has(s.id));
  const removed = before.sections.filter((s) => !next.has(s.id));
  if (added.length) out.push(`Agregó: ${added.map(label).join(', ')}`);
  if (removed.length) out.push(`Quitó: ${removed.map(label).join(', ')}`);
  if (before.tokens.primary !== after.tokens.primary || before.tokens.accent !== after.tokens.accent || before.tokens.background !== after.tokens.background || before.tokens.mode !== after.tokens.mode) out.push('Cambió los colores');
  if (before.tokens.fontHeading !== after.tokens.fontHeading || before.tokens.fontBody !== after.tokens.fontBody) out.push('Cambió las letras');
  if (JSON.stringify(before.copy ?? {}) !== JSON.stringify(after.copy ?? {})) out.push('Cambió textos de la tienda');
  const kept = after.sections.filter((s) => ids.has(s.id));
  const changed = kept.filter((s) => JSON.stringify(s) !== JSON.stringify(before.sections.find((b) => b.id === s.id)));
  if (changed.length) out.push(`Ajustó: ${changed.map(label).join(', ')}`);
  return out.length ? out : ['Sin cambios visibles'];
}

/** Ejemplos para inspirar al comercio (se pueden tocar para usarlos). */
export const AI_TEMPLATE_EXAMPLES = [
  'Tienda de tecnología gamer, oscura y moderna, con banner de ofertas',
  'Panadería de barrio, cálida y familiar, con domicilios',
  'Ropa para mujer, elegante y minimalista, tonos tierra',
  'Tienda de mascotas alegre y colorida, con preguntas frecuentes',
  'Distribuidor mayorista de abarrotes, serio y ordenado',
];

/**
 * Convierte una plantilla propia o de la IA al formato de la galería, para reutilizar la miniatura
 * y `applyTemplate`. El `id` queda en los tokens como `preset` (informativo): no es del catálogo.
 */
export function asStoreTemplate(t: { name: string; design: { tokens: ThemeTokens; sections: StoreSection[] } }, opts: { ai?: boolean } = {}): StoreTemplate {
  const { preset: _p, showWhatsappButton: _w, ...tokens } = t.design.tokens;
  return {
    id: opts.ai ? 'ia' : 'mi-plantilla',
    name: t.name,
    category: 'general',
    description: opts.ai ? 'Creada con IA a partir de la descripción de tu negocio.' : 'Una de tus plantillas guardadas.',
    tokens,
    sections: t.design.sections,
  };
}

/** Mensaje humano para los errores al crear una plantilla con IA (y si conviene ofrecer el plan). */
export function aiTemplateError(err: { status: number; code: string; messages: string[] }): { message: string; upgrade?: boolean; buyCredits?: boolean } {
  const first = err.messages[0] ?? '';
  if (err.code === 'PLAN_FEATURE_REQUIRED') return { message: 'Crear plantillas con IA está incluido en el plan Distribuidor.', upgrade: true };
  if (err.code === 'AI_NOT_ALLOWED' && /cr[eé]ditos/i.test(first)) return { message: 'Te quedaste sin créditos de IA. Compra un paquete en «Inteligencia artificial» y vuelve a intentarlo.', buyCredits: true };
  if (err.code === 'AI_NOT_ALLOWED' && /por minuto/i.test(first)) return { message: 'Hiciste muchas solicitudes seguidas. Espera un minuto y vuelve a intentarlo.' };
  if (err.code === 'AI_NOT_ALLOWED') return { message: 'Crear plantillas con IA está incluido en el plan Distribuidor.', upgrade: true };
  if (err.code === 'AI_INVALID_OUTPUT') return { message: 'La IA no logró armar una plantilla válida y no se descontaron créditos. Prueba describiendo tu negocio con otras palabras.' };
  if (err.code === 'AI_UNAVAILABLE') return { message: 'La IA no está disponible en este momento. Intenta en unos minutos o elige una plantilla de la galería.' };
  if (err.status === 429 || err.code === 'RATE_LIMITED') return { message: 'Hiciste muchas solicitudes seguidas. Espera un minuto y vuelve a intentarlo.' };
  if (err.code === 'NETWORK_ERROR') return { message: first || 'No hay conexión con el servidor. Revisa tu internet.' };
  return { message: first || 'No pudimos crear la plantilla. Intenta de nuevo en un momento.' };
}

/**
 * URL base del catálogo público. Por defecto, el mismo origen del panel: Caddy sirve /t/* desde el
 * storefront tanto en Docker (localhost:8088) como en el VPS. Solo el desarrollo con `vite dev`
 * necesita VITE_STOREFRONT_URL (p. ej. http://localhost:3001).
 */
export const STOREFRONT_URL =
  (import.meta.env.VITE_STOREFRONT_URL as string | undefined) ||
  // Producción: el panel vive en app.DOMINIO y el catálogo en DOMINIO.
  (window.location.hostname.startsWith('app.')
    ? `${window.location.protocol}//${window.location.host.slice('app.'.length)}`
    : window.location.origin);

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
  imageBanner: 'Banner de imagen',
};

/** Tipos de sección que se pueden agregar más de una vez. */
export const REPEATABLE_SECTIONS: readonly SectionType[] = ['imageBanner', 'featured', 'banner', 'benefits', 'gallery', 'testimonials', 'faq'];
export const MAX_SECTIONS = 20;
export const MAX_ITEMS = 12;

/** Todas las variantes de sección posibles (unión de SECTION_VARIANTS). */
export type SectionVariantName = (typeof SECTION_VARIANTS)[SectionType][number];

/** Nombre corto de cada variante (Record: el typecheck exige una etiqueta por variante). */
export const VARIANT_LABELS: Record<SectionVariantName, string> = {
  gradient: 'Degradado',
  image: 'Imagen',
  split: 'Dividida',
  minimal: 'Minimal',
  centered: 'Centrada',
  editorial: 'Editorial',
  bento: 'Bento',
  mesh: 'Malla de color',
  marquee: 'Cinta en movimiento',
  bar: 'Barra',
  accent: 'Acento',
  grid: 'Cuadrícula',
  carousel: 'Carrusel',
  showcase: 'Vitrina',
  rail: 'Riel',
  chips: 'Chips',
  cards: 'Tarjetas',
  circles: 'Círculos',
  tiles: 'Mosaicos',
  reverse: 'Invertida',
  full: 'Ancho completo',
  card: 'Tarjeta',
  band: 'Franja de color',
  glass: 'Vidrio',
  poster: 'Póster',
  icons: 'Íconos',
  strip: 'Franja',
  mosaic: 'Mosaico',
  row: 'Fila',
  quote: 'Cita',
  columns: 'Columnas',
  compact: 'Compacta',
  accordion: 'Acordeón',
  default: 'Predeterminada',
  single: 'Una imagen',
};

/** Descripción breve de cada variante (se muestra al elegir el diseño de la sección). */
export const VARIANT_DESCRIPTIONS: Record<SectionVariantName, string> = {
  gradient: 'Fondo en degradado con tus colores',
  image: 'Foto a todo lo ancho con el texto encima',
  split: 'Texto a un lado e imagen al otro',
  minimal: 'Solo texto, limpio y directo',
  centered: 'Texto centrado sobre un fondo suave',
  editorial: 'Título grande al estilo revista',
  bento: 'Bloques de distintos tamaños, como una caja bento',
  mesh: 'Manchas de color difuminadas, moderno y llamativo',
  marquee: 'Texto que se desplaza en una cinta continua',
  bar: 'Franja delgada con el mensaje',
  accent: 'Franja con el color de acento',
  grid: 'Productos en cuadrícula',
  carousel: 'Fila que se desliza hacia los lados',
  showcase: 'Un producto grande y los demás a su lado',
  rail: 'Tarjetas anchas en una fila deslizable',
  chips: 'Botones pequeños en una fila',
  cards: 'Tarjetas con imagen',
  circles: 'Imágenes redondas, estilo historias',
  tiles: 'Bloques de color con el nombre',
  reverse: 'Imagen a la izquierda y texto a la derecha',
  full: 'Imagen a todo lo ancho',
  card: 'Tarjeta centrada',
  band: 'Franja de lado a lado con el botón',
  glass: 'Tarjeta translúcida, efecto vidrio esmerilado',
  poster: 'Tipografía enorme, como un afiche',
  icons: 'Ícono con título y texto',
  strip: 'Todo en una sola franja',
  mosaic: 'Fotos de distintos tamaños',
  row: 'Logos en una fila',
  quote: 'Una cita destacada',
  columns: 'Información en columnas',
  compact: 'Lista compacta',
  accordion: 'Preguntas que se despliegan',
  default: 'Diseño estándar',
  single: 'Una sola imagen, sin texto encima',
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
export const CARD_LABELS: Record<CardStyle, string> = {
  minimal: 'Minimal',
  shadow: 'Con sombra',
  border: 'Con borde',
  'full-image': 'Imagen completa',
  glass: 'Vidrio',
  lift: 'Elevación',
};
export const CARD_DESCRIPTIONS: Record<CardStyle, string> = {
  minimal: 'Sin fondo ni borde',
  shadow: 'Sombra suave',
  border: 'Borde delgado',
  'full-image': 'Foto completa con el texto encima',
  glass: 'Fondo translúcido con desenfoque',
  lift: 'Se eleva al pasar el cursor',
};
export const HEADER_LABELS: Record<HeaderStyle, string> = {
  classic: 'Clásico',
  centered: 'Centrado',
  bold: 'Destacado',
  minimal: 'Minimal',
  split: 'Dividido',
  floating: 'Flotante',
  transparent: 'Transparente',
};
export const HEADER_DESCRIPTIONS: Record<HeaderStyle, string> = {
  classic: 'Logo a la izquierda y acciones a la derecha',
  centered: 'Logo centrado',
  bold: 'Barra con el color principal',
  minimal: 'Sin borde, fundida con la página',
  split: 'Menú a la izquierda y logo al centro',
  floating: 'Píldora de vidrio que flota sobre la página',
  transparent: 'Encima de la portada, sin fondo',
};
export const BUTTON_LABELS = { rounded: 'Redondeado', pill: 'Píldora', square: 'Recto', outline: 'Contorno' } as const;
export const PATTERN_LABELS: Record<Pattern, string> = {
  none: 'Ninguno',
  dots: 'Puntos',
  grid: 'Cuadrícula',
  waves: 'Ondas',
  diagonal: 'Diagonal',
  circles: 'Círculos',
  mesh: 'Malla',
  aurora: 'Aurora',
  noise: 'Grano',
};
export const PATTERN_DESCRIPTIONS: Record<Pattern, string> = {
  none: 'Fondo liso',
  dots: 'Puntos pequeños',
  grid: 'Líneas en cuadrícula',
  waves: 'Líneas onduladas',
  diagonal: 'Rayas diagonales',
  circles: 'Círculos',
  mesh: 'Manchas de color difuminadas',
  aurora: 'Franjas de luz suaves, como una aurora',
  noise: 'Textura de grano fino, estilo papel',
};
export const MOTION_LABELS: Record<Motion, string> = { none: 'Sin animación', subtle: 'Sutil', expressive: 'Expresiva' };
export const MOTION_DESCRIPTIONS: Record<Motion, string> = {
  none: 'Todo aparece sin movimiento',
  subtle: 'Aparición suave al hacer scroll',
  expressive: 'Entradas y efectos al pasar el cursor más marcados',
};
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
      return { title: 'Envíos a todo el país', icon: 'truck', background: 'primary' };
    case 'imageBanner':
      return { variant: 'single', slides: [] };
    case 'hero':
      return { title: 'Bienvenido', subtitle: 'Pide fácil y rápido', buttons: [{ id: 'btn-1', label: 'Ver catálogo', action: 'products', variant: 'primary' }] };
    case 'faq':
      return { title: 'Preguntas frecuentes', items: [{ id: 'item-1', title: '¿Hacen domicilios?', body: 'Sí, escríbenos para confirmar tu zona.' }] };
    case 'testimonials':
      return { title: 'Lo que dicen nuestros clientes', items: [] };
    case 'banner':
      return { title: 'Nueva temporada', subtitle: 'Descubre lo último que llegó a la tienda.', buttons: [{ id: 'btn-1', label: 'Ver más', action: 'products', variant: 'primary' }], background: 'soft' };
    case 'benefits':
      return {
        items: [
          { id: 'item-1', icon: 'truck', title: 'Domicilios', body: 'Recibe en tu casa u oficina' },
          { id: 'item-2', icon: 'credit-card', title: 'Paga como prefieras', body: 'Transferencia, tarjeta o efectivo' },
          { id: 'item-3', icon: 'message-circle', title: 'Atención por WhatsApp', body: 'Resolvemos tus dudas' },
        ],
      };
    case 'gallery':
      return { title: 'Galería', items: [] };
    case 'brands':
      return { title: 'Marcas que manejamos', items: [] };
    case 'whatsapp':
      return {
        title: '¿Tienes dudas?',
        subtitle: 'Escríbenos y te ayudamos con tu pedido.',
        buttons: [{ id: 'btn-1', label: 'Escríbenos', icon: 'message-circle', action: 'whatsapp', variant: 'primary' }],
        background: 'primary',
      };
    default:
      return { title: SECTION_LABELS[type].split(' (')[0] };
  }
}

/** Crea una sección nueva con un id único. */
/** Prefijo de id válido para el esquema (`imageBanner` → `image-banner`). */
export const sectionIdPrefix = (type: SectionType) => type.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);

export function newSection(type: SectionType, existing: { id: string }[]): EditableSection {
  let n = 1;
  const base = sectionIdPrefix(type);
  const id = () => (n === 1 ? base : `${base}-${n}`);
  while (existing.some((s) => s.id === id())) n++;
  return { id: id(), type, enabled: true, ...defaultsFor(type) };
}

/** Tipos que se pueden agregar ahora (los repetibles siempre; el resto si no existe). */
export function addableTypes(sections: { type: SectionType }[]): SectionType[] {
  return (Object.keys(SECTION_LABELS) as SectionType[]).filter((t) => REPEATABLE_SECTIONS.includes(t) || !sections.some((s) => s.type === t));
}

const trimmed = (v: string | undefined | null) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

/** Quita claves vacías (undefined, '' o null) de un objeto plano. */
function compact<T extends object>(o: T | undefined): T | undefined {
  if (!o) return undefined;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '') out[k] = v;
  return Object.keys(out).length ? (out as T) : undefined;
}

export function cleanShape(st: ComponentStyle | undefined): ComponentStyle | undefined {
  return compact(st);
}

/** Estilo propio de una sección sin claves vacías (undefined si no queda nada). */
export function cleanStyle(st: EditableStyle | undefined): SectionStyle | undefined {
  if (!st) return undefined;
  const rest: EditableStyle = { ...st };
  delete rest.bgMediaUrl;
  const out = compact({ ...rest, container: cleanShape(rest.container), card: cleanShape(rest.card), button: cleanShape(rest.button) } as SectionStyle);
  // La capa sobre la imagen solo tiene sentido con imagen de fondo.
  if (out && !out.bgMediaKey) delete out.bgMediaOverlay;
  if (out && !out.hideOnMobile) delete out.hideOnMobile;
  if (out && !out.hideOnDesktop) delete out.hideOnDesktop;
  return out && Object.keys(out).length ? out : undefined;
}

function cleanButton(b: SectionButton): SectionButton {
  const out: SectionButton = { id: b.id, label: (b.label ?? '').trim(), action: b.action ?? 'products', variant: b.variant ?? 'primary' };
  if (b.icon) out.icon = b.icon;
  if (out.action === 'url') out.url = (b.url ?? '').trim() || undefined;
  if (out.action === 'category' && b.category) out.category = b.category;
  if (!out.url) delete out.url;
  return out;
}

/** Banner limpio para el API: sin URLs firmadas ni datos de enlace que no correspondan a la acción. */
export function cleanSlide(b: EditableSlide): BannerSlide {
  const out: BannerSlide = {
    id: b.id,
    mediaKey: b.mediaKey,
    alt: (b.alt ?? '').trim(),
    fit: b.fit ?? 'natural',
    focalX: b.focalX ?? 50,
    focalY: b.focalY ?? 50,
    linkAction: b.linkAction ?? 'none',
  };
  if (b.mediaKeyMobile) out.mediaKeyMobile = b.mediaKeyMobile;
  if (out.linkAction === 'url') {
    const u = (b.url ?? '').trim();
    if (u) out.url = u;
  }
  if (out.linkAction === 'category' && b.category) out.category = b.category;
  if (out.linkAction === 'product' && b.product) out.product = b.product;
  return out;
}

export const CATEGORY_SHAPE_LABELS: Record<CategoryDisplay['shape'], string> = { circle: 'Círculo', square: 'Cuadrado', card: 'Tarjeta' };

/** Sin configurar = igual que la tienda: muestra la imagen de las categorías que la tengan (schema: showImages true). */
export function categoryDisplayOf(s: Pick<EditableSection, 'categoryDisplay'>): CategoryDisplay {
  const d = s.categoryDisplay;
  return { showImages: d?.showImages ?? true, shape: d && (CATEGORY_SHAPES as readonly string[]).includes(d.shape) ? d.shape : 'circle' };
}

/** Cambia una opción de la sección de categorías (crea el objeto completo para que valide). */
export function setCategoryDisplay<K extends keyof CategoryDisplay>(s: EditableSection, k: K, v: CategoryDisplay[K]) {
  s.categoryDisplay = { ...categoryDisplayOf(s), [k]: v };
}

/** Opciones del hero sin claves vacías ni campos de vista previa. */
export function cleanHero(h: EditableHero | undefined): HeroOptions | undefined {
  if (!h) return undefined;
  const rest: EditableHero = { ...h };
  delete rest.mediaUrlMobile;
  const out = compact(rest as HeroOptions);
  if (out && !out.hideText) delete out.hideText;
  return out && Object.keys(out).length ? out : undefined;
}

/** ¿El elemento tiene contenido? Los vacíos no se envían (ni se dibujan). */
export const itemHasContent = (i: EditableItem) => !!(i.title?.trim() || i.mediaKey);

/**
 * Datos limpios para el API: sin campos de vista previa (`mediaUrl`) ni vacíos. Con
 * `keepEmptyItems` se conservan los índices de los elementos (para ubicar errores de validación).
 */
export function cleanSections(sections: EditableSection[], opts: { keepEmptyItems?: boolean } = {}): StoreSection[] {
  return sections.map((s) => {
    const out: StoreSection = { id: s.id, type: s.type, enabled: s.enabled ?? true };
    if (s.variant && (SECTION_VARIANTS[s.type] as readonly string[]).includes(s.variant)) out.variant = s.variant;
    if (s.background && s.background !== 'default') out.background = s.background;
    for (const k of ['eyebrow', 'title', 'subtitle', 'body', 'ctaLabel'] as const) {
      const v = trimmed(s[k]);
      if (v) out[k] = v;
    }
    if (s.icon === null) out.icon = null;
    else if (s.icon) out.icon = s.icon;
    if (s.mediaKey) out.mediaKey = s.mediaKey;
    if (s.endsAt) out.endsAt = new Date(s.endsAt).toISOString();
    if (s.buttons?.length) out.buttons = s.buttons.map(cleanButton);
    const items = (s.items ?? [])
      .filter((i) => opts.keepEmptyItems || itemHasContent(i))
      .map((i) => {
        const it: SectionItem = { title: (i.title ?? '').trim() };
        if (i.id) it.id = i.id;
        if (i.body?.trim()) it.body = i.body.trim();
        if (i.author?.trim()) it.author = i.author.trim();
        if (i.icon) it.icon = i.icon;
        if (i.mediaKey) it.mediaKey = i.mediaKey;
        return it;
      });
    if (!opts.keepEmptyItems) items.splice(MAX_ITEMS);
    if (items.length) out.items = items;
    const style = cleanStyle(s.style);
    if (style) out.style = style;
    if (s.type === 'imageBanner') {
      // Un banner sin imagen aún no se envía (la imagen de escritorio es obligatoria).
      const slides = (s.slides ?? []).filter((b) => opts.keepEmptyItems || !!b.mediaKey).map(cleanSlide);
      if (slides.length) out.slides = slides;
      if (s.banner) out.banner = { ...s.banner } as BannerOptions;
    }
    if (s.type === 'hero') {
      const hero = cleanHero(s.hero);
      if (hero) out.hero = hero;
    }
    if (s.type === 'categories' && s.categoryDisplay) out.categoryDisplay = categoryDisplayOf(s);
    // Productos y categorías elegidos (por la IA o el comercio); vacío = automático.
    if ((PRODUCT_PICK_SECTIONS as readonly string[]).includes(s.type) && s.productIds?.length) out.productIds = [...s.productIds];
    if (s.type === 'categories' && s.categoryIds?.length) out.categoryIds = [...s.categoryIds];
    const allowed = Object.keys(SECTION_TEXTS[s.type]);
    const texts = Object.fromEntries(Object.entries(s.texts ?? {}).filter(([k, v]) => allowed.includes(k) && typeof v === 'string' && v.trim() !== '').map(([k, v]) => [k, v.trim()]));
    if (Object.keys(texts).length) out.texts = texts;
    return out;
  });
}

/** Textos globales sin vacíos ni claves desconocidas. */
export function cleanCopy(copy: Record<string, string | undefined> | undefined): StoreCopy {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(copy ?? {})) if (k in GLOBAL_TEXTS && typeof v === 'string' && v.trim()) out[k] = v.trim();
  return out as StoreCopy;
}

/** Tokens sin claves vacías en `components` / `typography` (copia plana, sin proxies de Vue). */
export function cleanTokens(tokens: ThemeTokens): ThemeTokens {
  const t = JSON.parse(JSON.stringify(tokens)) as ThemeTokens;
  const comps: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(t.components ?? {})) {
    const c = compact(v as object);
    if (c) comps[k] = c;
  }
  const typo: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(t.typography ?? {})) {
    const c = compact(v as object);
    if (c) typo[k] = c;
  }
  t.components = comps as ThemeTokens['components'];
  t.typography = typo as ThemeTokens['typography'];
  return t;
}

/** CSS personalizado listo para el API (undefined si nunca se escribió nada). */
export function cleanCustomCss(css: CustomCss | null | undefined): CustomCss | undefined {
  if (!css) return undefined;
  return { source: typeof css.source === 'string' ? css.source : '', enabled: !!css.enabled };
}

/** Diseño completo listo para el API (borrador / publicar / vista previa). Objeto plano. */
export function toDesignPayload(
  tokens: ThemeTokens,
  sections: EditableSection[],
  copy: Record<string, string | undefined> | undefined,
  opts: { keepEmptyItems?: boolean; customCss?: CustomCss | null } = {},
): StoreDesign {
  const customCss = cleanCustomCss(opts.customCss);
  return JSON.parse(
    JSON.stringify({ tokens: cleanTokens(tokens), sections: cleanSections(sections, opts), copy: cleanCopy(copy), ...(customCss ? { customCss } : {}) }),
  ) as StoreDesign;
}

/** Filtro de la galería: una categoría, todas o solo las insignia («Vanguardia»). */
export type TemplateFilter = TemplateCategory | 'all' | 'featured';

/**
 * Filtra el catálogo de plantillas por categoría (o insignia) y texto (nombre, descripción o
 * categoría). Las insignia van siempre primero, conservando el orden del catálogo.
 */
export function filterTemplates(list: StoreTemplate[], opts: { category?: TemplateFilter | null; q?: string }): StoreTemplate[] {
  const norm = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase();
  const q = norm(opts.q?.trim() ?? '');
  const out = list.filter(
    (t) =>
      (!opts.category || opts.category === 'all' || (opts.category === 'featured' ? !!t.featured : t.category === opts.category)) &&
      (!q || norm(t.name).includes(q) || norm(t.description).includes(q) || norm(TEMPLATE_CATEGORIES[t.category]).includes(q) || (!!t.featured && 'vanguardia insignia nuevo'.includes(q))),
  );
  return [...out.filter((t) => t.featured), ...out.filter((t) => !t.featured)];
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
