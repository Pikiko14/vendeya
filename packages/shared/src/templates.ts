import {
  themeTokensSchema,
  type BenefitIcon,
  type SectionBackground,
  type SectionType,
  type StoreSection,
  type ThemeTokens,
} from './theme';

/**
 * Catálogo de plantillas de tienda. Cada plantilla es SOLO datos (tokens validados + secciones),
 * nunca CSS/JS: el comercio parte de una y luego cambia colores, logo, tipografías y secciones.
 * Los textos son ejemplos editables; no se incluyen testimonios, marcas ni fotos inventadas
 * (esas secciones quedan vacías y no se muestran hasta que el comercio cargue contenido real).
 */

export const TEMPLATE_CATEGORIES = {
  moda: 'Moda y accesorios',
  restaurante: 'Restaurantes y comidas',
  cafe: 'Cafés, panaderías y postres',
  mercado: 'Mercados y tiendas de barrio',
  belleza: 'Belleza y cuidado personal',
  tecnologia: 'Tecnología',
  hogar: 'Hogar y decoración',
  mascotas: 'Mascotas',
  ferreteria: 'Ferretería y construcción',
  distribuidor: 'Distribuidores y mayoristas',
  artesanias: 'Artesanías y hecho a mano',
  salud: 'Salud y bienestar',
  deportes: 'Deportes y fitness',
  ninos: 'Niños y bebés',
  regalos: 'Flores y regalos',
  licores: 'Licores y bebidas',
  general: 'Uso general',
} as const;
export type TemplateCategory = keyof typeof TEMPLATE_CATEGORIES;

export interface StoreTemplate {
  id: string;
  name: string;
  category: TemplateCategory;
  description: string;
  tokens: Omit<ThemeTokens, 'preset' | 'showWhatsappButton'>;
  sections: StoreSection[];
}

// ─────────────────────────── Constructores de secciones ───────────────────────────

type Sec = StoreSection;
type BenefitRow = [BenefitIcon, string, string?];
const sec = (type: SectionType, extra: Partial<Sec> = {}): Sec => ({ id: type, type, enabled: true, ...extra });

const S = {
  hero: (variant: string, title: string, subtitle: string, ctaLabel?: string, background?: SectionBackground) =>
    sec('hero', { variant, title, subtitle, ...(ctaLabel ? { ctaLabel } : {}), ...(background ? { background } : {}) }),
  announcement: (title: string, variant = 'bar', background: SectionBackground = 'primary') => sec('announcement', { variant, title, background }),
  categories: (variant: string, title = 'Categorías', background?: SectionBackground) => sec('categories', { variant, title, ...(background ? { background } : {}) }),
  featured: (variant: string, title = 'Destacados', subtitle?: string, background?: SectionBackground) =>
    sec('featured', { variant, title, ...(subtitle ? { subtitle } : {}), ...(background ? { background } : {}) }),
  offers: (variant: string, title = 'Ofertas', subtitle?: string, background?: SectionBackground) =>
    sec('offers', { variant, title, ...(subtitle ? { subtitle } : {}), ...(background ? { background } : {}) }),
  bestsellers: (variant: string, title = 'Los más pedidos', background?: SectionBackground) => sec('bestsellers', { variant, title, ...(background ? { background } : {}) }),
  banner: (variant: string, title: string, subtitle: string, ctaLabel: string, background: SectionBackground = 'soft') =>
    sec('banner', { variant, title, subtitle, ctaLabel, background }),
  benefits: (variant: string, rows: BenefitRow[], background?: SectionBackground) =>
    sec('benefits', { variant, ...(background ? { background } : {}), items: rows.map(([icon, title, body]) => ({ icon, title, ...(body ? { body } : {}) })) }),
  gallery: (variant: string, title = 'Galería') => sec('gallery', { variant, title }),
  brands: (variant: string, title = 'Marcas que manejamos') => sec('brands', { variant, title }),
  testimonials: (variant: string, title = 'Lo que dicen nuestros clientes', background?: SectionBackground) =>
    sec('testimonials', { variant, title, ...(background ? { background } : {}) }),
  whatsapp: (variant: string, title: string, subtitle: string, background: SectionBackground = 'primary') =>
    sec('whatsapp', { variant, title, subtitle, ctaLabel: 'Escríbenos', background }),
  info: (variant: string, title = 'Información', background?: SectionBackground) => sec('info', { variant, title, ...(background ? { background } : {}) }),
  faq: (variant: string, items: Array<[string, string]>, title = 'Preguntas frecuentes') =>
    sec('faq', { variant, title, items: items.map(([q, a]) => ({ title: q, body: a })) }),
  products: (title = 'Todos los productos', subtitle?: string) => sec('products', { variant: 'default', title, ...(subtitle ? { subtitle } : {}) }),
};

// Beneficios reutilizables (textos neutrales que el comercio ajusta a su realidad).
const B: Record<string, BenefitRow[]> = {
  delivery: [['truck', 'Domicilios', 'Recibe en tu casa u oficina'], ['card', 'Paga como prefieras', 'Transferencia, tarjeta o efectivo'], ['chat', 'Atención por WhatsApp', 'Resolvemos tus dudas']],
  fashion: [['truck', 'Envíos nacionales', 'A todo Colombia'], ['gift', 'Cambios fáciles', 'Consulta nuestra política'], ['shield', 'Compra segura', 'Tus datos protegidos']],
  food: [['clock', 'Listo en minutos', 'Preparado al momento'], ['truck', 'Domicilio', 'Llega calientico'], ['cash', 'Pago contra entrega', 'O paga en línea']],
  fresh: [['leaf', 'Frescos cada día', 'Seleccionados a mano'], ['truck', 'Domicilio el mismo día', 'Según tu zona'], ['cash', 'Pago contra entrega', 'Efectivo o transferencia']],
  wholesale: [['box', 'Precios por volumen', 'Mejor precio por cantidad'], ['truck', 'Despacho programado', 'Rutas por zona'], ['card', 'Crédito a clientes', 'Para clientes frecuentes']],
  tech: [['shield', 'Garantía', 'Respaldamos lo que vendemos'], ['truck', 'Envío asegurado', 'Seguimiento de tu pedido'], ['chat', 'Asesoría', 'Te ayudamos a elegir']],
  beauty: [['sparkles', 'Productos originales', 'Marcas seleccionadas'], ['gift', 'Empaque de regalo', 'Para sorprender'], ['truck', 'Envíos nacionales', 'Rápidos y seguros']],
  health: [['shield', 'Productos confiables', 'Proveedores verificados'], ['clock', 'Atención ágil', 'Te respondemos rápido'], ['truck', 'Domicilios', 'En tu zona']],
  handmade: [['heart', 'Hecho a mano', 'Piezas únicas'], ['leaf', 'Materiales nobles', 'Producción responsable'], ['truck', 'Envíos nacionales', 'Empacado con cuidado']],
  pets: [['heart', 'Con amor por ellos', 'Productos seleccionados'], ['truck', 'Domicilio', 'Llevamos el concentrado a casa'], ['tag', 'Precios justos', 'Ofertas cada semana']],
  gifts: [['gift', 'Listos para regalar', 'Tarjeta con tu mensaje'], ['clock', 'Entregas programadas', 'Elige el día'], ['truck', 'Domicilio', 'En tu ciudad']],
};

// Preguntas frecuentes de ejemplo.
const Q: Record<string, Array<[string, string]>> = {
  retail: [
    ['¿Hacen envíos a todo el país?', 'Sí, enviamos a toda Colombia. El costo y el tiempo dependen de la ciudad.'],
    ['¿Puedo cambiar un producto?', 'Sí, escríbenos por WhatsApp y te contamos cómo hacer el cambio.'],
    ['¿Qué medios de pago reciben?', 'Los verás al finalizar tu pedido.'],
  ],
  food: [
    ['¿Hasta qué hora reciben pedidos?', 'Consulta nuestro horario en la sección de información.'],
    ['¿Hacen domicilios?', 'Sí, revisa las zonas y el costo al finalizar tu pedido.'],
    ['¿Puedo programar un pedido?', 'Sí, escríbenos y lo dejamos agendado.'],
  ],
  wholesale: [
    ['¿Cuál es el pedido mínimo?', 'Te lo indicamos al confirmar tu pedido según tu zona.'],
    ['¿Manejan precios por cantidad?', 'Sí, el precio baja automáticamente según las unidades.'],
    ['¿Cómo funciona el crédito?', 'Para clientes frecuentes; escríbenos para conocer las condiciones.'],
  ],
};

// ─────────────────────────── Tokens ───────────────────────────

type Tok = Partial<StoreTemplate['tokens']>;
const tok = (t: Tok): StoreTemplate['tokens'] => {
  const { preset: _p, showWhatsappButton: _w, ...rest } = themeTokensSchema.parse(t);
  return rest;
};

const tpl = (id: string, name: string, category: TemplateCategory, description: string, tokens: Tok, sections: Sec[]): StoreTemplate => ({
  id,
  name,
  category,
  description,
  tokens: tok(tokens),
  sections,
});

// ─────────────────────────── Catálogo ───────────────────────────

export const STORE_TEMPLATES: StoreTemplate[] = [
  // ── Moda y accesorios ──
  tpl('atelier', 'Atelier', 'moda', 'Editorial y sobria, con mucho aire y fotos verticales.', {
    template: 'boutique', primary: '#111111', accent: '#c8a97e', background: '#faf8f5', fontHeading: 'Cormorant Garamond', fontBody: 'Montserrat',
    radius: 0, density: 'spacious', cardStyle: 'minimal', headerStyle: 'centered', buttonStyle: 'square', pattern: 'none', headingCase: 'upper', imageRatio: 'portrait', gridColumns: '3',
  }, [
    S.announcement('Nueva colección disponible', 'bar', 'dark'),
    S.hero('editorial', 'Nueva colección', 'Piezas atemporales hechas para durar.', 'Descubrir'),
    S.featured('showcase', 'Lo nuevo'),
    S.banner('split', 'Diseño local', 'Prendas pensadas y confeccionadas en Colombia.', 'Ver colección', 'surface'),
    S.products('La colección'),
    S.benefits('strip', B.fashion!),
    S.info('compact'),
  ]),
  tpl('pasarela', 'Pasarela', 'moda', 'Impactante: imagen a todo lo ancho y tarjetas de foto completa.', {
    template: 'boutique', primary: '#e11d48', accent: '#111827', background: '#ffffff', fontHeading: 'Syne', fontBody: 'Inter',
    radius: 0, cardStyle: 'full-image', headerStyle: 'split', buttonStyle: 'square', pattern: 'diagonal', headingCase: 'upper', imageRatio: 'portrait', gridColumns: '4',
  }, [
    S.hero('image', 'Temporada', 'Lo que se va a usar este año, primero aquí.', 'Comprar ahora'),
    S.categories('tiles', 'Compra por categoría'),
    S.offers('carousel', 'Rebajas', 'Por tiempo limitado'),
    S.products('Todo'),
    S.whatsapp('band', '¿Dudas con la talla?', 'Te asesoramos por WhatsApp.', 'dark'),
    S.info('columns'),
  ]),
  tpl('urbana', 'Urbana', 'moda', 'Streetwear en modo oscuro, tipografía condensada y acentos neón.', {
    template: 'grid', primary: '#a3e635', accent: '#f97316', background: '#0b0b0b', mode: 'dark', fontHeading: 'Oswald', fontBody: 'Archivo',
    radius: 4, cardStyle: 'border', headerStyle: 'bold', buttonStyle: 'square', pattern: 'grid', headingCase: 'upper', imageRatio: 'square', gridColumns: '4',
  }, [
    S.announcement('Drop nuevo cada viernes', 'accent', 'accent'),
    S.hero('gradient', 'Calle y actitud', 'Ediciones limitadas. Cuando se acaban, se acaban.', 'Ver el drop'),
    S.bestsellers('carousel', 'Lo más buscado'),
    S.categories('chips'),
    S.products('Catálogo'),
    S.faq('columns', Q.retail!),
    S.info('compact'),
  ]),
  tpl('boho', 'Boho', 'moda', 'Cálida y natural, con tonos tierra y formas suaves.', {
    template: 'boutique', primary: '#9a5b3c', accent: '#e9c46a', background: '#fbf4ea', fontHeading: 'Fraunces', fontBody: 'Nunito',
    radius: 16, cardStyle: 'shadow', headerStyle: 'classic', buttonStyle: 'pill', pattern: 'waves', imageRatio: 'portrait', gridColumns: '3',
  }, [
    S.hero('split', 'Espíritu libre', 'Prendas y accesorios con alma artesanal.', 'Explorar'),
    S.categories('circles'),
    S.featured('grid', 'Favoritos de la semana'),
    S.gallery('mosaic', 'Inspiración'),
    S.products(),
    S.testimonials('quote'),
    S.info('cards'),
  ]),
  tpl('esencial', 'Esencial', 'moda', 'Minimalismo puro: blanco, gris y botones de contorno.', {
    template: 'boutique', primary: '#1f2937', accent: '#9ca3af', background: '#ffffff', fontHeading: 'DM Sans', fontBody: 'DM Sans',
    radius: 8, cardStyle: 'minimal', headerStyle: 'minimal', buttonStyle: 'outline', pattern: 'none', imageRatio: 'portrait', gridColumns: '4',
  }, [
    S.hero('minimal', 'Menos, pero mejor', 'Básicos de calidad para todos los días.', 'Ver todo'),
    S.products('Productos'),
    S.benefits('strip', B.fashion!),
    S.info('compact'),
  ]),
  tpl('joyeria', 'Joyería', 'moda', 'Lujo discreto con dorados, serifas y fotos cuadradas.', {
    template: 'boutique', primary: '#7c5c2e', accent: '#d4af37', background: '#fffdf8', fontHeading: 'Playfair Display', fontBody: 'Raleway',
    radius: 2, cardStyle: 'border', headerStyle: 'centered', buttonStyle: 'square', pattern: 'circles', headingCase: 'upper', imageRatio: 'square', gridColumns: '3',
  }, [
    S.hero('centered', 'Detalles que brillan', 'Joyas y accesorios para cada ocasión.', 'Ver piezas', 'dark'),
    S.featured('showcase', 'Piezas destacadas'),
    S.banner('reverse', 'Regala algo especial', 'Empaque de regalo y tarjeta personalizada.', 'Elegir regalo', 'soft'),
    S.products('Colección'),
    S.benefits('icons', B.beauty!),
    S.info('compact'),
  ]),
  tpl('pisada', 'Pisada', 'moda', 'Para calzado y bolsos: cuadrícula amplia y colores vivos.', {
    template: 'grid', primary: '#2563eb', accent: '#facc15', background: '#f8fafc', fontHeading: 'Montserrat', fontBody: 'Inter',
    radius: 12, cardStyle: 'shadow', headerStyle: 'classic', buttonStyle: 'rounded', pattern: 'diagonal', imageRatio: 'square', gridColumns: '4',
  }, [
    S.hero('gradient', 'Camina con estilo', 'Tenis, botas y sandalias para toda la familia.', 'Ver calzado'),
    S.categories('cards', 'Encuentra tu par'),
    S.offers('grid', 'Ofertas de la semana'),
    S.products(),
    S.faq('accordion', Q.retail!),
    S.info('columns'),
  ]),
  tpl('pastel', 'Pastel', 'moda', 'Femenina y luminosa, con rosados suaves y bordes muy redondeados.', {
    template: 'boutique', primary: '#db2777', accent: '#f9a8d4', background: '#fff5f8', fontHeading: 'Quicksand', fontBody: 'Nunito',
    radius: 20, cardStyle: 'shadow', headerStyle: 'centered', buttonStyle: 'pill', pattern: 'circles', imageRatio: 'portrait', gridColumns: '3',
  }, [
    S.announcement('Envíos a todo el país', 'bar', 'soft'),
    S.hero('split', 'Hecho para ti', 'Prendas cómodas y lindas para cada día.', 'Comprar'),
    S.bestsellers('grid', 'Las favoritas'),
    S.products(),
    S.whatsapp('card', 'Te asesoramos', 'Escríbenos y te ayudamos con tallas y combinaciones.', 'soft'),
    S.info('cards'),
  ]),

  // ── Restaurantes y comidas ──
  tpl('parrilla', 'Parrilla', 'restaurante', 'Oscura y con carácter, ideal para asaderos y carnes.', {
    template: 'menu', primary: '#dc2626', accent: '#f59e0b', background: '#1c1917', mode: 'dark', fontHeading: 'Oswald', fontBody: 'Work Sans',
    radius: 6, cardStyle: 'border', headerStyle: 'bold', buttonStyle: 'square', pattern: 'diagonal', headingCase: 'upper', imageRatio: 'landscape',
  }, [
    S.hero('image', 'Al carbón', 'Cortes jugosos a la brasa, directo a tu mesa.', 'Ver el menú'),
    S.bestsellers('carousel', 'Los más pedidos'),
    S.products('Menú'),
    S.benefits('strip', B.food!, 'accent'),
    S.info('cards'),
  ]),
  tpl('sabor-casero', 'Sabor casero', 'restaurante', 'Acogedora y familiar, para corrientazos y comida típica.', {
    template: 'menu', primary: '#b45309', accent: '#16a34a', background: '#fffbeb', fontHeading: 'Fraunces', fontBody: 'Nunito',
    radius: 14, cardStyle: 'shadow', headerStyle: 'classic', buttonStyle: 'rounded', pattern: 'dots', imageRatio: 'square',
  }, [
    S.announcement('Menú del día disponible de lunes a sábado', 'bar', 'soft'),
    S.hero('gradient', 'Como en casa', 'Comida hecha con cariño, todos los días.', 'Pedir ahora'),
    S.featured('grid', 'Menú del día'),
    S.products('Nuestro menú'),
    S.faq('accordion', Q.food!),
    S.info('columns'),
  ]),
  tpl('nikkei', 'Nikkei', 'restaurante', 'Minimalista y precisa, para cocina asiática y sushi.', {
    template: 'menu', primary: '#111827', accent: '#ef4444', background: '#ffffff', fontHeading: 'Sora', fontBody: 'Inter',
    radius: 4, cardStyle: 'minimal', headerStyle: 'minimal', buttonStyle: 'square', pattern: 'none', imageRatio: 'square',
  }, [
    S.hero('minimal', 'Sushi y cocina nikkei', 'Producto fresco, preparado al momento.', 'Ver la carta'),
    S.categories('chips'),
    S.products('La carta'),
    S.info('compact'),
  ]),
  tpl('pizzeria', 'Pizzería', 'restaurante', 'Alegre y redondeada, con tonos de horno de leña.', {
    template: 'menu', primary: '#c2410c', accent: '#15803d', background: '#fff7ed', fontHeading: 'Rubik', fontBody: 'Rubik',
    radius: 16, cardStyle: 'shadow', headerStyle: 'bold', buttonStyle: 'pill', pattern: 'circles', imageRatio: 'square',
  }, [
    S.hero('split', 'Recién salida del horno', 'Masa madre, ingredientes frescos y mucho queso.', 'Armar pedido'),
    S.offers('showcase', 'Promo de la semana'),
    S.products('Menú'),
    S.whatsapp('band', '¿Pedido para un evento?', 'Cotiza por WhatsApp pizzas para grupos.', 'accent'),
    S.info('columns'),
  ]),
  tpl('rapidito', 'Rapidito', 'restaurante', 'Comida rápida con colores intensos y tarjetas de foto completa.', {
    template: 'grid', primary: '#e11d48', accent: '#fbbf24', background: '#fffbeb', fontHeading: 'Poppins', fontBody: 'Poppins',
    radius: 20, cardStyle: 'full-image', headerStyle: 'bold', buttonStyle: 'pill', pattern: 'waves', headingCase: 'upper', imageRatio: 'square', gridColumns: '3',
  }, [
    S.announcement('Pide en línea y recoge sin hacer fila', 'accent', 'accent'),
    S.hero('gradient', 'Antojo resuelto', 'Hamburguesas, perros y papas en minutos.', 'Pedir ya'),
    S.categories('circles', '¿Qué se te antoja?'),
    S.bestsellers('grid', 'Combos favoritos'),
    S.products('Menú completo'),
    S.info('compact'),
  ]),
  tpl('verde-vital', 'Verde vital', 'restaurante', 'Fresca y saludable, para bowls, ensaladas y jugos.', {
    template: 'menu', primary: '#15803d', accent: '#a3e635', background: '#f7fee7', fontHeading: 'Outfit', fontBody: 'DM Sans',
    radius: 18, cardStyle: 'border', headerStyle: 'classic', buttonStyle: 'pill', pattern: 'circles', imageRatio: 'square',
  }, [
    S.hero('split', 'Come rico, come sano', 'Bowls, ensaladas y jugos naturales.', 'Ver opciones'),
    S.benefits('cards', B.fresh!),
    S.featured('carousel', 'Recomendados'),
    S.products('Menú'),
    S.info('cards'),
  ]),
  tpl('costa', 'Costa', 'restaurante', 'Marina y luminosa, para mariscos y cocina del Caribe.', {
    template: 'menu', primary: '#0e7490', accent: '#f97316', background: '#f0fdfa', fontHeading: 'Lexend', fontBody: 'Nunito',
    radius: 12, cardStyle: 'shadow', headerStyle: 'classic', buttonStyle: 'rounded', pattern: 'waves', imageRatio: 'landscape',
  }, [
    S.hero('image', 'Sabor de mar', 'Mariscos frescos y recetas del Caribe.', 'Ver el menú'),
    S.featured('showcase', 'Plato de la casa'),
    S.products('Carta'),
    S.faq('columns', Q.food!),
    S.info('columns'),
  ]),
  tpl('gourmet', 'Gourmet', 'restaurante', 'Alta cocina en negro y dorado, con serifas elegantes.', {
    template: 'menu', primary: '#d4af37', accent: '#a16207', background: '#0c0a09', mode: 'dark', fontHeading: 'Cormorant Garamond', fontBody: 'Raleway',
    radius: 0, density: 'spacious', cardStyle: 'minimal', headerStyle: 'centered', buttonStyle: 'outline', pattern: 'none', headingCase: 'upper', imageRatio: 'landscape',
  }, [
    S.hero('centered', 'Experiencia de autor', 'Una carta de temporada para disfrutar sin prisa.', 'Ver la carta'),
    S.featured('showcase', 'Recomendación del chef'),
    S.products('La carta'),
    S.gallery('strip', 'Nuestro espacio'),
    S.info('compact'),
  ]),

  // ── Cafés, panaderías y postres ──
  tpl('cafe-de-origen', 'Café de origen', 'cafe', 'Tostado y cálido, para tiendas de café y cafeterías.', {
    template: 'grid', primary: '#6f4e37', accent: '#d97706', background: '#faf6f1', fontHeading: 'Fraunces', fontBody: 'Work Sans',
    radius: 10, cardStyle: 'border', headerStyle: 'centered', buttonStyle: 'rounded', pattern: 'waves', imageRatio: 'square', gridColumns: '3',
  }, [
    S.hero('editorial', 'Café de origen', 'Granos colombianos tostados cada semana.', 'Elegir café'),
    S.banner('split', 'Del cultivo a tu taza', 'Trabajamos directo con fincas cafeteras.', 'Conocer más', 'soft'),
    S.products('Cafés y métodos'),
    S.benefits('icons', B.handmade!),
    S.info('columns'),
  ]),
  tpl('panaderia', 'Panadería', 'cafe', 'Hogareña y apetitosa, para panaderías de barrio.', {
    template: 'menu', primary: '#a16207', accent: '#dc2626', background: '#fffaf0', fontHeading: 'Lora', fontBody: 'Nunito',
    radius: 16, cardStyle: 'shadow', headerStyle: 'classic', buttonStyle: 'pill', pattern: 'dots', imageRatio: 'square',
  }, [
    S.announcement('Pan caliente desde las 6:00 a. m.', 'bar', 'soft'),
    S.hero('gradient', 'Recién horneado', 'Pan, tortas y onces para toda la familia.', 'Hacer pedido'),
    S.categories('chips'),
    S.products('Hoy tenemos'),
    S.info('cards'),
  ]),
  tpl('pasteleria', 'Pastelería', 'cafe', 'Dulce y delicada, para tortas, postres y repostería.', {
    template: 'boutique', primary: '#be185d', accent: '#fbcfe8', background: '#fff1f5', fontHeading: 'Playfair Display', fontBody: 'Quicksand',
    radius: 20, cardStyle: 'shadow', headerStyle: 'centered', buttonStyle: 'pill', pattern: 'circles', imageRatio: 'square', gridColumns: '3',
  }, [
    S.hero('split', 'Endulza tu día', 'Tortas y postres por encargo para cada celebración.', 'Ver tortas'),
    S.featured('grid', 'Más pedidas'),
    S.whatsapp('card', 'Tortas personalizadas', 'Cuéntanos tu idea y te enviamos la cotización.', 'soft'),
    S.products('Postres'),
    S.gallery('grid', 'Nuestras creaciones'),
    S.info('compact'),
  ]),
  tpl('heladeria', 'Heladería', 'cafe', 'Refrescante y juguetona, con colores helados.', {
    template: 'grid', primary: '#0ea5e9', accent: '#f472b6', background: '#f0f9ff', fontHeading: 'Quicksand', fontBody: 'Nunito',
    radius: 24, cardStyle: 'full-image', headerStyle: 'bold', buttonStyle: 'pill', pattern: 'circles', imageRatio: 'square', gridColumns: '3',
  }, [
    S.hero('gradient', 'Frío y delicioso', 'Helados artesanales, malteadas y paletas.', 'Elegir sabor'),
    S.categories('circles', 'Sabores'),
    S.products('Menú'),
    S.info('compact'),
  ]),

  // ── Mercados y tiendas de barrio ──
  tpl('barrio', 'Tienda de barrio', 'mercado', 'Cercana y práctica: muchos productos y pedido rápido.', {
    template: 'grid', primary: '#16a34a', accent: '#facc15', background: '#ffffff', fontHeading: 'Poppins', fontBody: 'Inter',
    radius: 12, density: 'compact', cardStyle: 'shadow', headerStyle: 'bold', buttonStyle: 'rounded', pattern: 'dots', imageRatio: 'square', gridColumns: '5',
  }, [
    S.announcement('Domicilios en el barrio', 'bar', 'primary'),
    S.hero('minimal', 'Tu tienda de confianza', 'Lo de siempre, ahora por WhatsApp y en línea.', 'Hacer mercado'),
    S.categories('chips'),
    S.offers('carousel', 'Ofertas del día'),
    S.products('Todo lo que tenemos'),
    S.info('compact'),
  ]),
  tpl('fruver', 'Fruver', 'mercado', 'Frutas y verduras con colores frescos y tarjetas con borde.', {
    template: 'grid', primary: '#65a30d', accent: '#f97316', background: '#fefce8', fontHeading: 'Nunito', fontBody: 'Nunito',
    radius: 16, cardStyle: 'border', headerStyle: 'classic', buttonStyle: 'pill', pattern: 'circles', imageRatio: 'square', gridColumns: '4',
  }, [
    S.hero('split', 'Del campo a tu mesa', 'Frutas y verduras frescas todos los días.', 'Comprar'),
    S.benefits('icons', B.fresh!),
    S.categories('circles'),
    S.products('Productos'),
    S.info('columns'),
  ]),
  tpl('minimercado', 'Minimercado', 'mercado', 'Estilo supermercado: rojo, azul y cuadrícula densa.', {
    template: 'grid', primary: '#dc2626', accent: '#2563eb', background: '#ffffff', fontHeading: 'Rubik', fontBody: 'Inter',
    radius: 8, density: 'compact', cardStyle: 'border', headerStyle: 'bold', buttonStyle: 'rounded', pattern: 'grid', imageRatio: 'square', gridColumns: '5',
  }, [
    S.hero('gradient', 'Ahorra en tu mercado', 'Precios bajos todos los días.', 'Ver ofertas'),
    S.offers('grid', 'Precios especiales', 'Hasta agotar existencias'),
    S.categories('tiles'),
    S.products('Catálogo'),
    S.benefits('strip', B.delivery!, 'surface'),
    S.info('compact'),
  ]),
  tpl('organico', 'Orgánico', 'mercado', 'Natural y serena, para productos orgánicos y a granel.', {
    template: 'grid', primary: '#4d7c0f', accent: '#a16207', background: '#fdfbf3', fontHeading: 'Fraunces', fontBody: 'Outfit',
    radius: 18, cardStyle: 'minimal', headerStyle: 'classic', buttonStyle: 'pill', pattern: 'waves', imageRatio: 'square', gridColumns: '4',
  }, [
    S.hero('editorial', 'Bueno por naturaleza', 'Productos orgánicos de pequeños productores.', 'Explorar'),
    S.banner('reverse', 'Compra a granel', 'Menos empaques, mejor precio.', 'Ver granel', 'soft'),
    S.products(),
    S.benefits('cards', B.handmade!),
    S.info('cards'),
  ]),
  tpl('carniceria', 'Carnicería', 'mercado', 'Robusta y directa, para carnes, pollo y embutidos.', {
    template: 'grid', primary: '#991b1b', accent: '#f59e0b', background: '#fff7f7', fontHeading: 'Oswald', fontBody: 'Work Sans',
    radius: 6, cardStyle: 'border', headerStyle: 'bold', buttonStyle: 'square', pattern: 'diagonal', headingCase: 'upper', imageRatio: 'landscape', gridColumns: '3',
  }, [
    S.hero('gradient', 'Cortes frescos', 'Res, cerdo y pollo de calidad, a domicilio.', 'Ver cortes'),
    S.bestsellers('grid', 'Más vendidos'),
    S.products('Productos'),
    S.info('columns'),
  ]),

  // ── Belleza y cuidado personal ──
  tpl('spa', 'Spa', 'belleza', 'Serena y elegante, para cosmética natural y spa.', {
    template: 'boutique', primary: '#8b6f63', accent: '#c9a227', background: '#f8f4f1', fontHeading: 'Cormorant Garamond', fontBody: 'Manrope',
    radius: 20, density: 'spacious', cardStyle: 'minimal', headerStyle: 'centered', buttonStyle: 'pill', pattern: 'waves', imageRatio: 'portrait', gridColumns: '3',
  }, [
    S.hero('editorial', 'Cuida de ti', 'Rituales y productos para tu bienestar.', 'Descubrir'),
    S.benefits('icons', B.beauty!),
    S.featured('showcase', 'Favoritos'),
    S.products('Productos'),
    S.info('compact'),
  ]),
  tpl('glam', 'Glam', 'belleza', 'Vibrante y moderna, para maquillaje y cuidado de la piel.', {
    template: 'grid', primary: '#c026d3', accent: '#f472b6', background: '#fdf4ff', fontHeading: 'Poppins', fontBody: 'DM Sans',
    radius: 16, cardStyle: 'shadow', headerStyle: 'classic', buttonStyle: 'pill', pattern: 'circles', imageRatio: 'square', gridColumns: '4',
  }, [
    S.announcement('Productos originales', 'bar', 'primary'),
    S.hero('split', 'Brilla a tu manera', 'Maquillaje y skincare para cada tipo de piel.', 'Comprar'),
    S.categories('circles'),
    S.bestsellers('carousel', 'Top ventas'),
    S.products(),
    S.brands('row'),
    S.info('columns'),
  ]),
  tpl('barberia', 'Barbería', 'belleza', 'Masculina y oscura, para barberías y cuidado del hombre.', {
    template: 'grid', primary: '#f59e0b', accent: '#dc2626', background: '#111111', mode: 'dark', fontHeading: 'Oswald', fontBody: 'Archivo',
    radius: 2, cardStyle: 'border', headerStyle: 'bold', buttonStyle: 'square', pattern: 'diagonal', headingCase: 'upper', imageRatio: 'square', gridColumns: '3',
  }, [
    S.hero('gradient', 'Estilo con filo', 'Productos para barba y cabello.', 'Ver productos'),
    S.products('Productos'),
    S.whatsapp('band', 'Agenda tu corte', 'Escríbenos por WhatsApp para reservar.', 'accent'),
    S.info('compact'),
  ]),
  tpl('unas', 'Uñas y color', 'belleza', 'Divertida y femenina, para esmaltes y accesorios de uñas.', {
    template: 'boutique', primary: '#e11d48', accent: '#fda4af', background: '#fff1f2', fontHeading: 'Josefin Sans', fontBody: 'Quicksand',
    radius: 22, cardStyle: 'shadow', headerStyle: 'centered', buttonStyle: 'pill', pattern: 'dots', imageRatio: 'square', gridColumns: '3',
  }, [
    S.hero('centered', 'Color para tus manos', 'Esmaltes, kits y accesorios.', 'Ver colores', 'soft'),
    S.featured('grid', 'Tendencia'),
    S.products(),
    S.gallery('grid', 'Inspiración'),
    S.info('cards'),
  ]),

  // ── Tecnología ──
  tpl('neon', 'Neón', 'tecnologia', 'Futurista en modo oscuro, con cian y violeta.', {
    template: 'grid', primary: '#22d3ee', accent: '#a855f7', background: '#0a0a14', mode: 'dark', fontHeading: 'Space Grotesk', fontBody: 'Inter',
    radius: 10, cardStyle: 'border', headerStyle: 'split', buttonStyle: 'rounded', pattern: 'grid', imageRatio: 'square', gridColumns: '4',
  }, [
    S.hero('gradient', 'Tecnología que inspira', 'Accesorios y gadgets de última generación.', 'Ver novedades'),
    S.categories('tiles'),
    S.featured('carousel', 'Novedades'),
    S.products('Catálogo'),
    S.benefits('strip', B.tech!),
    S.info('compact'),
  ]),
  tpl('gadgets', 'Gadgets', 'tecnologia', 'Limpia y confiable, en azules, para tiendas de tecnología.', {
    template: 'grid', primary: '#2563eb', accent: '#06b6d4', background: '#f8fafc', fontHeading: 'Lexend', fontBody: 'Inter',
    radius: 14, cardStyle: 'shadow', headerStyle: 'classic', buttonStyle: 'rounded', pattern: 'circles', imageRatio: 'square', gridColumns: '4',
  }, [
    S.announcement('Asesoría gratis por WhatsApp', 'bar', 'primary'),
    S.hero('split', 'Todo para tus equipos', 'Cargadores, audífonos, cables y más.', 'Comprar'),
    S.benefits('icons', B.tech!),
    S.categories('cards'),
    S.products(),
    S.brands('grid'),
    S.faq('accordion', Q.retail!),
    S.info('columns'),
  ]),
  tpl('movil', 'Móvil', 'tecnologia', 'Llamativa, para celulares y accesorios, con fotos verticales.', {
    template: 'grid', primary: '#4f46e5', accent: '#f43f5e', background: '#ffffff', fontHeading: 'Outfit', fontBody: 'Inter',
    radius: 16, cardStyle: 'full-image', headerStyle: 'bold', buttonStyle: 'pill', pattern: 'diagonal', imageRatio: 'portrait', gridColumns: '4',
  }, [
    S.hero('gradient', 'Tu próximo celular', 'Equipos y accesorios con garantía.', 'Ver equipos'),
    S.offers('showcase', 'Oferta destacada'),
    S.products(),
    S.whatsapp('card', '¿No sabes cuál elegir?', 'Te asesoramos según tu presupuesto.', 'soft'),
    S.info('compact'),
  ]),
  tpl('gamer', 'Gamer', 'tecnologia', 'Agresiva y oscura, para videojuegos y periféricos.', {
    template: 'grid', primary: '#84cc16', accent: '#ef4444', background: '#050505', mode: 'dark', fontHeading: 'Syne', fontBody: 'Space Grotesk',
    radius: 0, cardStyle: 'border', headerStyle: 'bold', buttonStyle: 'square', pattern: 'diagonal', headingCase: 'upper', imageRatio: 'landscape', gridColumns: '3',
  }, [
    S.announcement('Nuevos lanzamientos cada semana', 'accent', 'accent'),
    S.hero('image', 'Sube de nivel', 'Consolas, juegos y periféricos.', 'Jugar'),
    S.bestsellers('carousel', 'Lo más jugado'),
    S.products('Catálogo'),
    S.info('compact'),
  ]),

  // ── Hogar y decoración ──
  tpl('nordico', 'Nórdico', 'hogar', 'Escandinava: neutra, luminosa y con fotos horizontales.', {
    template: 'boutique', primary: '#334155', accent: '#d6a77a', background: '#f8f7f4', fontHeading: 'Manrope', fontBody: 'Manrope',
    radius: 6, density: 'spacious', cardStyle: 'minimal', headerStyle: 'minimal', buttonStyle: 'outline', pattern: 'none', imageRatio: 'landscape', gridColumns: '3',
  }, [
    S.hero('minimal', 'Espacios con calma', 'Objetos sencillos para un hogar cálido.', 'Explorar'),
    S.categories('tiles', 'Ambientes'),
    S.products('Productos'),
    S.benefits('strip', B.delivery!),
    S.info('compact'),
  ]),
  tpl('decorarte', 'Decorarte', 'hogar', 'Clásica y cálida, para decoración y regalos para el hogar.', {
    template: 'boutique', primary: '#7c2d12', accent: '#d97706', background: '#fdf8f3', fontHeading: 'Playfair Display', fontBody: 'Work Sans',
    radius: 4, cardStyle: 'border', headerStyle: 'centered', buttonStyle: 'square', pattern: 'waves', imageRatio: 'portrait', gridColumns: '3',
  }, [
    S.hero('editorial', 'Tu casa, tu estilo', 'Decoración con carácter para cada rincón.', 'Ver colección'),
    S.featured('showcase', 'Piezas destacadas'),
    S.banner('split', 'Asesoría de decoración', 'Te ayudamos a elegir por WhatsApp.', 'Pedir asesoría', 'soft'),
    S.products(),
    S.gallery('mosaic', 'Inspiración'),
    S.info('columns'),
  ]),
  tpl('muebles', 'Muebles', 'hogar', 'Sólida y ordenada, para mueblerías y colchones.', {
    template: 'grid', primary: '#44403c', accent: '#ca8a04', background: '#fafaf9', fontHeading: 'Archivo', fontBody: 'Archivo',
    radius: 8, cardStyle: 'shadow', headerStyle: 'split', buttonStyle: 'rounded', pattern: 'grid', imageRatio: 'landscape', gridColumns: '3',
  }, [
    S.hero('image', 'Muebles para vivir', 'Diseño, comodidad y entrega a domicilio.', 'Ver muebles'),
    S.categories('cards'),
    S.products(),
    S.faq('columns', Q.retail!),
    S.info('cards'),
  ]),

  // ── Mascotas ──
  tpl('peludos', 'Peludos', 'mascotas', 'Alegre y redondeada, para tiendas de mascotas.', {
    template: 'grid', primary: '#f97316', accent: '#0ea5e9', background: '#fff7ed', fontHeading: 'Nunito', fontBody: 'Nunito',
    radius: 20, cardStyle: 'shadow', headerStyle: 'bold', buttonStyle: 'pill', pattern: 'circles', imageRatio: 'square', gridColumns: '4',
  }, [
    S.hero('split', 'Todo para tu peludo', 'Concentrado, snacks, juguetes y accesorios.', 'Comprar'),
    S.categories('circles', 'Perros, gatos y más'),
    S.benefits('icons', B.pets!),
    S.products(),
    S.info('columns'),
  ]),
  tpl('veterinaria', 'Veterinaria', 'mascotas', 'Confiable y limpia, para veterinarias y agropecuarias.', {
    template: 'grid', primary: '#0d9488', accent: '#f59e0b', background: '#f0fdfa', fontHeading: 'Lexend', fontBody: 'DM Sans',
    radius: 14, cardStyle: 'border', headerStyle: 'classic', buttonStyle: 'rounded', pattern: 'dots', imageRatio: 'square', gridColumns: '4',
  }, [
    S.announcement('Domicilio de concentrado', 'bar', 'primary'),
    S.hero('gradient', 'Salud para tu mascota', 'Productos veterinarios y alimento.', 'Ver productos'),
    S.products(),
    S.whatsapp('card', '¿Tienes una consulta?', 'Escríbenos y te orientamos.', 'soft'),
    S.info('cards'),
  ]),

  // ── Ferretería y construcción ──
  tpl('ferreteria', 'Ferretería', 'ferreteria', 'Industrial y directa: amarillo, negro y cuadrícula densa.', {
    template: 'grid', primary: '#ca8a04', accent: '#111827', background: '#fffbeb', fontHeading: 'Oswald', fontBody: 'Inter',
    radius: 4, density: 'compact', cardStyle: 'border', headerStyle: 'bold', buttonStyle: 'square', pattern: 'diagonal', headingCase: 'upper', imageRatio: 'square', gridColumns: '5',
  }, [
    S.hero('gradient', 'Todo para tu obra', 'Herramientas, eléctricos, plomería y más.', 'Ver productos'),
    S.categories('tiles'),
    S.products('Catálogo'),
    S.benefits('strip', B.delivery!, 'dark'),
    S.info('compact'),
  ]),
  tpl('obra', 'Obra', 'ferreteria', 'Lista mayorista para materiales de construcción.', {
    template: 'wholesale', primary: '#ea580c', accent: '#1e3a8a', background: '#f8fafc', fontHeading: 'Archivo', fontBody: 'Inter',
    radius: 6, density: 'compact', cardStyle: 'border', headerStyle: 'bold', buttonStyle: 'square', pattern: 'grid', headingCase: 'upper',
  }, [
    S.announcement('Despachos a obra', 'bar', 'dark'),
    S.hero('minimal', 'Materiales de construcción', 'Cotiza y pide por volumen.', 'Ver lista'),
    S.products('Lista de precios'),
    S.faq('columns', Q.wholesale!),
    S.info('compact'),
  ]),

  // ── Distribuidores y mayoristas ──
  tpl('mayorista-pro', 'Mayorista Pro', 'distribuidor', 'Lista compacta y profesional con pedido rápido por cantidades.', {
    template: 'wholesale', primary: '#1d4ed8', accent: '#f59e0b', background: '#ffffff', fontHeading: 'Inter', fontBody: 'Inter',
    radius: 8, density: 'compact', cardStyle: 'border', headerStyle: 'classic', buttonStyle: 'rounded', pattern: 'none',
  }, [
    S.hero('minimal', 'Pedidos mayoristas', 'Precios por volumen y despacho programado.', 'Hacer pedido'),
    S.benefits('strip', B.wholesale!, 'surface'),
    S.products('Lista de productos'),
    S.faq('accordion', Q.wholesale!),
    S.info('compact'),
  ]),
  tpl('express', 'Distribuidora Express', 'distribuidor', 'Ágil y verde, para distribuidoras con rutas de entrega.', {
    template: 'wholesale', primary: '#047857', accent: '#fbbf24', background: '#f8fafc', fontHeading: 'Plus Jakarta Sans', fontBody: 'Inter',
    radius: 10, density: 'compact', cardStyle: 'border', headerStyle: 'bold', buttonStyle: 'rounded', pattern: 'dots',
  }, [
    S.announcement('Toma tu pedido antes de las 4:00 p. m.', 'accent', 'accent'),
    S.hero('gradient', 'Surtimos tu negocio', 'Pide en minutos y recibe en tu ruta.', 'Pedir ahora'),
    S.offers('grid', 'Promociones para tenderos'),
    S.products('Catálogo'),
    S.info('columns'),
  ]),
  tpl('b2b', 'Catálogo B2B', 'distribuidor', 'Sobria y técnica, para catálogos empresariales.', {
    template: 'wholesale', primary: '#334155', accent: '#06b6d4', background: '#ffffff', fontHeading: 'Space Grotesk', fontBody: 'Inter',
    radius: 4, density: 'compact', cardStyle: 'minimal', headerStyle: 'split', buttonStyle: 'square', pattern: 'grid',
  }, [
    S.hero('minimal', 'Catálogo para empresas', 'Referencias, precios por volumen y disponibilidad.', 'Ver catálogo'),
    S.products('Referencias'),
    S.brands('grid', 'Marcas que distribuimos'),
    S.whatsapp('band', '¿Necesitas una cotización?', 'Envíanos tu lista y te respondemos hoy.', 'dark'),
    S.info('compact'),
  ]),
  tpl('abarrotes', 'Abarrotes', 'distribuidor', 'Popular y vistosa, para abarrotes y víveres al por mayor.', {
    template: 'wholesale', primary: '#b91c1c', accent: '#facc15', background: '#fffbeb', fontHeading: 'Rubik', fontBody: 'Inter',
    radius: 8, density: 'compact', cardStyle: 'border', headerStyle: 'bold', buttonStyle: 'rounded', pattern: 'diagonal', headingCase: 'upper',
  }, [
    S.hero('gradient', 'Víveres al por mayor', 'Precios especiales para tiendas y restaurantes.', 'Ver precios'),
    S.categories('chips'),
    S.products('Lista de precios'),
    S.benefits('icons', B.wholesale!),
    S.info('compact'),
  ]),

  // ── Artesanías ──
  tpl('hecho-a-mano', 'Hecho a mano', 'artesanias', 'Terrosa y honesta, para artesanías y productos de autor.', {
    template: 'boutique', primary: '#9a3412', accent: '#0f766e', background: '#fbf6ee', fontHeading: 'Fraunces', fontBody: 'Nunito',
    radius: 14, cardStyle: 'border', headerStyle: 'centered', buttonStyle: 'pill', pattern: 'waves', imageRatio: 'portrait', gridColumns: '3',
  }, [
    S.hero('editorial', 'Hecho a mano en Colombia', 'Piezas únicas de artesanos locales.', 'Ver piezas'),
    S.benefits('icons', B.handmade!),
    S.products('Colección'),
    S.gallery('mosaic', 'El taller'),
    S.info('cards'),
  ]),
  tpl('tejidos', 'Tejidos', 'artesanias', 'Colorida y textil, para mochilas, tejidos y bisutería.', {
    template: 'boutique', primary: '#7e22ce', accent: '#f59e0b', background: '#faf5ff', fontHeading: 'Josefin Sans', fontBody: 'Lora',
    radius: 10, cardStyle: 'shadow', headerStyle: 'classic', buttonStyle: 'rounded', pattern: 'diagonal', imageRatio: 'square', gridColumns: '3',
  }, [
    S.hero('split', 'Tradición tejida', 'Mochilas y accesorios llenos de color.', 'Comprar'),
    S.featured('carousel', 'Nuevas piezas'),
    S.products(),
    S.whatsapp('card', 'Pedidos por encargo', 'Elige colores y diseño a tu gusto.', 'soft'),
    S.info('columns'),
  ]),

  // ── Salud y bienestar ──
  tpl('drogueria', 'Droguería', 'salud', 'Clara y confiable, para droguerías y tiendas naturistas.', {
    template: 'grid', primary: '#0284c7', accent: '#22c55e', background: '#f8fafc', fontHeading: 'Lexend', fontBody: 'Inter',
    radius: 12, density: 'compact', cardStyle: 'border', headerStyle: 'classic', buttonStyle: 'rounded', pattern: 'none', imageRatio: 'square', gridColumns: '5',
  }, [
    S.announcement('Domicilios en tu zona', 'bar', 'primary'),
    S.hero('minimal', 'Tu salud, a domicilio', 'Cuidado personal, vitaminas y más.', 'Ver productos'),
    S.categories('chips'),
    S.products(),
    S.benefits('strip', B.health!, 'surface'),
    S.info('compact'),
  ]),
  tpl('bienestar', 'Bienestar', 'salud', 'Suave y equilibrada, para suplementos y vida sana.', {
    template: 'grid', primary: '#059669', accent: '#a78bfa', background: '#f5fdf9', fontHeading: 'Outfit', fontBody: 'Nunito',
    radius: 20, cardStyle: 'shadow', headerStyle: 'centered', buttonStyle: 'pill', pattern: 'circles', imageRatio: 'square', gridColumns: '3',
  }, [
    S.hero('split', 'Siéntete bien', 'Suplementos, snacks saludables y bienestar.', 'Explorar'),
    S.benefits('cards', B.health!),
    S.bestsellers('grid', 'Favoritos'),
    S.products(),
    S.faq('accordion', Q.retail!),
    S.info('cards'),
  ]),

  // ── Deportes y fitness ──
  tpl('cancha', 'Cancha', 'deportes', 'Deportiva y enérgica, con tipografía condensada.', {
    template: 'grid', primary: '#dc2626', accent: '#111827', background: '#ffffff', fontHeading: 'Oswald', fontBody: 'Rubik',
    radius: 6, cardStyle: 'full-image', headerStyle: 'bold', buttonStyle: 'square', pattern: 'diagonal', headingCase: 'upper', imageRatio: 'portrait', gridColumns: '4',
  }, [
    S.hero('image', 'Juega en serio', 'Uniformes, balones y accesorios.', 'Equiparme'),
    S.categories('tiles', 'Deportes'),
    S.products(),
    S.info('compact'),
  ]),
  tpl('fitness', 'Fitness', 'deportes', 'Oscura e intensa, para ropa deportiva y suplementos.', {
    template: 'grid', primary: '#f97316', accent: '#22d3ee', background: '#0f0f10', mode: 'dark', fontHeading: 'Archivo', fontBody: 'Inter',
    radius: 10, cardStyle: 'border', headerStyle: 'split', buttonStyle: 'rounded', pattern: 'grid', headingCase: 'upper', imageRatio: 'square', gridColumns: '4',
  }, [
    S.announcement('Asesoría para tu plan de entrenamiento', 'bar', 'primary'),
    S.hero('gradient', 'Sin excusas', 'Ropa, accesorios y suplementos para entrenar.', 'Comprar'),
    S.bestsellers('carousel', 'Lo más vendido'),
    S.products(),
    S.info('compact'),
  ]),

  // ── Niños y bebés ──
  tpl('jugueteria', 'Juguetería', 'ninos', 'Multicolor y divertida, para juguetes y papelería.', {
    template: 'grid', primary: '#7c3aed', accent: '#facc15', background: '#fefce8', fontHeading: 'Rubik', fontBody: 'Nunito',
    radius: 24, cardStyle: 'shadow', headerStyle: 'bold', buttonStyle: 'pill', pattern: 'circles', imageRatio: 'square', gridColumns: '4',
  }, [
    S.hero('gradient', 'A jugar', 'Juguetes para todas las edades.', 'Ver juguetes'),
    S.categories('circles', 'Por edad'),
    S.offers('carousel', 'Ofertas'),
    S.products(),
    S.info('columns'),
  ]),
  tpl('bebes', 'Bebés', 'ninos', 'Tierna y calmada, para ropa y artículos de bebé.', {
    template: 'boutique', primary: '#0ea5e9', accent: '#f9a8d4', background: '#f8fbff', fontHeading: 'Quicksand', fontBody: 'Nunito',
    radius: 22, cardStyle: 'minimal', headerStyle: 'centered', buttonStyle: 'pill', pattern: 'dots', imageRatio: 'square', gridColumns: '3',
  }, [
    S.hero('centered', 'Pequeños momentos', 'Ropa suave y artículos para tu bebé.', 'Comprar', 'soft'),
    S.featured('grid', 'Recién llegados'),
    S.products(),
    S.benefits('icons', B.fashion!),
    S.info('cards'),
  ]),

  // ── Flores y regalos ──
  tpl('floristeria', 'Floristería', 'regalos', 'Romántica y fresca, para arreglos florales.', {
    template: 'boutique', primary: '#be123c', accent: '#15803d', background: '#fff7f7', fontHeading: 'Playfair Display', fontBody: 'Quicksand',
    radius: 16, cardStyle: 'shadow', headerStyle: 'centered', buttonStyle: 'pill', pattern: 'circles', imageRatio: 'portrait', gridColumns: '3',
  }, [
    S.announcement('Entregas el mismo día en la ciudad', 'bar', 'primary'),
    S.hero('split', 'Flores que hablan por ti', 'Arreglos para cada ocasión.', 'Enviar flores'),
    S.categories('circles', 'Ocasiones'),
    S.products('Arreglos'),
    S.benefits('icons', B.gifts!),
    S.info('compact'),
  ]),
  tpl('detalles', 'Detalles', 'regalos', 'Festiva y cercana, para anchetas, desayunos sorpresa y regalos.', {
    template: 'grid', primary: '#db2777', accent: '#f59e0b', background: '#fffafc', fontHeading: 'Josefin Sans', fontBody: 'Nunito',
    radius: 18, cardStyle: 'full-image', headerStyle: 'classic', buttonStyle: 'pill', pattern: 'waves', imageRatio: 'square', gridColumns: '3',
  }, [
    S.hero('gradient', 'Sorprende a quien quieres', 'Desayunos sorpresa, anchetas y detalles.', 'Elegir detalle'),
    S.bestsellers('grid', 'Los más regalados'),
    S.whatsapp('band', 'Personaliza tu regalo', 'Cuéntanos la ocasión y lo armamos.', 'accent'),
    S.products(),
    S.info('cards'),
  ]),

  // ── Licores y bebidas ──
  tpl('licorera', 'Licorera', 'licores', 'Nocturna y elegante, para licoreras y vinos.', {
    template: 'grid', primary: '#b45309', accent: '#fbbf24', background: '#0f0d0b', mode: 'dark', fontHeading: 'Playfair Display', fontBody: 'Montserrat',
    radius: 4, cardStyle: 'border', headerStyle: 'centered', buttonStyle: 'square', pattern: 'none', headingCase: 'upper', imageRatio: 'portrait', gridColumns: '4',
  }, [
    S.announcement('Venta exclusiva para mayores de 18 años', 'bar', 'accent'),
    S.hero('centered', 'Para brindar', 'Vinos, licores y mezclas a domicilio.', 'Ver licores'),
    S.categories('chips'),
    S.products(),
    S.info('compact'),
  ]),
  tpl('cerveceria', 'Cervecería', 'licores', 'Artesanal y relajada, para cervezas y bebidas.', {
    template: 'grid', primary: '#b45309', accent: '#1f2937', background: '#fffbeb', fontHeading: 'Bricolage Grotesque', fontBody: 'Work Sans',
    radius: 8, cardStyle: 'shadow', headerStyle: 'bold', buttonStyle: 'rounded', pattern: 'diagonal', headingCase: 'upper', imageRatio: 'portrait', gridColumns: '4',
  }, [
    S.announcement('Venta exclusiva para mayores de 18 años', 'bar', 'dark'),
    S.hero('image', 'Cerveza artesanal', 'Estilos de temporada, bien fríos a tu puerta.', 'Ver cervezas'),
    S.featured('carousel', 'De temporada'),
    S.products(),
    S.info('columns'),
  ]),

  // ── Uso general ──
  tpl('clasico', 'Clásico', 'general', 'Equilibrada y versátil: funciona para cualquier negocio.', {
    template: 'grid', primary: '#4f46e5', accent: '#f59e0b', background: '#ffffff', fontHeading: 'Plus Jakarta Sans', fontBody: 'Inter',
  }, [
    S.hero('gradient', 'Bienvenido', 'Pide fácil y rápido.', 'Ver productos'),
    S.categories('chips'),
    S.featured('grid'),
    S.offers('grid'),
    S.products(),
    S.info('columns'),
  ]),
  tpl('nocturno', 'Nocturno', 'general', 'Modo oscuro elegante con violetas y rosados.', {
    template: 'grid', primary: '#a78bfa', accent: '#f472b6', background: '#0b0f17', mode: 'dark', fontHeading: 'Sora', fontBody: 'Inter',
    radius: 14, cardStyle: 'shadow', headerStyle: 'split', buttonStyle: 'pill', pattern: 'circles', imageRatio: 'square', gridColumns: '4',
  }, [
    S.hero('gradient', 'Bienvenido', 'Descubre lo que tenemos para ti.', 'Explorar'),
    S.featured('carousel'),
    S.products(),
    S.testimonials('cards'),
    S.info('cards'),
  ]),
  tpl('colorido', 'Colorido', 'general', 'Expresiva y juvenil, con tipografía de personalidad.', {
    template: 'grid', primary: '#f43f5e', accent: '#8b5cf6', background: '#fffbeb', fontHeading: 'Bricolage Grotesque', fontBody: 'DM Sans',
    radius: 20, cardStyle: 'full-image', headerStyle: 'bold', buttonStyle: 'pill', pattern: 'waves', imageRatio: 'square', gridColumns: '3',
  }, [
    S.announcement('Pide por WhatsApp o aquí en la tienda', 'accent', 'accent'),
    S.hero('split', 'Hola, qué bueno verte', 'Elige, pide y recibe sin complicaciones.', 'Empezar'),
    S.categories('cards'),
    S.products(),
    S.whatsapp('card', '¿Hablamos?', 'Te respondemos por WhatsApp.', 'soft'),
    S.info('columns'),
  ]),
  tpl('emprendedor', 'Emprendedor', 'general', 'Profesional y cercana, ideal para empezar a vender en línea.', {
    template: 'grid', primary: '#0f766e', accent: '#f59e0b', background: '#ffffff', fontHeading: 'Manrope', fontBody: 'Inter',
    radius: 12, cardStyle: 'shadow', headerStyle: 'classic', buttonStyle: 'rounded', pattern: 'dots', imageRatio: 'square', gridColumns: '4',
  }, [
    S.hero('split', 'Bienvenido a mi tienda', 'Productos hechos con dedicación.', 'Ver productos'),
    S.benefits('icons', B.delivery!),
    S.featured('grid'),
    S.products(),
    S.faq('accordion', Q.retail!),
    S.info('columns'),
  ]),
];

/** Plantilla recomendada por tipo de negocio (registro y onboarding). */
export const TEMPLATE_BY_BUSINESS: Record<string, string> = {
  RETAIL: 'barrio',
  RESTAURANT: 'sabor-casero',
  FASHION: 'atelier',
  DISTRIBUTOR: 'mayorista-pro',
  SERVICES: 'emprendedor',
  OTHER: 'clasico',
};

/** Diseño inicial de una tienda nueva según su tipo de negocio. */
export function initialDesign(businessType: string | null | undefined): { tokens: ThemeTokens; sections: StoreSection[] } {
  const t = findTemplate(TEMPLATE_BY_BUSINESS[businessType ?? ''] ?? 'clasico') ?? STORE_TEMPLATES[0]!;
  return applyTemplate(t, { tokens: themeTokensSchema.parse({}), sections: [] });
}

export function findTemplate(id: string): StoreTemplate | undefined {
  return STORE_TEMPLATES.find((t) => t.id === id);
}

/** Campos de contenido que el comercio ya escribió y que se conservan al cambiar de plantilla. */
const CONTENT_KEYS = ['title', 'subtitle', 'ctaLabel', 'mediaKey', 'mediaUrl', 'endsAt', 'items'] as const;

export interface ApplyTemplateOptions {
  /** Conserva los colores de marca actuales (principal, acento, fondo). */
  keepColors?: boolean;
  /** Conserva textos, imágenes y elementos de las secciones del mismo tipo. */
  keepContent?: boolean;
}

/**
 * Aplica una plantilla al diseño actual. Las secciones del comercio que la plantilla no usa se
 * conservan ocultas (nada se pierde). Función pura: la usan el panel y el API.
 */
export function applyTemplate<S extends StoreSection>(
  template: StoreTemplate,
  current: { tokens: ThemeTokens; sections: S[] },
  opts: ApplyTemplateOptions = {},
): { tokens: ThemeTokens; sections: S[] } {
  const tokens = themeTokensSchema.parse({
    ...template.tokens,
    preset: template.id,
    showWhatsappButton: current.tokens.showWhatsappButton,
    ...(opts.keepColors ? { primary: current.tokens.primary, accent: current.tokens.accent, background: current.tokens.background } : {}),
  });
  const used = new Set<string>();
  const sections = template.sections.map((ts) => {
    const out = { ...ts } as S;
    if (opts.keepContent) {
      const cur = current.sections.find((c) => c.type === ts.type && !used.has(c.id));
      if (cur) {
        used.add(cur.id);
        const rec = out as unknown as Record<string, unknown>;
        for (const k of CONTENT_KEYS) {
          const v = (cur as unknown as Record<string, unknown>)[k];
          if (v !== undefined && v !== null && !(Array.isArray(v) && v.length === 0) && v !== '') rec[k] = v;
        }
      }
    }
    return out;
  });
  const ids = new Set(sections.map((s) => s.id));
  for (const cur of current.sections) {
    if (sections.length >= 20) break;
    if (used.has(cur.id) || (!opts.keepContent && !hasContent(cur))) continue;
    if (opts.keepContent || hasContent(cur)) {
      let id = cur.id;
      for (let n = 2; ids.has(id); n++) id = `${cur.type}-${n}`.slice(0, 40);
      ids.add(id);
      sections.push({ ...cur, id, enabled: false });
    }
  }
  return { tokens, sections };
}

/** ¿La sección tiene contenido propio del comercio (imagen o elementos) que no conviene perder? */
function hasContent(s: StoreSection): boolean {
  return !!s.mediaKey || !!s.items?.some((i) => i.mediaKey || i.author);
}
