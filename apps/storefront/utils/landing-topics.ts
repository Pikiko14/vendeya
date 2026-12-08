/**
 * Páginas de soluciones (SEO) del sitio principal: una por intención de búsqueda.
 * Regla: todo lo que se afirma aquí lo hace el producto hoy. Sin cifras, clientes ni reseñas inventadas.
 * Cada página tiene título (≤ 65 caracteres), descripción (≤ 160), un H1 con la palabra clave,
 * contenido útil, preguntas frecuentes (FAQPage) y enlaces a las demás soluciones.
 */

export type ShotName = 'dashboard' | 'catalog' | 'design' | 'chat' | 'opspos' | 'inventory' | 'accounting' | 'campaigns' | 'einvoicing';

export interface TopicSection {
  h2: string;
  paragraphs: string[];
  bullets?: string[];
  shot?: { name: ShotName; alt: string; w?: number; h?: number };
}

export interface LandingTopic {
  slug: string;
  /** Texto del enlace interno (ancla con la palabra clave). */
  linkText: string;
  /** Frase corta para la tarjeta en la página de inicio. */
  teaser: string;
  metaTitle: string;
  metaDescription: string;
  eyebrow: string;
  h1: string;
  lead: string;
  hero: { name: ShotName; alt: string; w?: number; h?: number };
  sections: TopicSection[];
  steps: Array<{ title: string; text: string }>;
  faqs: Array<{ q: string; a: string }>;
  related: string[];
  /** Fecha de la última revisión del contenido (lastmod del sitemap). */
  updated: string;
}

export const LANDING_TOPICS: LandingTopic[] = [
  {
    slug: 'catalogo-digital',
    linkText: 'Catálogo digital gratis',
    teaser: 'Tu tienda en línea con fotos, precios y pedidos por WhatsApp, lista en minutos.',
    metaTitle: 'Catálogo digital gratis para tu negocio, con pedidos por WhatsApp',
    metaDescription:
      'Crea gratis el catálogo digital de tu negocio: productos con foto y precio, tu marca, un enlace para compartir y pedidos que llegan a tu WhatsApp. Hecho en Colombia.',
    eyebrow: 'Catálogo digital',
    h1: 'Catálogo digital gratis para tu negocio, con pedidos directo a tu WhatsApp',
    lead: 'Muestra tus productos con foto, precio y disponibilidad en una tienda en línea con tu marca. Tus clientes eligen, arman el pedido y te llega ordenado, sin mandar fotos una por una por el chat.',
    hero: { name: 'design', alt: 'Editor del catálogo digital de VendeYa con la vista previa de la tienda en un celular' },
    sections: [
      {
        h2: '¿Qué es un catálogo digital y por qué lo necesitas?',
        paragraphs: [
          'Un catálogo digital es una página web con todos tus productos, sus fotos, precios, tallas o presentaciones. En lugar de enviar fotos y precios uno por uno a cada cliente, compartes un solo enlace y el cliente ve todo lo que vendes, desde el celular y a cualquier hora.',
          'Con VendeYa ese catálogo es también una tienda en línea: el cliente agrega productos al carrito, elige si recoge o le llevas a domicilio, escoge cómo pagar y el pedido te llega completo, con el total calculado.',
        ],
        bullets: [
          'Productos con fotos, variantes (talla, color, presentación) y precio de oferta',
          'Categorías con imagen, buscador y productos destacados',
          'Disponibilidad real: se descuenta del inventario y muestra cuando algo está agotado',
          'Domicilios por zona con su costo, y recoger en tienda',
        ],
      },
      {
        h2: 'Diseño profesional sin saber de diseño',
        paragraphs: [
          'Eliges una de las más de 60 plantillas (moda, restaurantes, belleza, mercado, tecnología, ferretería y más) y la ajustas a tu marca: logo, colores, letras, banners y el orden de las secciones. Ves cada cambio antes de publicarlo.',
          'Si prefieres, la inteligencia artificial te propone una tienda completa con tus productos reales, tus domicilios y tus medios de pago, lista para revisar y publicar.',
        ],
        shot: { name: 'catalog', alt: 'Catálogo digital de una tienda de ejemplo visto en un celular', w: 780, h: 1600 },
      },
      {
        h2: 'Comparte tu catálogo en WhatsApp, Instagram y Facebook',
        paragraphs: [
          'Tu catálogo tiene un enlace propio que puedes poner en la biografía de Instagram, en el estado de WhatsApp o en tus publicaciones. En los planes que lo incluyen también puedes usar tu propio dominio, como tutienda.com.',
          'Cada producto tiene su propia página, lista para que Google la encuentre y para que se vea bien con foto y precio cuando la compartes en un chat.',
        ],
      },
      {
        h2: 'Recibe pagos como pagan en Colombia',
        paragraphs: [
          'Muestras los medios de pago que aceptas: Nequi, Bre-B, Daviplata, transferencia, contraentrega y, en los planes con pagos en línea, tarjeta y PSE con Wompi. El pedido queda registrado con el medio que eligió el cliente.',
        ],
      },
    ],
    steps: [
      { title: 'Crea tu cuenta gratis', text: 'Te registras con tu correo y eliges una plantilla para tu tipo de negocio.' },
      { title: 'Sube tus productos', text: 'Uno a uno con su foto, o todos de una vez desde un archivo de Excel.' },
      { title: 'Comparte tu enlace', text: 'Ponlo en WhatsApp, Instagram y Facebook. Los pedidos te llegan ordenados.' },
    ],
    faqs: [
      {
        q: '¿El catálogo digital es gratis?',
        a: 'Sí. Puedes crear y publicar tu catálogo con el plan gratis, sin tarjeta de crédito. Cuando necesites más productos o funciones, cambias de plan desde tu panel.',
      },
      {
        q: '¿Cuál es la diferencia con el catálogo de WhatsApp Business?',
        a: 'El catálogo de VendeYa es una tienda completa: carrito, domicilios por zona, medios de pago, inventario que se descuenta solo, diseño con tu marca y su propio enlace para Google y redes. El pedido te llega con el total calculado.',
      },
      {
        q: '¿Puedo subir mis productos desde Excel?',
        a: 'Sí. Puedes importar todos tus productos desde un archivo de Excel con nombre, precio, categoría y variantes, y luego agregar las fotos.',
      },
      {
        q: '¿Necesito una página web o un dominio?',
        a: 'No. Tu catálogo queda en línea con un enlace de VendeYa. Si ya tienes dominio propio, puedes conectarlo en los planes que lo incluyen.',
      },
    ],
    related: ['vender-por-internet', 'emprendedores', 'software-pos'],
    updated: '2026-12-08',
  },
  {
    slug: 'vender-por-internet',
    linkText: 'Vender por internet',
    teaser: 'Tienda en línea, WhatsApp y pagos digitales para vender todos los días.',
    metaTitle: 'Cómo vender por internet en Colombia: tienda en línea y WhatsApp',
    metaDescription:
      'Empieza a vender por internet en Colombia: tienda en línea gratis, pedidos por WhatsApp, pagos con Nequi, Bre-B y Wompi, domicilios e inventario en un solo lugar.',
    eyebrow: 'Vender por internet',
    h1: 'Vende por internet en Colombia con tu tienda en línea y tu WhatsApp',
    lead: 'Pasa de responder chats uno por uno a recibir pedidos ordenados. Tu tienda en línea, tus conversaciones de WhatsApp, tus pagos y tu inventario trabajan juntos, aunque también vendas en tu local.',
    hero: { name: 'dashboard', alt: 'Panel de VendeYa con las ventas del día, los pedidos en línea y los chats de WhatsApp' },
    sections: [
      {
        h2: 'Lo que necesitas para vender por internet',
        paragraphs: [
          'Para vender en línea de forma ordenada necesitas cuatro cosas: un lugar donde el cliente vea tus productos y precios, una forma fácil de pedir, medios de pago que la gente use y control de lo que tienes en inventario. VendeYa te da las cuatro desde el primer día.',
        ],
        bullets: [
          'Tienda en línea con tu marca y un enlace para compartir',
          'Pedidos que llegan completos: productos, dirección, domicilio y medio de pago',
          'Nequi, Bre-B, Daviplata, transferencia, contraentrega y pagos en línea con Wompi',
          'Inventario que se descuenta solo, también con lo que vendes en el local',
        ],
      },
      {
        h2: 'WhatsApp como canal de ventas, sin perder pedidos',
        paragraphs: [
          'Conectas tu número de WhatsApp y atiendes todos los chats desde el panel. Un asistente responde las preguntas de siempre (horarios, domicilios, precios) y te pasa la conversación cuando el cliente quiere hablar con una persona.',
          'Desde el mismo chat creas el pedido, y según tu plan varias personas pueden atender el mismo número con etiquetas, notas internas y respuestas rápidas.',
        ],
        shot: { name: 'chat', alt: 'Chat Center de VendeYa con conversaciones de WhatsApp y un pedido creado desde el chat' },
      },
      {
        h2: 'Vuelve a venderle a quien ya te compró',
        paragraphs: [
          'Con las campañas envías promociones por WhatsApp a tus clientes según lo que compraron o la zona donde viven, solo a quienes aceptaron recibirlas, y ves los resultados de cada envío.',
        ],
      },
      {
        h2: 'En línea y en tu local, con el mismo inventario',
        paragraphs: [
          'Si además vendes en mostrador, la caja (POS) y la tienda en línea comparten el inventario. Así no vendes por internet algo que ya se acabó en el local, y sabes cuánto vendiste por cada canal.',
        ],
      },
    ],
    steps: [
      { title: 'Arma tu tienda', text: 'Crea tu cuenta gratis, elige una plantilla y sube tus productos.' },
      { title: 'Conecta tu WhatsApp', text: 'Atiende los chats desde el panel y deja que el asistente responda lo de siempre.' },
      { title: 'Comparte y despacha', text: 'Publica tu enlace en redes y despacha los pedidos que llegan ordenados.' },
    ],
    faqs: [
      {
        q: '¿Cuánto cuesta empezar a vender por internet?',
        a: 'Puedes empezar gratis: el plan gratis incluye tu tienda en línea y los pedidos. Los planes pagos agregan funciones como pagos en línea, más productos, campañas, punto de venta y facturación electrónica.',
      },
      {
        q: '¿Qué medios de pago puedo recibir?',
        a: 'Nequi, Bre-B, Daviplata, transferencia y contraentrega en todos los planes, y pagos en línea con tarjeta y PSE a través de Wompi en los planes que lo incluyen.',
      },
      {
        q: '¿Cómo manejo los domicilios?',
        a: 'Defines tus zonas de entrega con su costo y pedido mínimo. El cliente ve el costo del domicilio antes de confirmar, y también puede elegir recoger en tu local.',
      },
      {
        q: '¿Tengo que facturar electrónicamente lo que vendo por internet?',
        a: 'Si estás obligado a facturar, VendeYa te permite emitir la factura electrónica desde el mismo pedido en los planes que incluyen facturación DIAN.',
      },
    ],
    related: ['catalogo-digital', 'emprendedores', 'software-contable'],
    updated: '2026-12-08',
  },
  {
    slug: 'software-pos',
    linkText: 'Sistema POS para tu negocio',
    teaser: 'Caja rápida que sigue vendiendo sin internet, con arqueo y cierre de caja.',
    metaTitle: 'Sistema POS para tiendas: punto de venta que funciona sin internet',
    metaDescription:
      'Sistema POS para tiendas y restaurantes en Colombia: vende sin internet, con lector de código de barras, pago mixto, cierre de caja, inventario y factura DIAN.',
    eyebrow: 'Punto de venta (POS)',
    h1: 'Sistema POS para tu tienda: un punto de venta que sigue vendiendo sin internet',
    lead: 'Vende en el mostrador desde el computador, la tableta o el celular. Si se cae la conexión sigues cobrando, y las ventas se sincronizan solas cuando vuelve, sin duplicarse.',
    hero: { name: 'opspos', alt: 'Pantalla de venta del sistema POS de VendeYa con productos y el carrito de la venta', w: 2560, h: 1600 },
    sections: [
      {
        h2: 'Un POS hecho para el mostrador colombiano',
        paragraphs: [
          'El punto de venta de VendeYa está pensado para la tienda de barrio, el minimercado, la boutique, la ferretería y el restaurante: cobras rápido, das el cambio exacto y aceptas los medios de pago que usan tus clientes.',
        ],
        bullets: [
          'Búsqueda rápida y lector de código de barras',
          'Pago mixto: parte en efectivo, parte en Nequi, Bre-B o datáfono, con cálculo del cambio',
          'Precios por unidad, paquete o caja según cómo vendas cada producto',
          'Impuesto a las bolsas plásticas calculado solo en cada venta',
        ],
      },
      {
        h2: 'Funciona aunque se caiga el internet',
        paragraphs: [
          'El POS guarda en el equipo el catálogo, los precios y las ventas pendientes. Si la conexión se cae, la caja sigue funcionando normalmente. Cuando vuelve, todo se envía al servidor y se descuenta del inventario una sola vez.',
          'Esto importa en los barrios y municipios donde la señal falla o el internet se va con la lluvia: no pierdes ventas ni tienes que volver al cuaderno mientras regresa la conexión, y al final del día las cuentas cuadran.',
        ],
      },
      {
        h2: 'Apertura, arqueo y cierre de caja sin cuadernos',
        paragraphs: [
          'Abres la caja con la base, registras entradas y salidas de dinero y al final del turno haces el arqueo: el sistema te dice cuánto debería haber por cada medio de pago y te muestra faltantes o sobrantes. El cierre queda guardado y, si lo usas, pasa solo a la contabilidad.',
        ],
        shot: { name: 'dashboard', alt: 'Resumen de ventas del día por caja y medio de pago en VendeYa' },
      },
      {
        h2: 'Inventario, varias sedes y factura electrónica',
        paragraphs: [
          'Cada venta descuenta el inventario de la sede donde se hizo. Ves existencias por sede, recibes alertas de stock bajo y, en los planes que lo incluyen, emites el documento POS electrónico o la factura electrónica ante la DIAN desde la misma venta.',
        ],
      },
    ],
    steps: [
      { title: 'Carga tus productos', text: 'Importa tu lista desde Excel con códigos de barras y precios.' },
      { title: 'Abre la caja', text: 'Desde el computador, la tableta o el celular, con la base del día.' },
      { title: 'Vende y cierra', text: 'Cobra, haz el arqueo al final del turno y revisa el resumen.' },
    ],
    faqs: [
      {
        q: '¿El sistema POS funciona sin internet?',
        a: 'Sí. La caja guarda los productos y precios en el equipo y sigue vendiendo sin conexión. Las ventas se sincronizan solas, sin duplicarse, cuando vuelve el internet.',
      },
      {
        q: '¿Necesito comprar un equipo especial?',
        a: 'No. Funciona en el navegador de un computador, una tableta o un celular. Puedes conectar un lector de código de barras como el que ya usas.',
      },
      {
        q: '¿Puedo emitir el documento POS electrónico de la DIAN?',
        a: 'Sí, en los planes que incluyen facturación electrónica. Desde la venta emites el documento POS electrónico o la factura electrónica si el cliente la pide.',
      },
      {
        q: '¿Sirve si tengo varias sedes o cajas?',
        a: 'Sí. Cada sede tiene su inventario y sus cajas, y desde el panel ves las ventas y el cierre de cada una. La cantidad de sedes depende del plan.',
      },
    ],
    related: ['software-contable', 'vender-por-internet', 'catalogo-digital'],
    updated: '2026-12-08',
  },
  {
    slug: 'software-contable',
    linkText: 'Contabilidad automática',
    teaser: 'Cada venta, compra y gasto se contabiliza solo, con impuestos y reportes.',
    metaTitle: 'Software contable para pymes: contabilidad automática en Colombia',
    metaDescription:
      'Software contable para pymes y comercios de Colombia: ventas, compras y cierres de caja se contabilizan solos con el PUC, más IVA, retención e ICA.',
    eyebrow: 'Contabilidad',
    h1: 'Software contable para pymes: una contabilidad que se hace sola con cada venta',
    lead: 'No tienes que saber de contabilidad para tenerla al día. Cada venta, compra, gasto y cierre de caja se convierte en su movimiento contable, y tú lo ves en palabras sencillas: cuánto vendiste, cuánto te costó y cuánto ganaste.',
    hero: { name: 'accounting', alt: 'Resumen contable del mes en VendeYa con ventas, costos, ganancia y dinero en caja y bancos' },
    sections: [
      {
        h2: 'Contabilidad automática, conectada con tu negocio',
        paragraphs: [
          'La mayoría de los comercios lleva las ventas en un sistema y la contabilidad en otro, y alguien tiene que digitar todo dos veces. En VendeYa las ventas en línea, las del punto de venta, las compras a proveedores, los gastos y los ajustes de inventario se contabilizan solos, una sola vez y sin duplicarse.',
        ],
        bullets: [
          'Plan único de cuentas (PUC) colombiano listo, con nombres sencillos',
          'Marco NIIF para pymes y microempresas',
          'Comprobantes que no se editan: se reversan, como debe ser',
          'Modo contador con códigos PUC y libros para tu contador',
        ],
      },
      {
        h2: 'Compras, gastos y facturas de proveedores',
        paragraphs: [
          'Registras tus compras y gastos, o recibes la factura electrónica del proveedor y VendeYa la convierte en una compra con su IVA y sus retenciones. La mercancía entra al inventario con su costo y la cuenta por pagar queda al día.',
        ],
      },
      {
        h2: 'Impuestos: IVA, retención en la fuente, ICA y calendario',
        paragraphs: [
          'VendeYa te ayuda a preparar tus impuestos con lo que ya registraste: IVA por pagar, retención en la fuente, ICA por municipio, impuesto al consumo, bolsas plásticas y Régimen SIMPLE. Un calendario tributario te recuerda qué presentar y cuándo, según tu NIT.',
          'Los valores tributarios (UVT, tarifas y topes) se actualizan por año con su fuente oficial. Aun así, te recomendamos que tu contador revise y apruebe la configuración y las declaraciones.',
        ],
      },
      {
        h2: 'Reportes claros para ti y para tu contador',
        paragraphs: [
          'Ves el resumen del mes en lenguaje sencillo y descargas en Excel el balance de prueba y los libros para tu contador. Él puede entrar con su propio usuario de contador, sin ver el resto de tu panel.',
        ],
        shot: { name: 'einvoicing', alt: 'Facturas electrónicas emitidas ante la DIAN desde VendeYa' },
      },
    ],
    steps: [
      { title: 'Activa la contabilidad', text: 'Un asistente te guía con tus datos fiscales y los saldos con que empiezas.' },
      { title: 'Vende como siempre', text: 'Ventas, compras, gastos y cierres de caja se contabilizan solos.' },
      { title: 'Revisa y comparte', text: 'Mira el resumen del mes y descarga los reportes para tu contador.' },
    ],
    faqs: [
      {
        q: '¿Necesito saber de contabilidad para usarlo?',
        a: 'No. La contabilidad se hace sola con cada operación y la ves en palabras sencillas. Para el detalle técnico existe el modo contador, con códigos PUC y comprobantes.',
      },
      {
        q: '¿Reemplaza a mi contador?',
        a: 'No. Le ahorra a tu contador la digitación y le entrega la información ordenada. Te recomendamos que él revise la configuración, los cierres de mes y las declaraciones.',
      },
      {
        q: '¿Maneja retención en la fuente e ICA?',
        a: 'Sí. Calcula la retención en la fuente en compras y ventas, el ICA por municipio y sede, el IVA, el impuesto al consumo y el Régimen SIMPLE, con un calendario tributario según tu NIT.',
      },
      {
        q: '¿En qué plan está la contabilidad?',
        a: 'La contabilidad automática está incluida en los planes que tienen la función de contabilidad. Puedes ver cuáles en la sección de precios.',
      },
    ],
    related: ['software-pos', 'vender-por-internet', 'emprendedores'],
    updated: '2026-12-08',
  },
  {
    slug: 'emprendedores',
    linkText: 'App para emprendedores',
    teaser: 'Empieza gratis desde el celular y vende por Instagram y WhatsApp.',
    metaTitle: 'App para emprendedores: vende por internet gratis desde el celular',
    metaDescription:
      'La app para emprendedores en Colombia: crea gratis tu tienda en línea desde el celular, vende por Instagram y WhatsApp, recibe pagos por Nequi y controla tus ventas.',
    eyebrow: 'Emprendedores',
    h1: 'La app para emprendedores que quieren vender por internet, gratis y desde el celular',
    lead: 'Si vendes por Instagram, WhatsApp o Facebook, VendeYa ordena tu emprendimiento: un catálogo con tu marca, pedidos que llegan completos, pagos por Nequi y Bre-B, y cuentas claras de lo que vendes y lo que ganas.',
    hero: { name: 'catalog', alt: 'Tienda en línea de un emprendimiento vista en un celular', w: 780, h: 1600 },
    sections: [
      {
        h2: 'De los mensajes sueltos a un negocio ordenado',
        paragraphs: [
          'Cuando estás empezando, cada venta es una conversación: fotos, precios, "¿todavía lo tienes?", la dirección, el comprobante de pago. Con VendeYa tu cliente ve todo en tu catálogo y te envía el pedido completo, y tú dedicas el tiempo a producir y a vender más.',
          'Con un catálogo también vendes mientras duermes o estás despachando: el cliente entra a cualquier hora, revisa precios y disponibilidad, y deja su pedido listo para que lo confirmes por WhatsApp a primera hora. Tú decides qué medios de pago y qué zonas de domicilio ofreces, y puedes pausar un producto cuando se te acaba.',
        ],
        bullets: [
          'Plan gratis para siempre, sin tarjeta de crédito',
          'Todo se maneja desde el celular',
          'Un enlace para la biografía de Instagram y el estado de WhatsApp',
          'Asistente que responde las preguntas de siempre por ti',
        ],
      },
      {
        h2: 'Cobra fácil y lleva tus cuentas',
        paragraphs: [
          'Recibe pagos por Nequi, Bre-B, Daviplata, transferencia o contraentrega. Cada pedido queda registrado, así sabes cuánto vendiste en la semana, qué productos se venden más y quiénes son tus clientes frecuentes.',
          'Si vendes en ferias, bazares o entregas en persona, también puedes registrar esas ventas para que el inventario y tus cuentas queden al día, y separar lo que es de tu emprendimiento de tu plata personal.',
        ],
      },
      {
        h2: 'Crece sin cambiar de herramienta',
        paragraphs: [
          'Cuando tu emprendimiento crezca, en el mismo lugar puedes agregar un punto de venta para ferias o tu local, inventario por sedes, facturación electrónica DIAN, contabilidad automática y campañas por WhatsApp. Cambias de plan desde el panel cuando lo necesites.',
        ],
        shot: { name: 'campaigns', alt: 'Campañas de WhatsApp para clientes en VendeYa' },
      },
    ],
    steps: [
      { title: 'Regístrate gratis', text: 'Desde el celular, con tu correo. Sin tarjeta de crédito.' },
      { title: 'Sube tus productos', text: 'Toma la foto con tu celular, pon el precio y listo.' },
      { title: 'Comparte tu enlace', text: 'En Instagram, WhatsApp y Facebook. Los pedidos te llegan completos.' },
    ],
    faqs: [
      {
        q: '¿Es gratis para emprendedores?',
        a: 'Sí. El plan gratis no tiene costo ni pide tarjeta de crédito. Incluye tu tienda en línea y los pedidos; cuando necesites más, cambias de plan.',
      },
      {
        q: '¿Puedo usarlo solo desde el celular?',
        a: 'Sí. El panel está hecho para usarse desde el celular: subes productos con las fotos de tu celular, ves los pedidos y respondes a tus clientes.',
      },
      {
        q: '¿Sirve si vendo por Instagram?',
        a: 'Sí. Pones el enlace de tu catálogo en la biografía y en tus historias. Tus seguidores ven los productos y te envían el pedido completo.',
      },
      {
        q: '¿Necesito estar registrado en la Cámara de Comercio?',
        a: 'No para usar VendeYa. Si más adelante formalizas tu negocio, puedes activar la facturación electrónica y la contabilidad en el mismo lugar.',
      },
    ],
    related: ['catalogo-digital', 'vender-por-internet', 'software-pos'],
    updated: '2026-12-08',
  },
];

export function findTopic(slug: string): LandingTopic | undefined {
  return LANDING_TOPICS.find((t) => t.slug === slug);
}
