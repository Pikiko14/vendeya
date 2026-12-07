import { z } from 'zod';
import { ICON_VALUES } from './icons';

/** Lista curada de tipografías (Google Fonts con lista blanca; todas con pesos 400–700). */
export const THEME_FONTS = [
  'Inter',
  'Plus Jakarta Sans',
  'Sora',
  'DM Sans',
  'Fraunces',
  'Space Grotesk',
  'Manrope',
  'Playfair Display',
  'Poppins',
  'Montserrat',
  'Lora',
  'Nunito',
  'Outfit',
  'Oswald',
  'Archivo',
  'Cormorant Garamond',
  'Rubik',
  'Work Sans',
  'Josefin Sans',
  'Quicksand',
  'Raleway',
  'Bricolage Grotesque',
  'Lexend',
  'Syne',
] as const;
export type ThemeFont = (typeof THEME_FONTS)[number];
/** Tipografías con serifa (para la pila de respaldo). */
export const SERIF_FONTS: readonly ThemeFont[] = ['Fraunces', 'Playfair Display', 'Lora', 'Cormorant Garamond'];

/** Familias de diseño (cómo se listan los productos). Las 50+ plantillas visuales se construyen sobre ellas. */
export const THEME_TEMPLATES = ['boutique', 'grid', 'wholesale', 'menu'] as const;
export const CARD_STYLES = ['minimal', 'shadow', 'border', 'full-image', 'glass', 'lift'] as const;
export const COLOR_MODES = ['light', 'dark', 'auto'] as const;
export const DENSITIES = ['compact', 'comfortable', 'spacious'] as const;
export const HEADER_STYLES = ['classic', 'centered', 'bold', 'minimal', 'split', 'floating', 'transparent'] as const;
export const BUTTON_STYLES = ['rounded', 'pill', 'square', 'outline'] as const;
export const PATTERNS = ['none', 'dots', 'grid', 'waves', 'diagonal', 'circles', 'mesh', 'aurora', 'noise'] as const;
/** Animaciones al hacer scroll y al pasar el cursor (siempre se desactivan con prefers-reduced-motion). */
export const MOTIONS = ['none', 'subtle', 'expressive'] as const;
export const HEADING_CASES = ['normal', 'upper'] as const;
export const IMAGE_RATIOS = ['auto', 'square', 'portrait', 'landscape'] as const;
export const GRID_COLUMNS = ['auto', '2', '3', '4', '5'] as const;

const hex = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, 'Color inválido: usa formato #RRGGBB');

// ─────────── Estilos por componente y tipografía (editor visual; todo acotado) ───────────

export const BORDER_STYLES = ['none', 'solid', 'dashed', 'dotted'] as const;
export const SHADOWS = ['none', 'soft', 'medium', 'strong'] as const;
export const COMPONENT_KINDS = ['card', 'button', 'input', 'image', 'badge', 'section'] as const;
export type ComponentKind = (typeof COMPONENT_KINDS)[number];

/** Forma de un tipo de componente. Campos ausentes = valor de la plantilla. */
export const componentStyleSchema = z
  .object({
    radius: z.number().int().min(0).max(40).optional(),
    borderWidth: z.number().int().min(0).max(4).optional(),
    borderStyle: z.enum(BORDER_STYLES).optional(),
    borderColor: hex.optional(),
    shadow: z.enum(SHADOWS).optional(),
  })
  .strict();
export type ComponentStyle = z.infer<typeof componentStyleSchema>;

export const TYPE_LEVELS = ['heading', 'subheading', 'body', 'button'] as const;
export type TypeLevel = (typeof TYPE_LEVELS)[number];

/** Tipografía por nivel. scale = % del tamaño base (75–175); tracking = milésimas de em (-50…300). */
export const typeLevelSchema = z
  .object({
    font: z.enum(['heading', 'body']).optional(),
    scale: z.number().int().min(75).max(175).optional(),
    weight: z.number().int().min(300).max(900).multipleOf(100).optional(),
    tracking: z.number().int().min(-50).max(300).optional(),
    uppercase: z.boolean().optional(),
  })
  .strict();
export type TypeLevelStyle = z.infer<typeof typeLevelSchema>;

const componentsSchema = z
  .object({
    card: componentStyleSchema.optional(),
    button: componentStyleSchema.optional(),
    input: componentStyleSchema.optional(),
    image: componentStyleSchema.optional(),
    badge: componentStyleSchema.optional(),
    section: componentStyleSchema.optional(),
  })
  .strict();
const typographySchema = z
  .object({
    heading: typeLevelSchema.optional(),
    subheading: typeLevelSchema.optional(),
    body: typeLevelSchema.optional(),
    button: typeLevelSchema.optional(),
  })
  .strict();

// ─────────── Navbar (cabecera) ───────────

/** Distribución: logo y menú en línea, logo centrado, dos filas, menú-logo-acciones o buscador protagonista. */
export const HEADER_LAYOUTS = ['inline', 'centered', 'stacked', 'split', 'search'] as const;
/** Fondo del navbar; 'auto' = lo que defina el estilo (headerStyle). */
export const HEADER_SURFACES = ['auto', 'solid', 'surface', 'primary', 'accent', 'dark', 'glass'] as const;
export const HEADER_HEIGHTS = ['compact', 'normal', 'tall'] as const;
export const LOGO_SIZES = ['sm', 'md', 'lg'] as const;
export const NAV_STYLES = ['plain', 'pill', 'underline', 'none'] as const;
export const HEADER_SEARCH = ['icon', 'bar', 'none'] as const;
export const HEADER_CTAS = ['none', 'whatsapp', 'products'] as const;

export const headerOptionsSchema = z
  .object({
    layout: z.enum(HEADER_LAYOUTS).optional(),
    surface: z.enum(HEADER_SURFACES).optional(),
    height: z.enum(HEADER_HEIGHTS).optional(),
    logoSize: z.enum(LOGO_SIZES).optional(),
    /** Mostrar el nombre de la tienda junto al logo. */
    showName: z.boolean().optional(),
    /** Enlaces del menú (categorías de la tienda) y su estilo; 'none' oculta el menú. */
    navStyle: z.enum(NAV_STYLES).optional(),
    navUppercase: z.boolean().optional(),
    search: z.enum(HEADER_SEARCH).optional(),
    /** Botón destacado en la cabecera. */
    cta: z.enum(HEADER_CTAS).optional(),
    ctaLabel: z.string().trim().min(1).max(24).optional(),
    sticky: z.boolean().optional(),
    divider: z.boolean().optional(),
  })
  .strict();
export type HeaderOptions = z.infer<typeof headerOptionsSchema>;

/** Tokens de diseño: ÚNICA forma de personalizar la tienda (sin CSS/JS arbitrario). */
export const themeTokensSchema = z
  .object({
    /** Plantilla del catálogo de la que partió el diseño (informativo). */
    preset: z.string().regex(/^[a-z0-9-]{1,40}$/).optional(),
    template: z.enum(THEME_TEMPLATES).default('grid'),
    primary: hex.default('#4f46e5'),
    accent: hex.default('#f59e0b'),
    background: hex.default('#ffffff'),
    mode: z.enum(COLOR_MODES).default('light'),
    fontHeading: z.enum(THEME_FONTS).default('Plus Jakarta Sans'),
    fontBody: z.enum(THEME_FONTS).default('Inter'),
    radius: z.number().int().min(0).max(24).default(12),
    density: z.enum(DENSITIES).default('comfortable'),
    cardStyle: z.enum(CARD_STYLES).default('shadow'),
    headerStyle: z.enum(HEADER_STYLES).default('classic'),
    buttonStyle: z.enum(BUTTON_STYLES).default('rounded'),
    pattern: z.enum(PATTERNS).default('dots'),
    headingCase: z.enum(HEADING_CASES).default('normal'),
    imageRatio: z.enum(IMAGE_RATIOS).default('auto'),
    gridColumns: z.enum(GRID_COLUMNS).default('auto'),
    motion: z.enum(MOTIONS).default('subtle'),
    showWhatsappButton: z.boolean().default(true),
    /** Opciones finas del navbar (distribución, fondo, altura, logo, menú, buscador, botón). */
    header: headerOptionsSchema.default({}),
    /** Bordes, radio y sombra por tipo de componente. */
    components: componentsSchema.default({}),
    /** Tamaño, peso, espaciado y mayúsculas por nivel de texto. */
    typography: typographySchema.default({}),
  })
  .strict();

export type ThemeTokens = z.infer<typeof themeTokensSchema>;

export const SECTION_TYPES = [
  'hero',
  'announcement',
  'featured',
  'categories',
  'offers',
  'bestsellers',
  'banner',
  'benefits',
  'gallery',
  'brands',
  'testimonials',
  'whatsapp',
  'info',
  'faq',
  'products',
  'imageBanner',
] as const;
export type SectionType = (typeof SECTION_TYPES)[number];

/** Variantes visuales por tipo de sección (la primera es la predeterminada). */
export const SECTION_VARIANTS = {
  hero: ['gradient', 'image', 'split', 'minimal', 'centered', 'editorial', 'bento', 'mesh', 'marquee'],
  announcement: ['bar', 'accent', 'marquee'],
  featured: ['grid', 'carousel', 'showcase', 'bento', 'rail'],
  categories: ['chips', 'cards', 'circles', 'tiles', 'bento', 'marquee'],
  offers: ['grid', 'carousel', 'showcase', 'bento', 'rail'],
  bestsellers: ['grid', 'carousel', 'showcase', 'bento', 'rail'],
  banner: ['split', 'reverse', 'full', 'card', 'glass', 'poster'],
  benefits: ['icons', 'strip', 'cards', 'bento', 'marquee'],
  gallery: ['grid', 'mosaic', 'strip', 'bento'],
  brands: ['row', 'grid', 'marquee'],
  testimonials: ['cards', 'quote', 'grid', 'marquee', 'bento'],
  whatsapp: ['card', 'band', 'glass'],
  info: ['columns', 'compact', 'cards', 'bento'],
  faq: ['accordion', 'columns'],
  products: ['default'],
  imageBanner: ['single', 'carousel'],
} as const satisfies Record<SectionType, readonly [string, ...string[]]>;

/** Fondo de cada sección; el contraste del texto se recalcula para cada uno (WCAG AA). */
export const SECTION_BACKGROUNDS = ['default', 'surface', 'soft', 'primary', 'accent', 'dark'] as const;
export type SectionBackground = (typeof SECTION_BACKGROUNDS)[number];

/** Íconos permitidos en "beneficios" (se dibujan desde una lista blanca; nunca SVG del comercio). */
export const BENEFIT_ICONS = ['truck', 'shield', 'card', 'clock', 'gift', 'star', 'leaf', 'chat', 'store', 'tag', 'heart', 'sparkles', 'cash', 'box'] as const;
export type BenefitIcon = (typeof BENEFIT_ICONS)[number];

const safeText = (max: number) => z.string().trim().max(max);
const mediaKey = z.string().regex(/^[a-z0-9/_.-]{1,200}$/i);
const itemId = z.string().regex(/^[a-z0-9-]{1,40}$/);
const iconValue = z.enum(ICON_VALUES);

/** URL de botón: solo http/https absolutas (sin javascript:, data:, credenciales ni espacios). */
export const safeUrlSchema = z
  .string()
  .trim()
  .max(300)
  .refine((v) => {
    if (!/^https?:\/\//i.test(v) || /[\s<>"'`\\]/.test(v)) return false;
    try {
      const u = new URL(v);
      return (u.protocol === 'https:' || u.protocol === 'http:') && !u.username && !u.password && !!u.hostname;
    } catch {
      return false;
    }
  }, 'Enlace inválido: usa una dirección que empiece por https://');

export const BUTTON_ACTIONS = ['products', 'whatsapp', 'url', 'category', 'search'] as const;
export const BUTTON_VARIANTS = ['primary', 'secondary', 'outline', 'link'] as const;

export const sectionButtonSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]{1,40}$/),
    label: z.string().trim().min(1).max(30),
    icon: z.enum(ICON_VALUES).optional(),
    action: z.enum(BUTTON_ACTIONS).default('products'),
    url: safeUrlSchema.optional(),
    category: z.string().regex(/^[a-z0-9-]{1,80}$/).optional(),
    variant: z.enum(BUTTON_VARIANTS).default('primary'),
  })
  .strict()
  .superRefine((b, ctx) => {
    if (b.action === 'url' && !b.url) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['url'], message: 'Falta el enlace' });
    if (b.action === 'category' && !b.category) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['category'], message: 'Falta la categoría' });
  });
export type SectionButton = z.infer<typeof sectionButtonSchema>;

export const PADDINGS = ['none', 'sm', 'md', 'lg', 'xl'] as const;
export const ALIGNS = ['left', 'center'] as const;
export const WIDTHS = ['narrow', 'normal', 'wide', 'full'] as const;

/** Estilo propio de una sección (colores, espaciado, distribución, forma). Contraste AA obligatorio. */
export const sectionStyleSchema = z
  .object({
    bg: hex.optional(),
    gradientTo: hex.optional(),
    gradientAngle: z.number().int().min(0).max(360).optional(),
    text: hex.optional(),
    accent: hex.optional(),
    paddingY: z.enum(PADDINGS).optional(),
    /** Espaciado independiente arriba y abajo (si se definen, mandan sobre paddingY). */
    paddingTop: z.enum(PADDINGS).optional(),
    paddingBottom: z.enum(PADDINGS).optional(),
    /** Imagen de fondo (subida por el comercio) con capa de color encima para garantizar contraste. */
    bgMediaKey: z.string().regex(/^[a-z0-9/_.-]{1,200}$/i).optional(),
    /** Opacidad (0-90 %) de la capa de color (style.bg u oscuro) sobre la imagen de fondo. */
    bgMediaOverlay: z.number().int().min(0).max(90).optional(),
    align: z.enum(ALIGNS).optional(),
    width: z.enum(WIDTHS).optional(),
    colsDesktop: z.number().int().min(1).max(6).optional(),
    colsMobile: z.number().int().min(1).max(3).optional(),
    hideOnMobile: z.boolean().optional(),
    hideOnDesktop: z.boolean().optional(),
    /** Forma del contenedor de la sección. */
    container: componentStyleSchema.optional(),
    /** Forma de tarjetas y botones solo dentro de esta sección. */
    card: componentStyleSchema.optional(),
    button: componentStyleSchema.optional(),
  })
  .strict()
  .superRefine((st, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message });
    if (st.gradientTo && !st.bg) issue('gradientTo', 'El degradado necesita un color de fondo inicial');
    if (st.text && !st.bg) issue('text', 'Define el color de fondo para validar el contraste del texto');
    if (st.accent && !st.bg) issue('accent', 'Define el color de fondo para validar el contraste del acento');
    if (st.hideOnMobile && st.hideOnDesktop) issue('hideOnDesktop', 'La sección quedaría oculta en todos los dispositivos');
    if (st.bg) {
      const ends = [st.bg, ...(st.gradientTo ? [st.gradientTo] : [])];
      if (st.text && ends.some((c) => contrastRatio(st.text!, c) < 4.5)) issue('text', 'El texto no tiene contraste suficiente con el fondo (mínimo 4.5:1, WCAG AA)');
      if (st.accent && ends.some((c) => contrastRatio(st.accent!, c) < 3)) issue('accent', 'El acento no tiene contraste suficiente con el fondo (mínimo 3:1)');
      // Sin color de texto propio se usa blanco o casi negro: debe servir en todo el degradado.
      if (!st.text && st.gradientTo) {
        const t = readableOn(st.bg);
        if (ends.some((c) => contrastRatio(t, c) < 4.5)) issue('gradientTo', 'El degradado es muy contrastado: elige un color de texto que se lea en ambos extremos');
      }
    }
  });
export type SectionStyle = z.infer<typeof sectionStyleSchema>;

/**
 * Textos internos editables de cada tipo de sección, con su valor por defecto ("restablecer" =
 * borrar la clave). Solo se aceptan estas claves; el valor es texto plano.
 */
export const SECTION_TEXTS = {
  hero: { eyebrow: '', openNow: 'Abierto ahora', closedNow: 'Cerrado', deliveryFrom: 'Domicilios desde', eta: 'Entrega aprox.' },
  announcement: {},
  featured: { viewAll: 'Ver todo', empty: 'Pronto tendremos productos aquí' },
  offers: { viewAll: 'Ver todo', endsIn: 'Termina en', ended: 'Oferta finalizada' },
  bestsellers: { viewAll: 'Ver todo' },
  categories: { viewProducts: 'Ver productos' },
  banner: {},
  benefits: {},
  gallery: {},
  brands: {},
  testimonials: {},
  whatsapp: {},
  info: { hoursTitle: 'Horario', zonesTitle: 'Domicilios', paymentsTitle: 'Medios de pago', contactTitle: 'Contacto', locationsTitle: 'Sedes', closed: 'Cerrado', today: 'Hoy', free: 'Gratis' },
  faq: {},
  products: { searchPlaceholder: 'Buscar productos, marcas…', allFilter: 'Todo', empty: 'No encontramos productos', loadMore: 'Ver más productos' },
  imageBanner: {},
} as const satisfies Record<SectionType, Record<string, string>>;

/** Textos globales de la tienda (cabecera, carrito, pie de página…). */
export const GLOBAL_TEXTS = {
  searchPlaceholder: 'Buscar productos…',
  cartTitle: 'Tu carrito',
  emptyCart: 'Tu carrito está vacío',
  checkoutCta: 'Finalizar pedido',
  addToCart: 'Agregar',
  soldOut: 'Agotado',
  whatsappFab: 'Escríbenos por WhatsApp',
  footerAbout: '',
  footerNote: '',
} as const;
export type GlobalTextKey = keyof typeof GLOBAL_TEXTS;

const textsRecord = z
  .record(z.string().regex(/^[a-zA-Z]{2,30}$/), safeText(300))
  .refine((r) => Object.keys(r).length <= 20, 'Demasiados textos');

const sectionItemSchema = z
  .object({
    id: itemId.optional(),
    title: safeText(120),
    body: safeText(600).optional(),
    author: safeText(60).optional(),
    icon: iconValue.optional(),
    mediaKey: mediaKey.optional(),
  })
  .strict();
export type SectionItem = z.infer<typeof sectionItemSchema>;

// ─────────── Banner de imagen y opciones del hero ───────────

export const BANNER_FITS = ['cover', 'contain', 'natural'] as const;
export const BANNER_HEIGHTS = ['auto', 'sm', 'md', 'lg', 'xl'] as const;
export const BANNER_GAPS = ['none', 'sm', 'md', 'lg'] as const;
export const BANNER_LINK_ACTIONS = ['none', 'products', 'product', 'category', 'url', 'whatsapp'] as const;

/** Un banner: solo imagen (sin texto encima). El texto alternativo es obligatorio (accesibilidad). */
export const bannerSlideSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]{1,40}$/),
    /** Imagen de escritorio (obligatoria) y otra opcional para móvil. */
    mediaKey: z.string().regex(/^[a-z0-9/_.-]{1,200}$/i),
    mediaKeyMobile: z.string().regex(/^[a-z0-9/_.-]{1,200}$/i).optional(),
    alt: z.string().trim().min(3, 'Describe la imagen (texto alternativo)').max(160),
    fit: z.enum(BANNER_FITS).default('natural'),
    /** Punto focal en % (para "cubrir"). */
    focalX: z.number().int().min(0).max(100).default(50),
    focalY: z.number().int().min(0).max(100).default(50),
    linkAction: z.enum(BANNER_LINK_ACTIONS).default('none'),
    url: safeUrlSchema.optional(),
    category: z.string().regex(/^[a-z0-9-]{1,80}$/).optional(),
    product: z.string().regex(/^[a-z0-9-]{1,120}$/).optional(),
  })
  .strict()
  .superRefine((b, ctx) => {
    if (b.linkAction === 'url' && !b.url) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['url'], message: 'Falta el enlace' });
    if (b.linkAction === 'category' && !b.category) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['category'], message: 'Falta la categoría' });
    if (b.linkAction === 'product' && !b.product) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['product'], message: 'Falta el producto' });
  });
export type BannerSlide = z.infer<typeof bannerSlideSchema>;

export const bannerOptionsSchema = z
  .object({
    heightDesktop: z.enum(BANNER_HEIGHTS).default('auto'),
    heightMobile: z.enum(BANNER_HEIGHTS).default('auto'),
    radius: z.number().int().min(0).max(40).default(0),
    /** Margen alrededor del banner (none = de borde a borde). */
    gap: z.enum(BANNER_GAPS).default('none'),
    autoplay: z.boolean().default(false),
    intervalMs: z.number().int().min(3000).max(12000).default(5000),
    arrows: z.boolean().default(true),
    dots: z.boolean().default(true),
  })
  .strict();
export type BannerOptions = z.infer<typeof bannerOptionsSchema>;

export const TEXT_POSITIONS = ['top-left', 'top-center', 'top-right', 'center-left', 'center', 'center-right', 'bottom-left', 'bottom-center', 'bottom-right'] as const;
export const HERO_HEIGHTS = ['sm', 'md', 'lg', 'xl', 'screen'] as const;
export const TITLE_SIZES = ['sm', 'md', 'lg', 'xl'] as const;
export const HERO_HEADER_MODES = ['auto', 'over', 'below'] as const;

/** Opciones del hero: imagen sola, posición del texto, capa de color, alto y relación con el navbar. */
/** Opacidad mínima de la capa cuando hay texto visible sobre una imagen (garantiza contraste AA). */
export const HERO_MIN_TEXT_OVERLAY = 45;

export const heroOptionsSchema = z
  .object({
    /** Oculta título, subtítulo, etiqueta y botones: la imagen se muestra sola (banners con texto propio). */
    hideText: z.boolean().optional(),
    textPosition: z.enum(TEXT_POSITIONS).optional(),
    overlayColor: hex.optional(),
    /** Opacidad de la capa (0-90 %). Con texto visible sobre imagen, el catálogo aplica un mínimo para AA. */
    overlayOpacity: z.number().int().min(0).max(90).optional(),
    height: z.enum(HERO_HEIGHTS).optional(),
    titleSize: z.enum(TITLE_SIZES).optional(),
    /** Navbar encima del hero (transparente), arriba (sólido) o lo que diga el estilo. */
    headerMode: z.enum(HERO_HEADER_MODES).optional(),
    /** Imagen opcional solo para móvil. */
    mediaKeyMobile: z.string().regex(/^[a-z0-9/_.-]{1,200}$/i).optional(),
    focalX: z.number().int().min(0).max(100).optional(),
    focalY: z.number().int().min(0).max(100).optional(),
  })
  .strict();
export type HeroOptions = z.infer<typeof heroOptionsSchema>;

/** Cómo se muestran las categorías: con su imagen (si la tienen) o solo el nombre, y la forma. */
export const CATEGORY_SHAPES = ['circle', 'square', 'card'] as const;
export const categoryDisplaySchema = z
  .object({
    showImages: z.boolean().default(true),
    shape: z.enum(CATEGORY_SHAPES).default('circle'),
  })
  .strict();
export type CategoryDisplay = z.infer<typeof categoryDisplaySchema>;

/** Secciones que pueden mostrar productos elegidos uno a uno (`productIds`). */
export const PRODUCT_PICK_SECTIONS = ['featured', 'offers', 'bestsellers'] as const satisfies readonly SectionType[];

/**
 * Testimonios de ejemplo: la IA NUNCA inventa opiniones de clientes. Si propone la sección, va oculta
 * y con textos que empiezan por este prefijo para que el comercio los reemplace por opiniones reales.
 * El catálogo público no muestra un testimonio de ejemplo y el editor no deja publicarlo visible.
 */
export const SAMPLE_TESTIMONIAL_PREFIX = 'Ejemplo:';
export function isSampleTestimonial(it: { title?: string | null; author?: string | null }): boolean {
  return (it.title ?? '').trim().toLowerCase().startsWith(SAMPLE_TESTIMONIAL_PREFIX.toLowerCase());
}

export const storeSectionSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]{1,40}$/),
    type: z.enum(SECTION_TYPES),
    enabled: z.boolean().default(true),
    variant: z.string().regex(/^[a-z-]{1,20}$/).optional(),
    background: z.enum(SECTION_BACKGROUNDS).optional(),
    /** Etiqueta pequeña sobre el título. */
    eyebrow: safeText(60).optional(),
    title: safeText(80).optional(),
    subtitle: safeText(200).optional(),
    /** Párrafo de texto plano (sin HTML). */
    body: safeText(600).optional(),
    /** Ícono de la sección (anuncio, banner, WhatsApp…); null = sin ícono. */
    icon: iconValue.nullable().optional(),
    /** Clave de imagen/video ya subida al almacenamiento del comercio (nunca una URL externa). */
    mediaKey: mediaKey.optional(),
    /** Botón simple de versiones anteriores; si hay `buttons`, se usan esos. */
    ctaLabel: safeText(30).optional(),
    buttons: z.array(sectionButtonSchema).max(3).optional(),
    endsAt: z.string().datetime().optional(),
    items: z.array(sectionItemSchema).max(12).optional(),
    style: sectionStyleSchema.optional(),
    texts: textsRecord.optional(),
    /** Banner de imagen / carrusel: banners y opciones. */
    slides: z.array(bannerSlideSchema).max(8).optional(),
    banner: bannerOptionsSchema.optional(),
    /** Opciones del hero (portada). */
    hero: heroOptionsSchema.optional(),
    /** Sección de categorías: imágenes o solo nombres, y forma. */
    categoryDisplay: categoryDisplaySchema.optional(),
    /**
     * Productos elegidos (destacados, ofertas, más vendidos) en el orden en que se muestran. Vacío =
     * automático (marcados como destacados / con precio de oferta). Las ofertas siguen filtrando por
     * precio de oferta vigente, así que una oferta vencida desaparece sola.
     */
    productIds: z.array(z.string().uuid()).max(12).optional(),
    /** Categorías que muestra la sección de categorías, en su orden. Vacío = todas las principales. */
    categoryIds: z.array(z.string().uuid()).max(20).optional(),
  })
  .strict()
  .superRefine((s, ctx) => {
    if (s.productIds?.length && !(PRODUCT_PICK_SECTIONS as readonly string[]).includes(s.type)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['productIds'], message: 'Esta sección no muestra productos elegidos' });
    }
    if (s.categoryIds?.length && s.type !== 'categories') ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['categoryIds'], message: 'Esta sección no muestra categorías elegidas' });
    for (const k of ['productIds', 'categoryIds'] as const) {
      const list = s[k] ?? [];
      if (new Set(list).size !== list.length) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [k], message: 'Hay elementos repetidos' });
    }
    if (s.variant && !(SECTION_VARIANTS[s.type] as readonly string[]).includes(s.variant)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['variant'], message: `Variante no válida para la sección ${s.type}` });
    }
    const allowed = Object.keys(SECTION_TEXTS[s.type]);
    for (const k of Object.keys(s.texts ?? {})) {
      if (!allowed.includes(k)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['texts', k], message: `Texto no editable en la sección ${s.type}` });
    }
    const ids = (s.buttons ?? []).map((b) => b.id);
    if (new Set(ids).size !== ids.length) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['buttons'], message: 'Botones con el mismo identificador' });
  });

export const storeCopySchema = textsRecord.superRefine((r, ctx) => {
  for (const k of Object.keys(r)) {
    if (!(k in GLOBAL_TEXTS)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [k], message: 'Texto global no editable' });
  }
});
export type StoreCopy = Partial<Record<GlobalTextKey, string>>;

const sectionsArray = z
  .array(storeSectionSchema)
  .max(20)
  .superRefine((list, ctx) => {
    const ids = list.map((s) => s.id);
    if (new Set(ids).size !== ids.length) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Hay secciones con el mismo identificador' });
  });

export const storePageSchema = z
  .object({
    sections: sectionsArray,
    copy: storeCopySchema.optional(),
  })
  .strict();

export type StoreSection = z.infer<typeof storeSectionSchema>;
export type StorePage = z.infer<typeof storePageSchema>;

/** Diseño completo (lo que se guarda como borrador y se publica). */
export const storeDesignSchema = z
  .object({
    tokens: themeTokensSchema,
    sections: sectionsArray,
    copy: storeCopySchema.default({}),
    /** CSS personalizado (Pro/Distribuidor). Se sanea con sanitizeStoreCss en el API y en el catálogo. */
    customCss: z
      .object({ source: z.string().max(10 * 1024), enabled: z.boolean() })
      .strict()
      .optional(),
  })
  .strict();
export type StoreDesign = z.infer<typeof storeDesignSchema>;

/** Texto efectivo de una sección: el del comercio o el valor por defecto. */
export function sectionText(s: { type: SectionType; texts?: Record<string, string> }, key: string): string {
  const v = s.texts?.[key];
  return v !== undefined && v !== '' ? v : ((SECTION_TEXTS[s.type] as Record<string, string>)[key] ?? '');
}
/** Texto global efectivo. */
export function globalText(copy: Record<string, string> | undefined | null, key: GlobalTextKey): string {
  const v = copy?.[key];
  return v !== undefined && v !== '' ? v : GLOBAL_TEXTS[key];
}

/** Variante efectiva de una sección (la predeterminada si no hay o no es válida). */
export function sectionVariant<T extends SectionType>(s: { type: T; variant?: string }): (typeof SECTION_VARIANTS)[T][number] {
  const list = SECTION_VARIANTS[s.type] as readonly string[];
  return (s.variant && list.includes(s.variant) ? s.variant : list[0]) as (typeof SECTION_VARIANTS)[T][number];
}

export const DEFAULT_SECTIONS: StoreSection[] = [
  { id: 'hero', type: 'hero', enabled: true, title: 'Bienvenido', subtitle: 'Pide fácil y rápido' },
  { id: 'categories', type: 'categories', enabled: true, title: 'Categorías' },
  { id: 'featured', type: 'featured', enabled: true, title: 'Destacados' },
  { id: 'offers', type: 'offers', enabled: true, title: 'Ofertas' },
  { id: 'products', type: 'products', enabled: true, title: 'Todos los productos' },
  { id: 'info', type: 'info', enabled: true, title: 'Información' },
];

// ---------------------------------------------------------------------------
// Contraste WCAG
// ---------------------------------------------------------------------------

function hexToRgb(h: string): [number, number, number] {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHex([r, g, b]: [number, number, number]): string {
  return `#${[r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`;
}

export function relativeLuminance(h: string): number {
  const [r, g, b] = hexToRgb(h).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

/** Mezcla un color hacia blanco (amount>0) o negro (amount<0). */
export function shade(h: string, amount: number): string {
  const [r, g, b] = hexToRgb(h);
  const t = amount < 0 ? 0 : 255;
  const p = Math.abs(amount);
  return rgbToHex([r + (t - r) * p, g + (t - g) * p, b + (t - b) * p]);
}

/** Texto legible (blanco o casi negro) sobre un color. */
export function readableOn(bg: string): string {
  return contrastRatio(bg, '#ffffff') >= contrastRatio(bg, '#111827') ? '#ffffff' : '#111827';
}

/**
 * Ajusta `color` (oscureciendo o aclarando) hasta cumplir el contraste mínimo
 * (WCAG AA = 4.5) contra `against`.
 */
export function ensureContrast(color: string, against: string, min = 4.5): string {
  if (contrastRatio(color, against) >= min) return color;
  const darken = relativeLuminance(against) > 0.4;
  let current = color;
  for (let i = 1; i <= 20; i++) {
    current = shade(color, (darken ? -1 : 1) * i * 0.05);
    if (contrastRatio(current, against) >= min) return current;
  }
  return darken ? '#111827' : '#ffffff';
}

/** Paleta derivada de los tokens, siempre con contraste AA garantizado. */
export function derivePalette(tokens: ThemeTokens) {
  const dark = tokens.mode === 'dark';
  const background = dark ? '#0b0f17' : tokens.background;
  const surface = dark ? '#151b26' : shade(tokens.background, relativeLuminance(tokens.background) > 0.5 ? -0.03 : 0.06);
  const text = readableOn(background);
  const muted = ensureContrast(dark ? '#9ca3af' : '#6b7280', background, 4.5);
  const primary = ensureContrast(tokens.primary, background, 3);
  const onPrimary = readableOn(primary);
  const primaryText = ensureContrast(tokens.primary, background, 4.5);
  const accent = tokens.accent;
  const onAccent = readableOn(accent);
  return {
    background,
    surface,
    text,
    muted,
    primary,
    onPrimary,
    primaryText,
    primarySoft: dark ? shade(primary, -0.6) : shade(primary, 0.88),
    accent,
    onAccent,
    border: dark ? '#273041' : shade(background, -0.1),
  };
}

export type Palette = ReturnType<typeof derivePalette>;

/**
 * Paleta para una sección con fondo propio (suave, primario, acento u oscuro): recalcula texto,
 * texto secundario, bordes y botones para mantener contraste AA sobre ese fondo.
 * 'default' y 'surface' devuelven null (usan la paleta global, que respeta el modo automático).
 */
export function sectionPalette(main: Palette, bg: SectionBackground | undefined): Palette | null {
  if (!bg || bg === 'default' || bg === 'surface') return null;
  let background = bg === 'primary' ? main.primary : bg === 'accent' ? main.accent : bg === 'dark' ? '#111827' : main.primarySoft;
  // Si ni blanco ni negro alcanzan AA sobre el color de marca, se ajusta el fondo levemente.
  for (let i = 1; i <= 10 && contrastRatio(readableOn(background), background) < 4.5; i++) {
    background = shade(background, readableOn(background) === '#ffffff' ? -0.06 : 0.06);
  }
  const light = relativeLuminance(background) > 0.4;
  const text = readableOn(background);
  // Texto secundario: el fondo mezclado hacia el color del texto (se ve integrado) con respaldo AA.
  let muted = shade(background, text === '#ffffff' ? 0.72 : -0.62);
  if (contrastRatio(muted, background) < 4.5) muted = text;
  // En fondos de marca el botón se invierte (color legible con texto del fondo) para no desaparecer.
  const brandBg = bg === 'primary' || bg === 'accent';
  const primary = brandBg ? text : ensureContrast(main.primary, background, 3);
  return {
    background,
    surface: shade(background, light ? -0.05 : 0.08),
    text,
    muted,
    primary,
    onPrimary: brandBg ? background : readableOn(primary),
    primaryText: brandBg ? text : ensureContrast(main.primary, background, 4.5),
    primarySoft: shade(background, light ? -0.08 : 0.12),
    accent: bg === 'accent' ? text : main.accent,
    onAccent: bg === 'accent' ? background : main.onAccent,
    border: shade(background, light ? -0.14 : 0.18),
  };
}
