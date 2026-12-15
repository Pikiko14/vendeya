import {
  BadgePercent,
  BarChart3,
  Contact,
  FileText,
  MessagesSquare,
  ShieldCheck,
  Sparkles,
  Wand2,
  Boxes,
  Landmark,
  Megaphone,
  MessageCircle,
  Package,
  Palette,
  Receipt,
  ReceiptText,
  Rocket,
  Settings,
  ShoppingCart,
  Store,
  Users,
} from 'lucide-vue-next';
import type { RouteLocationRaw } from 'vue-router';
import { MODULE_GUIDES } from './guides-modulos';
import { guideForPath, type Guide } from './search';

/**
 * Guías del centro de ayuda. Todo lo que dicen debe coincidir con lo que el panel hace HOY: si cambias una pantalla
 * (botones, pasos, planes o roles), actualiza su guía. Texto plano (sin HTML), en español sencillo de Colombia.
 */
const BASE_GUIDES: Guide[] = [
  {
    slug: 'primeros-pasos',
    module: 'Empezar',
    title: 'Primeros pasos',
    summary: 'Configura tu negocio en 5 pasos y deja lista tu tienda para vender.',
    icon: Rocket,
    roles: ['OWNER', 'ADMIN'],
    paths: ['/', '/bienvenida'],
    keywords: ['empezar', 'inicio', 'bienvenida', 'configurar', 'registro', 'resumen', 'tablero', 'plan'],
    sections: [
      {
        title: 'El asistente de bienvenida',
        text: 'La primera vez que entras, VendeYa te guía en 5 pasos. Tu avance se guarda en cada paso, así que puedes salir y seguir después.',
        steps: [
          'Tu negocio: nombre, tipo de negocio y, si ya lo tienes, NIT o cédula (lo necesitarás para facturar).',
          'Marca: elige colores y sube tu logo. Ves al lado cómo queda tu catálogo.',
          'Primera sede: ya creamos tu "Sede principal"; completa la dirección y el horario de atención.',
          'Pagos: marca cómo te pagan tus clientes (por defecto viene Contraentrega).',
          'WhatsApp: escribe el número del negocio para el botón de WhatsApp del catálogo y toca "Guardar y terminar".',
        ],
      },
      {
        title: 'Tu pantalla de Inicio',
        text: 'Inicio te muestra las ventas y pedidos de hoy, los pendientes, los chats que esperan a una persona, los productos con poco stock y un gráfico de ventas de los últimos 7 días. En la tarjeta "Tu negocio" está el enlace de tu catálogo para compartirlo.',
        tip: 'La lista "Deja lista tu tienda" te dice qué falta: dirección de la sede, zonas de entrega, formas de pago, invitar a tu equipo y activar la verificación en dos pasos.',
      },
      {
        title: 'Orden recomendado para empezar a vender',
        steps: [
          'Sube tus productos (uno por uno o con Excel).',
          'Elige una plantilla para tu tienda y toca "Publicar".',
          'Crea tus zonas de entrega con su costo.',
          'Comparte el enlace de tu catálogo por WhatsApp y redes.',
          'Cuando llegue el primer pedido, confírmalo desde Pedidos.',
        ],
        example: 'si vendes una camiseta de $35.000 y el domicilio a tu barrio cuesta $5.000, tu cliente ve un total de $40.000 al pedir desde el catálogo.',
      },
    ],
    faqs: [
      { q: '¿Puedo volver a ver el recorrido del panel?', a: 'Sí. Entra a Ayuda y toca "Ver el recorrido guiado", o ábrelo desde el menú de tu usuario (tu foto o iniciales, arriba a la derecha).' },
      { q: '¿Qué pasa si no tengo NIT todavía?', a: 'Puedes empezar a vender sin él. Lo necesitas para la facturación electrónica; lo agregas después en Configuración › Datos fiscales.' },
      { q: '¿Qué incluye mi plan?', a: 'Míralo en Configuración › Plan. Las opciones que tu plan no incluye aparecen en el menú con un candado.' },
    ],
    links: [
      { label: 'Ir a Inicio', route: 'dashboard' },
      { label: 'Ver mi plan', route: 'settings-plan' },
    ],
  },
  {
    slug: 'tienda',
    module: 'Tienda y catálogo',
    title: 'Crear y diseñar tu tienda',
    summary: 'Elige una plantilla, ajusta colores y secciones, publica y comparte el enlace.',
    icon: Palette,
    roles: ['OWNER', 'ADMIN'],
    paths: ['/tienda'],
    keywords: ['catalogo', 'diseño', 'plantilla', 'tema', 'secciones', 'banner', 'publicar', 'dominio', 'enlace', 'link', 'tienda en linea', 'pagina'],
    sections: [
      {
        title: 'Elegir una plantilla',
        steps: [
          'Entra a Tienda (se abre el editor de diseño).',
          'Toca "Cambiar plantilla", busca una que te guste y toca "Usar esta plantilla" y luego "Aplicar plantilla".',
          'Las secciones que la plantilla no usa quedan ocultas, no se borran.',
        ],
      },
      {
        title: 'Cambiar secciones, textos y colores',
        text: 'En el panel "Capas" ves las secciones de tu tienda (portada, destacados, categorías, ofertas, banners, preguntas frecuentes, etc.). Toca una para cambiar sus textos e imágenes. En "Estilos globales" cambias colores y letras. Puedes tener hasta 20 secciones.',
        tip: 'Todo lo que cambias se guarda como borrador. Tus clientes no ven nada hasta que tocas "Publicar". Si te arrepientes, usa "Descartar cambios" o Deshacer (Ctrl+Z).',
      },
      {
        title: 'Publicar y compartir',
        steps: [
          'Revisa cómo se ve en celular y computador con la vista previa.',
          'Toca "Publicar".',
          'Toca "Ver tienda" para abrirla y copia el enlace. También lo ves en Inicio, en la tarjeta "Tu negocio".',
        ],
        example: 'una oferta con cuenta regresiva puede mostrar "Antes $50.000, ahora $39.900" hasta la fecha que elijas (el precio de oferta se pone en el producto).',
      },
      {
        title: 'Con inteligencia artificial (plan Distribuidor)',
        text: '"Crear plantilla con IA" arma la tienda con tus productos reales a partir de una descripción de tu negocio; "Ajustar con IA" y "Nueva sección con IA" cambian partes puntuales. Cada uso gasta créditos de IA.',
      },
      {
        title: 'Dominio propio (desde el plan Pro)',
        text: 'En Tienda › Dominio propio el propietario escribe su dominio (por ejemplo www.mitienda.com), crea los 2 registros DNS que te mostramos en tu proveedor de dominio y toca "Verificar ahora". El candado de seguridad (HTTPS) se activa solo; el cambio de DNS puede tardar hasta 24 horas.',
      },
    ],
    faqs: [
      { q: '¿Por qué mis clientes no ven los cambios?', a: 'Porque los cambios quedan en borrador hasta que tocas "Publicar" en el editor de diseño.' },
      { q: '¿Puedo cambiar la dirección (enlace) de mi catálogo?', a: 'Sí, en Configuración › Negocio, campo "Dirección de tu catálogo". Ojo: los enlaces viejos que ya compartiste dejan de funcionar.' },
      { q: '¿Puedo guardar mi diseño para usarlo después?', a: 'Sí. En la galería de plantillas, en "Mis plantillas", toca "Guardar mi diseño actual".' },
    ],
    links: [
      { label: 'Ir al diseño de la tienda', route: 'store-design' },
      { label: 'Ir a Dominio propio', route: 'store-domain' },
    ],
  },
  {
    slug: 'tienda-con-ia',
    module: 'Tienda y catálogo',
    title: 'Tu tienda con inteligencia artificial',
    summary: 'Describe tu negocio y la IA arma una tienda completa con tus productos reales; luego la ajustas por partes.',
    icon: Wand2,
    roles: ['OWNER', 'ADMIN'],
    feature: 'ai',
    keywords: ['plantilla con ia', 'ia', 'inteligencia artificial', 'diseño automatico', 'ajustar con ia', 'nueva seccion', 'cambiar diseño', 'mis plantillas', 'creditos'],
    sections: [
      {
        title: 'Crear la plantilla con IA',
        steps: [
          'Entra a Tienda y toca "Plantilla con IA" en la barra de arriba del editor.',
          'Escribe cómo es tu negocio y cómo quieres que se vea (colores, estilo, lo que vendes). Puedes tocar una de las "Ideas para empezar".',
          'Si quieres, marca imágenes creadas con IA (cada una cuesta 5 créditos). Si no, usamos las fotos de tus productos.',
          'Toca "Crear plantilla". En unos segundos ves qué incluye: secciones, tus productos, categorías, marcas y estilos.',
          'Si no te gusta, toca "Otra idea" (gasta créditos de nuevo). Si te gusta, toca "Usar en mi tienda".',
        ],
        tip: 'Tus productos, categorías, domicilios, formas de pago y horario los tomamos de tu tienda: la IA no inventa precios ni productos.',
        example: 'crear la plantilla cuesta 3 créditos; con 2 imágenes de IA son 3 + 10 = 13 créditos.',
      },
      {
        title: 'Ajustar partes con IA',
        text: '"Ajustar con IA" (3 créditos) cambia toda la tienda con una instrucción, por ejemplo "hazla más elegante, en tonos negro y dorado". En cada sección también puedes tocar "Cambiar diseño con IA", y con "Nueva sección con IA" pides una sección nueva (1 crédito cada una).',
        tip: 'Todo queda en tu borrador: nada se publica hasta que tocas "Publicar". Si no te gusta, toca "Deshacer".',
      },
      {
        title: 'Testimonios y Mis plantillas',
        text: 'La IA nunca inventa opiniones de clientes: los testimonios quedan ocultos con textos de ejemplo hasta que pongas opiniones reales. Cuando tengas un diseño que te guste, guárdalo en la galería de plantillas › "Mis plantillas" › "Guardar mi diseño actual" para volver a usarlo.',
      },
    ],
    faqs: [
      { q: '¿Necesito un plan especial?', a: 'Sí, diseñar con IA está en el plan Distribuidor, que incluye 1.000 créditos al mes. En los demás planes puedes usar todas las plantillas listas de la galería.' },
      { q: '¿Y si se me acaban los créditos?', a: 'El propietario puede comprar más en IA › "Comprar créditos adicionales", o poner su propia llave de Claude (ver la guía de IA).' },
    ],
    links: [
      { label: 'Ir al diseño de la tienda', route: 'store-design' },
      { label: 'Ver mis créditos de IA', route: 'ai' },
    ],
  },
  {
    slug: 'productos',
    module: 'Tienda y catálogo',
    title: 'Subir productos (también desde Excel)',
    summary: 'Crea productos con fotos, precios y variantes, o súbelos todos de una vez con la plantilla de Excel.',
    icon: Package,
    roles: ['OWNER', 'ADMIN', 'WAREHOUSE'],
    paths: ['/productos'],
    keywords: ['producto', 'catalogo', 'excel', 'importar', 'plantilla', 'variantes', 'talla', 'color', 'precio', 'fotos', 'categorias', 'listas de precios', 'codigo de barras', 'sku'],
    sections: [
      {
        title: 'Crear un producto',
        steps: [
          'Entra a Productos y toca "Nuevo producto".',
          'Si tiene código de barras, escríbelo o escanéalo: buscamos los datos en la biblioteca de VendeYa.',
          'Llena "Información básica": nombre, descripción, categoría y estado (Activo, Oculto, Agotado, Bajo pedido o Preventa).',
          'En "Variantes y precios" pon el precio, el costo y, si quieres, un precio de oferta con fechas.',
          'Toca "Crear producto". Después de guardarlo puedes subir hasta 10 fotos (la primera es la portada).',
        ],
        example: 'si vendes un jean a $25.000 y te cuesta $15.000, ganas $10.000 por unidad. Con el costo lleno, Reportes te muestra el margen.',
      },
      {
        title: 'Tallas, colores y otras variantes',
        text: 'En "Variantes y precios" toca "Agregar atributo" (por ejemplo Talla con S, M, L y Color con Rojo, Azul). VendeYa crea todas las combinaciones (aquí 6) y cada una puede tener su propio precio, código y stock.',
      },
      {
        title: 'Subir muchos productos con Excel',
        steps: [
          'Ve a Productos › Importar y toca "Plantilla .xlsx" para descargar el archivo de ejemplo.',
          'Llénalo: Nombre y Precio son obligatorios. También puedes poner Categoría, Marca, Descripción, SKU, Código de barras, Atributos, Precio oferta, Costo, IVA (0, 5 o 19), Etiquetas y Estado.',
          'Súbelo (solo .xlsx, hasta 5 MB y 5.000 filas). Primero lo revisamos sin guardar nada y te mostramos los errores.',
          'Si todo está bien, toca "Importar".',
        ],
        example: 'para una camiseta en dos tallas escribe dos filas con el mismo nombre: "Camiseta básica · Atributos Talla:M · Precio 35000 · Costo 18000" y "Camiseta básica · Talla:L · 35000 · 18000". Quedan como un solo producto con dos variantes de $35.000.',
        tip: 'Las categorías deben existir antes de importar. El Excel no carga cantidades: después registra tu "Inventario inicial" en Inventario › Ajustes.',
      },
      {
        title: 'Categorías y listas de precios',
        text: 'En Categorías organizas tu catálogo (también subcategorías, con imagen). Las listas de precios sirven para precios especiales, por ejemplo para mayoristas: creas la lista y se la asignas al cliente en su ficha. Gratis y Emprendedor tienen 1 lista, Pro 3 y Distribuidor ilimitadas.',
      },
    ],
    faqs: [
      { q: '¿Por qué no puedo subir fotos?', a: 'Las fotos se suben después de guardar el producto. Toca "Crear producto" y luego aparecerá la sección de imágenes. Se aceptan JPG, PNG o WebP de hasta 5 MB.' },
      { q: '¿Cómo oculto un producto sin borrarlo?', a: 'Cambia su estado a "Oculto". Deja de verse en el catálogo pero conserva su historial.' },
      { q: '¿Cuántos productos puedo tener?', a: 'Depende del plan: Gratis 50, Emprendedor 500, Pro 3.000 y Distribuidor ilimitados (son valores de referencia; míralo en Configuración › Plan).' },
    ],
    links: [
      { label: 'Ir a Productos', route: 'products' },
      { label: 'Crear producto', route: 'product-new' },
      { label: 'Importar desde Excel', route: 'products-import' },
      { label: 'Ir a Categorías', route: 'categories' },
    ],
  },
  {
    slug: 'pedidos',
    module: 'Ventas y clientes',
    title: 'Recibir y atender pedidos',
    summary: 'Cómo llegan los pedidos, cómo pasarlos de estado y cómo hacer pedidos y cotizaciones a mano.',
    icon: Receipt,
    roles: ['OWNER', 'ADMIN', 'SELLER', 'CHAT_AGENT'],
    paths: ['/pedidos'],
    keywords: ['pedido', 'venta', 'domicilio', 'estado', 'confirmar', 'despachar', 'entregado', 'cancelar', 'devolucion', 'cotizacion', 'pago', 'clientes', 'recibo'],
    sections: [
      {
        title: 'Cómo llegan los pedidos',
        text: 'Los pedidos de tu catálogo en línea llegan solos a Pedidos y te sale un aviso "Nuevo pedido" en la pantalla. Las ventas del punto de venta aparecen como "Mostrador (POS)". El cliente queda guardado automáticamente en Clientes.',
      },
      {
        title: 'Atender un pedido paso a paso',
        text: 'Abre el pedido. En el bloque "Siguiente paso" tienes el botón que toca:',
        steps: [
          'Confirmar pedido (cuando ya sabes que lo vas a despachar).',
          'Empezar preparación y Marcar listo.',
          'Despachar (sale el domiciliario).',
          'Marcar entregado.',
        ],
        tip: 'Para cancelar o registrar una devolución te pedimos el motivo. Un pedido cancelado o devuelto ya no cambia de estado.',
      },
      {
        title: 'Registrar el pago',
        text: 'En el detalle del pedido toca "Registrar pago". Puedes adjuntar el comprobante (pantallazo de Nequi, por ejemplo) y descargar el recibo con "Recibo PDF" para enviárselo al cliente.',
        example: 'pedido de $48.000 + domicilio de $5.000 = $53.000. Si el cliente te transfiere $53.000, regístralo como pago y el pedido queda pagado.',
      },
      {
        title: 'Crear un pedido a mano',
        steps: [
          'Toca "Nuevo pedido".',
          'Agrega productos (busca, escribe el código o escanea).',
          'Elige o crea el cliente y cómo se entrega (zona, dirección, barrio).',
          'Elige el canal (Mostrador, Chat, WhatsApp o Preventa) y el método de pago.',
          'Si es una venta de mostrador, marca "Confirmar y descontar inventario ya". Toca "Crear pedido".',
        ],
      },
      {
        title: 'Cotizaciones',
        text: 'En la pestaña Cotizaciones creas una propuesta de precios. Vale 15 días por defecto. Puedes descargarla en PDF, enviarla por WhatsApp o correo, marcar si el cliente la aceptó y tocar "Convertir en pedido" (si los precios cambiaron te avisamos).',
        example: 'cotizas 10 cajas a $42.000 = $420.000; si el cliente acepta, conviertes la cotización en pedido sin volver a escribir nada.',
      },
    ],
    faqs: [
      { q: '¿Se descuenta el inventario cuando llega un pedido?', a: 'Los pedidos del catálogo reservan las unidades para que no se vendan dos veces. En los pedidos a mano de mostrador marca "Confirmar y descontar inventario ya".' },
      { q: '¿Cómo facturo un pedido?', a: 'Desde el detalle del pedido toca "Facturar" (necesitas la facturación electrónica activa, desde el plan Pro). En la lista también puedes usar "Facturar seleccionados".' },
      { q: '¿Dónde veo los datos y pedidos de un cliente?', a: 'En Clientes. La ficha muestra sus pedidos, su lista de precios y si aceptó recibir promociones.' },
    ],
    links: [
      { label: 'Ir a Pedidos', route: 'orders' },
      { label: 'Crear pedido', route: 'order-new' },
      { label: 'Ir a Cotizaciones', route: 'quotes' },
      { label: 'Ir a Clientes', route: 'customers' },
    ],
  },
  {
    slug: 'cotizaciones',
    module: 'Ventas y clientes',
    title: 'Cotizaciones',
    summary: 'Arma una propuesta de precios, envíala en PDF por WhatsApp o correo y conviértela en pedido.',
    icon: FileText,
    roles: ['OWNER', 'ADMIN', 'SELLER'],
    paths: ['/pedidos/cotizaciones'],
    keywords: ['cotizacion', 'cotizar', 'presupuesto', 'propuesta', 'pdf', 'proforma', 'convertir en pedido'],
    sections: [
      {
        title: 'Crear una cotización',
        steps: [
          'Entra a Pedidos y abre la pestaña Cotizaciones. Toca "Nueva cotización".',
          'Agrega los productos con su cantidad (aunque no tengas stock: se revisa al convertirla en pedido).',
          'Elige o crea el cliente, cómo se entrega y escribe notas o condiciones si quieres.',
          'Toca "Crear cotización". Vale 15 días por defecto.',
        ],
        example: '10 cajas de aceite a $42.000 + domicilio de $8.000 = $428.000 en la cotización.',
      },
      {
        title: 'Enviarla al cliente',
        text: 'En el detalle, en "Enviar al cliente", toca "Por WhatsApp" (le llega el PDF como documento), "Por correo" (va con tu logo y el PDF adjunto) o "Copiar enlace". También puedes "Descargar PDF".',
        tip: 'Si no se pudo enviar por WhatsApp (por ejemplo, el cliente no te ha escrito en 24 horas), te damos "Abrir en mi WhatsApp" o "Copiar texto y enlace" para mandarlo tú.',
      },
      {
        title: 'Cuando el cliente acepta',
        text: 'En "¿Qué respondió el cliente?" toca "Aceptó" o "No la aceptó". Para venderla toca "Convertir en pedido": se crea el pedido sin volver a escribir nada. Si los precios cambiaron desde que cotizaste, te avisamos: el pedido sale con los precios de hoy.',
      },
    ],
    faqs: [
      { q: '¿Una cotización descuenta inventario?', a: 'No. El inventario solo se mueve cuando la conviertes en pedido y lo confirmas.' },
      { q: '¿Qué pasa cuando vence?', a: 'Queda vencida sola y ya no se puede convertir en pedido. Toca "Duplicar" para hacer una nueva con los precios de hoy.' },
    ],
    links: [
      { label: 'Ir a Cotizaciones', route: 'quotes' },
      { label: 'Nueva cotización', route: 'quote-new' },
    ],
  },
  {
    slug: 'clientes',
    module: 'Ventas y clientes',
    title: 'Clientes',
    summary: 'Tu lista de clientes con su historial, etiquetas, precios especiales y autorizaciones de datos.',
    icon: Contact,
    roles: ['OWNER', 'ADMIN', 'SELLER', 'CHAT_AGENT'],
    paths: ['/clientes'],
    keywords: ['clientes', 'contactos', 'ficha', 'etiquetas', 'mayorista', 'cupo', 'credito', 'ley 1581', 'habeas data', 'consentimiento', 'marketing', 'anonimizar', 'exportar'],
    sections: [
      {
        title: 'Cómo se crean',
        text: 'Los clientes se crean solos con cada pedido del catálogo, de WhatsApp o del chat. También puedes tocar "Nuevo cliente" y escribir su nombre y celular.',
      },
      {
        title: 'La ficha del cliente',
        text: 'Al abrir un cliente ves sus pedidos, cuánto te ha comprado, el ticket promedio y su última compra. En "Datos del cliente" cambias nombre, celular, correo, documento, barrio, lista de precios, cupo de crédito, días de visita (preventa), etiquetas y notas internas. Toca "Guardar cambios".',
        example: 'si a un cliente mayorista le asignas la lista "Mayoristas", una gaseosa de $3.000 le sale a $2.500 cuando le haces un pedido.',
        tip: 'Usa etiquetas como "mayorista" o "vip" para filtrarlos en la lista y en las campañas.',
      },
      {
        title: 'Datos personales (Ley 1581)',
        text: 'En "Consentimientos" ves y cambias si el cliente autorizó el tratamiento de sus datos y si acepta recibir promociones. Cada cambio queda en el historial. Si un cliente pide sus datos, toca "Exportar datos"; si pide que lo borres, toca "Anonimizar cliente": se borran sus datos personales y sus pedidos quedan para tu contabilidad sin identificarlo.',
      },
    ],
    faqs: [
      { q: '¿Por qué un cliente no me sale en las campañas?', a: 'Porque no ha aceptado recibir promociones. Márcalo en su ficha solo si te dio la autorización.' },
      { q: '¿Puedo sacar la lista de clientes a Excel?', a: 'Sí, en Clientes toca "Exportar" y se descarga un archivo de Excel.' },
    ],
    links: [
      { label: 'Ir a Clientes', route: 'customers' },
      { label: 'Listas de precios', route: 'price-lists' },
    ],
  },
  {
    slug: 'whatsapp',
    module: 'WhatsApp y chat',
    title: 'Conectar WhatsApp, Chat y Asistente',
    summary: 'Conecta tu número, atiende chats desde el panel y deja que el asistente responda lo básico.',
    icon: MessageCircle,
    roles: ['OWNER', 'ADMIN', 'CHAT_AGENT', 'SELLER'],
    paths: ['/asistente', '/configuracion/whatsapp'],
    keywords: ['whatsapp', 'qr', 'meta', 'cloud api', 'chat', 'bot', 'asistente', 'mensajes', 'plantillas', 'respuestas rapidas', 'conversaciones'],
    sections: [
      {
        title: 'Formas de conectar según tu plan',
        text: 'Plan Gratis: tu catálogo tiene un botón que abre WhatsApp con tu número (enlace wa.me). Plan Emprendedor: conexión por QR. Planes Pro y Distribuidor: conexión oficial de Meta (WhatsApp Cloud API), que además permite plantillas y campañas.',
      },
      {
        title: 'Conectar por QR (plan Emprendedor)',
        steps: [
          'Ve a Configuración › WhatsApp y toca "Conectar por QR".',
          'Escribe un nombre para el canal y elige la sede.',
          'Lee el aviso de riesgos y marca la casilla de aceptación. Toca "Generar QR".',
          'En tu celular abre WhatsApp › Dispositivos vinculados › Vincular un dispositivo y escanea el código.',
        ],
        tip: 'Necesitas haber verificado tu correo. La conexión por QR no es la oficial de Meta: úsala con mensajes normales, nunca para envíos masivos.',
      },
      {
        title: 'Conexión oficial con Meta (Pro y Distribuidor)',
        text: 'En Configuración › WhatsApp toca "Conectar con Meta" y sigue la ventana de Meta. Con esta conexión puedes crear plantillas ("Nueva plantilla" y "Enviar a revisión") y ver el consumo del mes.',
      },
      {
        title: 'Atender en el Chat',
        text: 'En Chat ves todas las conversaciones. Toca "Tomar conversación" para responder tú, "Devolver al bot" cuando termines, y "Resolver" para cerrarla. Escribe "/" para usar una respuesta rápida. También puedes asignar a un compañero, poner etiquetas, notas internas y crear el pedido desde el chat.',
        tip: 'Si el cliente no te ha escrito en las últimas 24 horas, WhatsApp solo deja enviar plantillas aprobadas.',
      },
      {
        title: 'El Asistente (bot) — desde el plan Emprendedor',
        text: 'En Asistente le das nombre y tono, el horario, las palabras con las que el cliente pide hablar con una persona, y las preguntas frecuentes. Pruébalo en el simulador con un "Mensaje de prueba" y toca "Guardar configuración".',
        example: 'el asistente básico (sin IA) no cobra nada: $0 por mensaje. Usar IA cuando no entienda es opcional y solo en el plan Distribuidor (gasta créditos).',
      },
    ],
    faqs: [
      { q: '¿Por qué no puedo responder un chat viejo?', a: 'Porque pasaron más de 24 horas desde el último mensaje del cliente. WhatsApp solo permite enviarle una plantilla aprobada.' },
      { q: '¿Cómo creo respuestas rápidas?', a: 'En Chat › "Respuestas rápidas y etiquetas". Luego, al escribir, usa "/" para insertarlas.' },
      { q: '¿Me avisa cuando llega un mensaje?', a: 'Sí, si tocas "Activar notificaciones" en el Chat y das permiso en tu navegador.' },
      { q: 'Se me venció el token de Meta, ¿qué hago?', a: 'En Configuración › WhatsApp toca "Editar" en tu conexión, pega el token nuevo y guarda. Tus chats siguen en el mismo número; los mensajes que fallaron los reenvías desde el Chat con "Reenviar".' },
    ],
    links: [
      { label: 'Conectar WhatsApp', route: 'settings-whatsapp' },
      { label: 'Ir al Chat', route: 'chat' },
      { label: 'Ir al Asistente', route: 'assistant' },
      { label: 'Respuestas rápidas', route: 'chat-settings' },
    ],
  },
  {
    slug: 'chat',
    module: 'WhatsApp y chat',
    title: 'Atender en el Chat (fotos, audios y pedidos)',
    summary: 'Responde, envía fotos y notas de voz, cita mensajes, reenvía los que fallaron y arma el pedido desde la conversación.',
    icon: MessagesSquare,
    roles: ['OWNER', 'ADMIN', 'CHAT_AGENT', 'SELLER'],
    paths: ['/chat'],
    keywords: ['chat', 'chat center', 'conversaciones', 'responder', 'citar', 'foto', 'imagen', 'audio', 'nota de voz', 'documento', 'reenviar', 'error al enviar', 'pedido desde el chat', 'metricas', 'etiquetas', 'notas internas', 'tomar control'],
    sections: [
      {
        title: 'La bandeja',
        text: 'A la izquierda están las conversaciones de WhatsApp y del chat web, en tiempo real. Búscalas por nombre o celular y filtra por estado, asignación, bot o persona, canal, etiqueta o "Solo sin leer". Toca la campana para recibir avisos en tu navegador.',
      },
      {
        title: 'Responder',
        steps: [
          'Abre la conversación y toca "Tomar control" para que el bot deje de responder.',
          'Escribe y presiona Enter (Shift + Enter para otra línea). Escribe "/" para usar una respuesta rápida.',
          'Para contestar un mensaje en particular, pasa el mouse sobre él (en el celular, tócalo) y toca la flecha "Responder" que aparece al lado: tu mensaje sale citando el del cliente.',
          'Cambia a "Nota interna" para dejar un comentario que solo ve tu equipo.',
          'Cuando termines, toca "Devolver al bot" o "Resolver".',
        ],
      },
      {
        title: 'Fotos, audios y documentos',
        text: 'Tus clientes te pueden mandar fotos, stickers, notas de voz, audios, videos y documentos (hasta 16 MB): los ves y escuchas ahí mismo. Tú puedes enviar fotos con el clip (lo que escribas va como pie de foto) y notas de voz con el micrófono: graba y toca enviar.',
        tip: 'En la conexión por QR también puedes enviar fotos y audios.',
      },
      {
        title: 'Si un mensaje no se envió',
        text: 'Los mensajes que fallan quedan marcados en rojo con el motivo. Toca "Reenviar" para intentarlo otra vez. Si falla por la conexión (por ejemplo, el token de Meta venció), arréglala en Configuración › WhatsApp › "Editar" y luego reenvía.',
      },
      {
        title: 'Crear el pedido desde la conversación',
        text: 'En el panel de datos del cliente (a la derecha) toca "Crear pedido desde el chat": armamos el pedido con el carrito del bot o con los productos que el cliente nombró. En el plan Distribuidor también tienes "Armar pedido con IA", que lee toda la conversación y propone productos, cantidades y cliente. Siempre revisas antes de crear el pedido.',
        example: 'si el cliente escribió "mándame 2 arroces Diana y una panela", el pedido sale con 2 × arroz ($3.800) y 1 × panela ($2.500) = $10.100 para que lo confirmes.',
      },
      {
        title: 'Métricas del chat',
        text: 'En el ícono de Métricas ves las conversaciones por canal, el tiempo promedio de primera respuesta, cuántas resolvió el bot y cuántas tu equipo, y las ventas que salieron del chat.',
      },
    ],
    faqs: [
      { q: '¿Por qué me salen todos en "error al enviar"?', a: 'Casi siempre es la conexión: un token de Meta vencido o una conexión eliminada. Revisa Configuración › WhatsApp, edita la conexión y luego usa "Reenviar".' },
      { q: '¿Por qué no puedo escribirle a un cliente?', a: 'Si pasaron más de 24 horas desde su último mensaje, WhatsApp solo deja enviar una plantilla aprobada: toca "Enviar plantilla".' },
      { q: '¿Cómo le asigno un chat a un compañero?', a: 'En el panel de datos del cliente, en "Asignación", elige a la persona.' },
    ],
    links: [
      { label: 'Ir al Chat', route: 'chat' },
      { label: 'Métricas del chat', route: 'chat-metrics' },
      { label: 'Respuestas rápidas', route: 'chat-settings' },
    ],
  },
  {
    slug: 'punto-de-venta',
    module: 'Punto de venta',
    title: 'Vender en el punto de venta (POS)',
    summary: 'Abre la caja con la base, vende (también sin internet), cuenta la plata y cierra el turno.',
    icon: Store,
    roles: ['OWNER', 'ADMIN', 'SELLER', 'CASHIER'],
    feature: 'pos',
    paths: ['/punto-de-venta'],
    keywords: ['pos', 'caja', 'mostrador', 'cajero', 'apertura', 'base', 'arqueo', 'cierre', 'turno', 'sin internet', 'offline', 'informe z', 'tirilla', 'cobrar', 'efectivo', 'nequi'],
    sections: [
      {
        title: 'Antes de empezar (administrador)',
        text: 'El punto de venta está en los planes Pro y Distribuidor. Un administrador crea la caja en Punto de venta › Cajas › "Nueva caja". En Configuración del POS se define el descuento máximo sin supervisor (10 % por defecto), la diferencia máxima al cerrar sin supervisor ($50.000 por defecto) y el PIN de supervisor.',
      },
      {
        title: 'Abrir la caja (apertura)',
        steps: [
          'Toca "Abrir punto de venta": se abre la app de caja en otra pestaña (puede pedirte tu correo y contraseña).',
          'Elige tu caja.',
          'Escribe la base inicial en efectivo (o usa "Contar por denominaciones").',
          'Toca "Abrir caja".',
        ],
        example: 'empiezas el día con $100.000 en monedas y billetes para dar vueltas: esa es tu base.',
      },
      {
        title: 'Vender',
        steps: [
          'Busca o escanea el producto (tecla F2).',
          'Si aplica, pon un descuento o el cliente (por defecto es "Consumidor final").',
          'Toca "Cobrar" (F9) y elige: efectivo, datáfono, Nequi, Bre-B o transferencia. Puedes combinar medios de pago.',
          'Si pagan en efectivo, VendeYa calcula el cambio.',
        ],
        example: 'la cuenta da $37.500 y el cliente paga con $50.000: el cambio es $12.500.',
        tip: 'Para anular una venta ve a "Ventas del turno" (F4): pide el PIN del supervisor y un motivo.',
      },
      {
        title: 'Sin internet',
        text: 'Si se cae el internet puedes seguir vendiendo: la caja usa el catálogo guardado y la tirilla sale con un número provisional. Cuando vuelve la conexión, las ventas se envían solas. En el indicador de estado ves cuántas quedan pendientes y puedes tocar "Sincronizar ahora".',
        tip: 'No cierres sesión en la caja con ventas pendientes: se borrarían del equipo. La app te avisa antes.',
      },
      {
        title: 'Arqueo y cierre de caja',
        steps: [
          'En la app de caja ve a Caja. Registra durante el día los ingresos, egresos o retiros a la caja fuerte (con motivo).',
          'Al final toca "Cerrar caja" y cuenta el efectivo y los otros medios de pago.',
          'Si hay diferencia, te preguntamos si quieres "Volver a contar" o cerrar con faltante o sobrante.',
          'Si la diferencia pasa el máximo permitido, escribe el motivo y pide la aprobación del supervisor con su PIN.',
          'Descarga el informe Z (también queda en Punto de venta › Turnos y arqueos).',
        ],
        example: 'base $100.000 + ventas en efectivo $350.000 − egreso para hielo $20.000 = deberías tener $430.000. Si cuentas $425.000, hay un faltante de $5.000 (menor al máximo de $50.000, así que no necesitas supervisor).',
      },
    ],
    faqs: [
      { q: '¿Puedo vender sin internet?', a: 'Sí. Las ventas se guardan en el equipo y se envían solas cuando vuelve la conexión. Revisa que no queden pendientes antes de cerrar sesión.' },
      { q: '¿Puedo vender un producto sin stock?', a: 'No, a menos que el administrador active "Permitir vender sin stock" en la configuración del POS.' },
      { q: '¿Dónde veo cuánto vendió cada cajero?', a: 'En Punto de venta › Reportes (puedes exportarlo a Excel) y en Turnos y arqueos.' },
      { q: '¿El datáfono o Nequi se conectan solos?', a: 'No. Registras en la caja con qué te pagaron; el cobro lo haces en tu datáfono o app como siempre.' },
    ],
    links: [
      { label: 'Ir al Punto de venta', route: 'pos' },
      { label: 'Turnos y arqueos', route: 'pos-sessions' },
      { label: 'Cajas', route: 'pos-registers' },
      { label: 'Configuración del POS', route: 'pos-settings' },
    ],
  },
  {
    slug: 'inventario',
    module: 'Inventario',
    title: 'Inventario y sedes',
    summary: 'Controla cuánto tienes en cada sede: entradas, ajustes, traslados, conteos y alertas.',
    icon: Boxes,
    roles: ['OWNER', 'ADMIN', 'WAREHOUSE'],
    paths: ['/inventario', '/configuracion/sedes'],
    keywords: ['inventario', 'stock', 'existencias', 'kardex', 'entrada', 'mercancia', 'ajuste', 'merma', 'traslado', 'conteo', 'alertas', 'vencimiento', 'lotes', 'sedes', 'bodega', 'proveedores'],
    sections: [
      {
        title: 'Cargar el inventario inicial',
        text: 'Ve a Inventario › Ajustes › "Nuevo ajuste" y elige el tipo "Inventario inicial" con las cantidades que tienes hoy en cada sede.',
      },
      {
        title: 'Registrar mercancía que llega',
        steps: [
          'Inventario › Entradas › "Nueva entrada".',
          'Elige el proveedor, la sede que recibe y el número de factura o remisión.',
          'Agrega los productos con cantidad y costo unitario (y lote y vencimiento si los manejas).',
        ],
        example: 'llegan 24 gaseosas a $2.500 cada una: la entrada suma 24 unidades y $60.000 al valor de tu inventario.',
      },
      {
        title: 'Ajustes (mermas, daños, sobrantes)',
        text: 'En Ajustes registras lo que se dañó o se perdió (Restar o Merma) o lo que sobró (Sumar). Si en Configuración › Ajustes pusiste un límite de "Aprobación de ajustes", los ajustes grandes quedan en "Por aprobar" hasta que un administrador toque Aprobar o Rechazar.',
      },
      {
        title: 'Traslados y conteos (desde el plan Pro)',
        text: 'Con Traslados mueves mercancía de una sede a otra: la sede que recibe toca "Recibir". Con Conteos ("Iniciar conteo") cuentas lo que hay físicamente y comparas con el sistema.',
      },
      {
        title: 'Alertas y kardex',
        text: 'Alertas te muestra lo que se está acabando o ya se agotó (con sugerencia de pedido) y los lotes por vencer. El Kardex muestra cada movimiento de un producto: ventas, entradas, ajustes y traslados.',
      },
      {
        title: 'Sedes',
        text: 'En Configuración › Sedes creas tus sedes o bodegas con su dirección, horario, festivos, cierres temporales y datos fiscales (municipio e ICA). El número de sedes depende de tu plan: Gratis y Emprendedor 1, Pro 3, Distribuidor 10.',
      },
    ],
    faqs: [
      { q: '¿Por qué mi ajuste no se aplicó?', a: 'Seguramente supera el límite de aprobación. Queda en Ajustes › "Por aprobar" hasta que un administrador lo apruebe.' },
      { q: '¿Cómo cambio el mínimo para la alerta de stock bajo?', a: 'El general está en Configuración › Ajustes. Cada producto puede tener su propia alerta en "Venta y disponibilidad".' },
      { q: '¿Quién puede mover inventario?', a: 'Propietario, Administrador y Bodeguero. Vendedor y Solo lectura pueden consultarlo.' },
    ],
    links: [
      { label: 'Ir a Inventario', route: 'inventory' },
      { label: 'Registrar entrada', route: 'inventory-entries' },
      { label: 'Ir a Ajustes', route: 'inventory-adjustments' },
      { label: 'Ir a Alertas', route: 'inventory-alerts' },
      { label: 'Ir a Sedes', route: 'settings-locations' },
    ],
  },
  {
    slug: 'facturacion',
    module: 'Facturación electrónica',
    title: 'Facturación electrónica',
    summary: 'Registra tu resolución, emite facturas desde tus pedidos y corrige con notas crédito.',
    icon: ReceiptText,
    roles: ['OWNER', 'ADMIN', 'ACCOUNTANT'],
    feature: 'eInvoicing',
    paths: ['/facturacion'],
    keywords: ['factura', 'facturacion electronica', 'dian', 'resolucion', 'prefijo', 'cufe', 'nota credito', 'nota debito', 'habilitacion', 'xml', 'pdf'],
    sections: [
      {
        title: 'Antes de facturar',
        steps: [
          'Completa Configuración › Datos fiscales (NIT, razón social, régimen, municipio y correo de facturación). Puedes usar el asistente.',
          'Sigue la pestaña "Habilitación DIAN": RUT con la responsabilidad 52, habilitación como facturador, proveedor tecnológico, set de pruebas y paso a producción.',
          'En Resoluciones toca "Registrar resolución" con el número, prefijo, rango, vigencia y clave técnica, y luego "Activar".',
        ],
        tip: 'Mientras la configuración esté en modo "Simulado (pruebas internas, sin DIAN)", las facturas no se envían a la DIAN: sirven para practicar.',
      },
      {
        title: 'Emitir una factura',
        steps: [
          'Desde un pedido toca "Facturar", o en Facturación usa "Factura manual".',
          'Revisa el cliente (o activa "Consumidor final") y las líneas.',
          'Toca "Vista previa" y luego emítela.',
          'Desde el detalle descarga el PDF o el XML, o envíala por correo o WhatsApp.',
        ],
        example: 'una venta de $119.000 con IVA del 19 % incluido se factura como base $100.000 + IVA $19.000.',
      },
      {
        title: 'Corregir una factura',
        text: 'Una factura emitida no se puede editar. Desde su detalle crea una Nota crédito (para devolver o descontar) o una Nota débito (para cobrar de más).',
      },
    ],
    faqs: [
      { q: '¿Desde qué plan puedo facturar?', a: 'La facturación electrónica está en los planes Pro y Distribuidor.' },
      { q: '¿Por qué me pide de nuevo el NIT?', a: 'No debería: todos los módulos leen tus datos de Configuración › Datos fiscales. Complétalos allí una sola vez.' },
      { q: '¿Quién puede emitir facturas?', a: 'Propietario, Administrador y Contador. Solo lectura puede consultarlas.' },
    ],
    links: [
      { label: 'Ir a Facturación', route: 'einvoicing' },
      { label: 'Emitir factura', route: 'einvoice-new' },
      { label: 'Resoluciones', route: 'einvoicing-resolutions' },
      { label: 'Habilitación DIAN', route: 'einvoicing-enablement' },
      { label: 'Datos fiscales', route: 'settings-fiscal' },
    ],
  },
  {
    slug: 'contabilidad',
    module: 'Contabilidad',
    title: 'Contabilidad automática y modo contador',
    summary: 'Tus ventas, compras y gastos se contabilizan solos. Así lo activas y lo revisas.',
    icon: Landmark,
    roles: ['OWNER', 'ADMIN', 'ACCOUNTANT'],
    feature: 'accounting',
    paths: ['/contabilidad'],
    keywords: ['contabilidad', 'contador', 'puc', 'asientos', 'comprobantes', 'balance', 'libro diario', 'mayor', 'cierre de mes', 'terceros', 'modo contador', 'niif'],
    sections: [
      {
        title: 'Activarla',
        text: 'En Contabilidad › Inicio sigue "Activa tu contabilidad automática" en 4 pasos: tu negocio, marco contable, bancos y billeteras, y desde cuándo. Luego puedes "Registrar mis saldos iniciales" u "Omitir por ahora".',
      },
      {
        title: 'Qué pasa solo',
        text: 'Cada venta, compra, gasto, pago y ajuste de inventario se registra en la contabilidad automáticamente. No tienes que escribir asientos.',
        example: 'vendes $119.000 en efectivo con IVA incluido: entran $119.000 a Caja, $100.000 de ingreso por ventas y $19.000 de IVA por pagar. En modo contador lo ves con los códigos PUC 1105, 4135 y 2408.',
      },
      {
        title: 'Modo contador',
        text: 'Con el interruptor "Modo contador" (arriba en Contabilidad) ves los nombres técnicos y los códigos del PUC: comprobantes, periodos, libro mayor. Apagado, ves nombres sencillos. Viene encendido solo para el rol Contador y se recuerda por usuario.',
      },
      {
        title: 'Revisar y cerrar el mes',
        steps: [
          'Mira "Pendientes": operaciones que no se pudieron contabilizar. Toca "Reintentar".',
          'En Reportes descarga el balance de prueba, libro diario o mayor (también en Excel).',
          'En Cierres de mes cierra el mes para que no se modifique. Reabrirlo pide motivo y solo lo hace el Propietario o el Contador.',
        ],
        tip: 'Un movimiento contabilizado no se edita: se reversa. Así queda la trazabilidad completa.',
      },
    ],
    faqs: [
      { q: '¿Necesito saber de contabilidad?', a: 'No. Todo se registra solo. Con el modo contador apagado ves nombres sencillos; tu contador puede encenderlo para ver el detalle.' },
      { q: '¿Cómo invito a mi contador?', a: 'En Configuración › Equipo invítalo con el rol Contador: ve facturación, contabilidad, impuestos y datos fiscales, pero no la configuración del negocio.' },
      { q: '¿Qué hago con lo que está en "Pendientes"?', a: 'Normalmente falta un dato (por ejemplo, una cuenta de banco). Corrígelo y toca "Reintentar".' },
    ],
    links: [
      { label: 'Ir a Contabilidad', route: 'accounting' },
      { label: 'Pendientes por contabilizar', route: 'accounting-pending' },
      { label: 'Reportes contables', route: 'accounting-reports' },
      { label: 'Cierres de mes', route: 'accounting-periods' },
    ],
  },
  {
    slug: 'compras',
    module: 'Compras y gastos',
    title: 'Compras, gastos y caja menor',
    summary: 'Registra lo que compras y gastas, carga facturas de proveedores y controla lo que debes.',
    icon: ShoppingCart,
    roles: ['OWNER', 'ADMIN', 'ACCOUNTANT'],
    feature: 'accounting',
    paths: ['/compras'],
    keywords: ['compras', 'gastos', 'proveedor', 'factura de compra', 'por pagar', 'cuentas por pagar', 'caja menor', 'retencion', 'documento soporte', 'xml', 'recibo'],
    sections: [
      {
        title: 'Registrar una compra',
        steps: [
          'Compras y gastos › "Registrar compra".',
          'Carga la factura electrónica del proveedor (XML o ZIP) o escribe los datos a mano.',
          'Agrega las líneas (productos o servicios). Si la mercancía no ha llegado, marca "La mercancía aún no ha llegado".',
          'Toca "Registrar compra".',
        ],
        example: 'compras $500.000 + IVA $95.000 = $595.000. Si eres agente de retención, VendeYa sugiere la retención (por ejemplo 2,5 % = $12.500) y le pagas al proveedor $582.500.',
      },
      {
        title: 'Registrar un gasto',
        text: 'Toca "Registrar gasto": "¿En qué gastaste?", "¿Cuánto pagaste?" y "¿Ya lo pagaste?" (Sí o No, lo debo). Puedes adjuntar la foto del recibo.',
        example: 'arriendo del local de $1.200.000 pagado por transferencia: queda como gasto pagado del mes.',
      },
      {
        title: 'Lo que debes (Por pagar)',
        text: 'En "Por pagar" ves las facturas pendientes con su vencimiento. Puedes pagar, abonar o pagar varias a la vez, y descargar el listado en Excel.',
      },
      {
        title: 'Caja menor',
        text: 'Crea un fondo de caja menor (sede, responsable y monto). El cajero o vendedor registra cada gasto con su recibo; luego haces el arqueo y lo reembolsas.',
      },
    ],
    faqs: [
      { q: '¿Cómo cargo las facturas que me mandan los proveedores?', a: 'En "Facturas electrónicas" arrastra el XML o el ZIP que te llegó al correo (hasta 10 archivos a la vez).' },
      { q: '¿Quién puede registrar gastos de caja menor?', a: 'El Cajero y el Vendedor ven solo Caja menor; Propietario, Administrador y Contador ven todo el módulo.' },
      { q: '¿Desde qué plan está?', a: 'Compras y gastos viene con la contabilidad, en los planes Pro y Distribuidor.' },
    ],
    links: [
      { label: 'Ir a Compras y gastos', route: 'purchases' },
      { label: 'Registrar compra', route: 'purchase-new' },
      { label: 'Registrar gasto', route: 'expense-new' },
      { label: 'Por pagar', route: 'purchases-payables' },
      { label: 'Caja menor', route: 'purchases-petty-cash' },
    ],
  },
  {
    slug: 'impuestos',
    module: 'Impuestos',
    title: 'Impuestos',
    summary: 'Cuánto IVA, retención, ICA o impuesto al consumo te toca pagar y cuándo vence.',
    icon: BadgePercent,
    roles: ['OWNER', 'ADMIN', 'ACCOUNTANT'],
    feature: 'accounting',
    paths: ['/impuestos'],
    keywords: ['impuestos', 'iva', 'retencion', 'retefuente', 'reteica', 'ica', 'impuesto al consumo', 'inc', 'bolsas', 'simple', 'calendario', 'vencimientos', 'formulario 300', 'formulario 350', 'certificados', 'dian'],
    sections: [
      {
        title: 'Cómo funciona',
        text: 'VendeYa calcula un valor estimado de cada impuesto con tus ventas, compras y gastos, según tu perfil tributario (Configuración › Datos fiscales). Te da un borrador en PDF y un Excel para tu contador. VendeYa no presenta nada ante la DIAN: tú (o tu contador) lo presentas, y luego marcas "Registrar presentación" y "Registrar pago".',
        example: 'en el bimestre vendiste $1.190.000 con IVA incluido (IVA generado $190.000) y tus compras tuvieron $57.000 de IVA: el IVA estimado a pagar es $133.000.',
      },
      {
        title: 'Lo que ves depende de tu régimen',
        text: 'Si estás en el Régimen SIMPLE se ocultan Retenciones e ICA y ves el anticipo del SIMPLE. Impuesto al consumo aparece si eres responsable de INC, y Bolsas plásticas si las tienes activadas.',
      },
      {
        title: 'Calendario tributario',
        text: 'En Calendario ves las fechas de vencimiento según tu NIT. Te enviamos un correo 10, 5 y 1 día antes de cada vencimiento.',
      },
    ],
    faqs: [
      { q: '¿VendeYa declara por mí?', a: 'No. Calcula los valores y te prepara el borrador. La presentación y el pago se hacen en la DIAN o en tu municipio.' },
      { q: '¿Dónde descargo los certificados de retención para mis proveedores?', a: 'En Impuestos › Certificados.' },
      { q: '¿Por qué no veo el ICA?', a: 'Si estás en el Régimen SIMPLE, el ICA va incluido en el SIMPLE y por eso se oculta.' },
    ],
    links: [
      { label: 'Ir a Impuestos', route: 'taxes' },
      { label: 'Calendario tributario', route: 'taxes-calendar' },
      { label: 'IVA', route: 'taxes-iva' },
      { label: 'Datos fiscales', route: 'settings-fiscal' },
    ],
  },
  {
    slug: 'campanas',
    module: 'WhatsApp y chat',
    title: 'Campañas por WhatsApp',
    summary: 'Envía promociones a los clientes que aceptaron recibirlas, con tope de presupuesto.',
    icon: Megaphone,
    roles: ['OWNER', 'ADMIN'],
    feature: 'campaigns',
    paths: ['/campanas'],
    keywords: ['campañas', 'promociones', 'marketing', 'masivo', 'plantilla', 'audiencia', 'difusion'],
    sections: [
      {
        title: 'Antes de empezar',
        text: 'Las campañas están en los planes Pro y Distribuidor y necesitan la conexión oficial de Meta (WhatsApp Cloud API) con una plantilla de marketing aprobada. Con la conexión por QR no se pueden hacer campañas.',
      },
      {
        title: 'Crear una campaña en 3 pasos',
        steps: [
          'Mensaje: elige la plantilla aprobada y llena sus datos (por ejemplo el nombre del cliente).',
          'Audiencia: solo entran clientes que autorizaron recibir promociones. Filtra por etiquetas, sede, zona, lista de precios, productos que compraron o fecha de su última compra.',
          'Envío: prográmala, pon un tope de presupuesto y revisa el costo estimado.',
          'Para enviarla escribe ENVIAR y confirma. También puedes "Guardar como borrador".',
        ],
        example: 'si pones un tope de $50.000, la campaña no gasta más de eso. El costo de cada mensaje lo cobra Meta.',
      },
      {
        title: 'Resultados',
        text: 'Después del envío ves el embudo de la campaña (cuántos mensajes avanzaron en cada etapa) y las ventas que se lograron con ella.',
      },
    ],
    faqs: [
      { q: '¿Por qué un cliente no aparece en la audiencia?', a: 'Porque no ha autorizado recibir promociones. Por ley (Ley 1581) solo se envían a quienes aceptaron.' },
      { q: '¿Cuántos mensajes puedo enviar al mes?', a: 'Depende del plan: Pro 2.000 destinatarios al mes y Distribuidor 10.000 (valores de referencia).' },
    ],
    links: [
      { label: 'Ir a Campañas', route: 'campaigns' },
      { label: 'Nueva campaña', route: 'campaign-new' },
      { label: 'Plantillas de WhatsApp', route: 'settings-whatsapp' },
    ],
  },
  {
    slug: 'usuarios',
    module: 'Configuración y cuenta',
    title: 'Usuarios y roles',
    summary: 'Invita a tu equipo y dale a cada persona solo lo que necesita.',
    icon: Users,
    roles: ['OWNER', 'ADMIN'],
    paths: ['/configuracion/equipo'],
    keywords: ['usuarios', 'equipo', 'roles', 'permisos', 'invitar', 'cajero', 'vendedor', 'contador', 'bodeguero', 'administrador'],
    sections: [
      {
        title: 'Invitar a alguien',
        steps: [
          'Configuración › Equipo › "Invitar a alguien".',
          'Escribe su correo, elige el rol y las sedes donde trabaja (o "Acceso a todas las sedes").',
          'Le llega un correo; tiene 7 días para aceptar la invitación y crear su contraseña.',
        ],
        tip: 'Necesitas haber verificado tu correo para invitar. Solo el Propietario puede dar los roles de Propietario o Administrador.',
      },
      {
        title: 'Qué hace cada rol',
        steps: [
          'Propietario: control total, incluida la facturación del plan y la pasarela de pagos.',
          'Administrador: administra el comercio, el equipo y la configuración.',
          'Vendedor: pedidos y clientes en sus sedes.',
          'Cajero: vende en el punto de venta de su caja, sin ver costos ni otras cajas.',
          'Bodeguero: opera el inventario de sus sedes.',
          'Agente de chat: atiende conversaciones en el Chat.',
          'Contador: facturas electrónicas, contabilidad, impuestos y datos fiscales.',
          'Solo lectura: consulta sin modificar nada.',
        ],
      },
    ],
    faqs: [
      { q: '¿Cuántos usuarios puedo tener?', a: 'Depende del plan (Gratis 1 usuario). Míralo en Configuración › Plan.' },
      { q: '¿Cómo le quito el acceso a alguien?', a: 'En Configuración › Equipo, en esa persona toca "Quitar del equipo". También puedes cambiar su rol y sedes con "Editar rol y sedes".' },
    ],
    links: [
      { label: 'Ir a Equipo', route: 'settings-team' },
      { label: 'Ver auditoría', route: 'settings-audit' },
    ],
  },
  {
    slug: 'configuracion',
    module: 'Configuración y cuenta',
    title: 'Configuración del negocio',
    summary: 'Datos del negocio y fiscales, zonas de entrega, formas de pago, ajustes y tu plan.',
    icon: Settings,
    roles: ['OWNER', 'ADMIN'],
    paths: ['/configuracion'],
    keywords: ['configuracion', 'datos fiscales', 'nit', 'regimen', 'zonas de entrega', 'domicilios', 'barrios', 'pagos', 'nequi', 'daviplata', 'wompi', 'plan', 'mejorar plan', 'auditoria'],
    sections: [
      {
        title: 'Datos fiscales (una sola vez)',
        text: 'En Configuración › Datos fiscales escribes tu NIT (el dígito de verificación se calcula solo), razón social, régimen, municipio y responsabilidades del RUT. Si no sabes qué poner, toca "Usar el asistente". Facturación, contabilidad, impuestos y el POS leen estos datos de aquí.',
      },
      {
        title: 'Zonas de entrega',
        text: 'En Zonas de entrega defines dónde haces domicilios, por barrios o por distancia, con su costo, pedido mínimo y tiempo de entrega.',
        example: 'zona "Barrio Centro": domicilio $4.000, pedido mínimo $20.000, entrega en 40 minutos.',
      },
      {
        title: 'Métodos de pago',
        text: 'En Métodos de pago marcas cómo te pagan (contraentrega, Nequi, Daviplata, Bre-B, transferencia…). Desde el plan Pro el propietario puede conectar una pasarela de pagos en línea (Wompi o ePayco).',
      },
      {
        title: 'Tu plan',
        text: 'En Configuración › Plan ves tu plan, sus límites y puedes mejorarlo. Si pagas el año, pagas el equivalente a 10 meses. Solo el propietario cambia el plan.',
      },
    ],
    faqs: [
      { q: '¿Dónde veo quién cambió algo?', a: 'En Configuración › Auditoría queda el registro de las acciones importantes.' },
      { q: 'Soy contador, ¿por qué no veo Configuración?', a: 'El Contador y Solo lectura ven solo Datos fiscales y Sedes, que aparecen directamente en el menú.' },
    ],
    links: [
      { label: 'Datos fiscales', route: 'settings-fiscal' },
      { label: 'Zonas de entrega', route: 'settings-zones' },
      { label: 'Métodos de pago', route: 'settings-payments' },
      { label: 'Mi plan', route: 'settings-plan' },
    ],
  },
  {
    slug: 'ia',
    module: 'IA y reportes',
    title: 'Inteligencia artificial y créditos',
    summary: 'Crea productos con una foto, lee listas de precios, interpreta pedidos, escribe textos y controla tus créditos o usa tu propia llave.',
    icon: Sparkles,
    roles: ['OWNER', 'ADMIN', 'SELLER', 'CHAT_AGENT', 'WAREHOUSE'],
    feature: 'ai',
    paths: ['/ia'],
    keywords: ['ia', 'inteligencia artificial', 'creditos', 'comprar creditos', 'llave', 'api key', 'claude', 'anthropic', 'foto del producto', 'lista de precios del proveedor', 'interpretar pedido', 'textos', 'marketing', 'saldo'],
    sections: [
      {
        title: 'Qué puedes hacer',
        steps: [
          'Foto del producto: toma o sube una foto del empaque o la prenda y toca "Analizar con IA". Te propone nombre, marca, categoría, descripción y variantes; revisa y toca "Crear producto con esta sugerencia".',
          'Importar lista de precios del proveedor: sube un PDF o foto (hasta 8 MB) y te devuelve una tabla de producto, unidad y precio para copiar a la plantilla de Excel.',
          'Interpretar pedido: pega el mensaje del cliente (o lo que dijo en el audio), toca "Interpretar pedido" y luego "Abrir como nuevo pedido".',
          'Textos de marketing: escribe qué quieres comunicar, elige canal y tono, y toca "Generar textos". Te da hasta 5 opciones para copiar.',
        ],
        tip: 'Si escribes el código de barras al crear un producto, primero lo buscamos en la biblioteca de VendeYa y ahorras créditos.',
      },
      {
        title: 'Créditos',
        text: 'Cada uso descuenta créditos y queda en el "Registro de uso". El plan Distribuidor trae 1.000 créditos al mes. En "Saldo" ves cuántos te quedan y en "Últimos 30 días" en qué los usaste. El propietario puede comprar más en "Comprar créditos adicionales".',
        example: 'una consulta de texto gasta 1 crédito, una plantilla de tienda 3 y una imagen creada con IA 5. Con 1.000 créditos alcanzas, por ejemplo, para 900 consultas y 20 imágenes.',
      },
      {
        title: 'Tu propia llave de Claude (opcional)',
        text: 'Si prefieres pagarle directo a Anthropic, pon tu llave y no se gastan tus créditos de VendeYa (salvo las imágenes, que siguen usando créditos).',
        steps: [
          'Entra a console.anthropic.com y crea tu cuenta o inicia sesión.',
          'En Billing agrega una tarjeta y recarga saldo (por ejemplo US$ 5).',
          'En API Keys toca Create Key, ponle un nombre (por ejemplo "VendeYa") y cópiala. Empieza por sk-ant-.',
          'En VendeYa, en IA › "Tu propia llave de Claude", pégala y toca "Probar y guardar".',
        ],
        tip: 'La guardamos cifrada y solo mostramos los últimos 4 caracteres. Solo el propietario puede ponerla, cambiarla o quitarla.',
      },
    ],
    faqs: [
      { q: '¿Mis datos se usan para entrenar la IA?', a: 'No. Tus datos no se usan para entrenar modelos.' },
      { q: '¿Siempre tengo que revisar lo que propone la IA?', a: 'Sí. Todo lo que hace la IA es una sugerencia: nada se guarda ni se publica hasta que tú lo confirmas.' },
      { q: 'No veo el menú IA, ¿por qué?', a: 'La IA está en el plan Distribuidor. Con otro plan aparece con candado; míralo en Configuración › Plan.' },
    ],
    links: [
      { label: 'Ir a IA', route: 'ai' },
      { label: 'Mi plan', route: 'settings-plan' },
    ],
  },
  {
    slug: 'reportes',
    module: 'IA y reportes',
    title: 'Reportes',
    summary: 'Ventas con margen, ventas por sede, canal, producto o vendedor, inventario, embudo del catálogo y campañas.',
    icon: BarChart3,
    roles: ['OWNER', 'ADMIN', 'ACCOUNTANT', 'READONLY', 'SELLER'],
    paths: ['/reportes'],
    keywords: ['reportes', 'informes', 'estadisticas', 'ventas', 'margen', 'ganancia', 'ticket promedio', 'excel', 'inventario', 'sin movimiento', 'embudo', 'conversion', 'vendedor'],
    sections: [
      {
        title: 'Ver tus ventas',
        steps: [
          'Entra a Reportes y elige las fechas "Desde" y "Hasta".',
          'Arriba ves Ventas, Margen, Pedidos y Ticket promedio, y un gráfico de ventas y costo por día.',
          'En "Agrupar por" eliges ver las ventas por sede, canal, producto o vendedor.',
          'Toca "Exportar Excel" para descargarlo.',
        ],
        example: 'si vendiste $2.000.000 y tus productos te costaron $1.300.000, tu margen es $700.000 (35 %). Si fueron 80 pedidos, tu ticket promedio es $25.000.',
        tip: 'El margen solo es correcto si llenas el costo de cada producto.',
      },
      {
        title: 'Inventario',
        text: '"Valorización del inventario" te dice cuánto vale lo que tienes en bodega (también en Excel). "Productos sin movimiento" muestra lo que no se ha vendido en los días que elijas y cuánto capital tienes quieto ahí.',
      },
      {
        title: 'Catálogo y campañas',
        text: 'El "Embudo del catálogo público" muestra cuántas personas visitaron, agregaron al carrito, empezaron a pagar e hicieron el pedido, y tu porcentaje de conversión. "Campañas enviadas" muestra destinatarios, leídos, fallidos y costo de cada campaña.',
      },
    ],
    faqs: [
      { q: '¿Las cifras incluyen el POS?', a: 'Sí. Ventas incluye catálogo, WhatsApp, chat y punto de venta; agrupa por canal para verlos por separado.' },
      { q: '¿En qué hora se cuentan los días?', a: 'En hora de Colombia.' },
    ],
    links: [{ label: 'Ir a Reportes', route: 'reports' }],
  },
  {
    slug: 'mi-perfil',
    module: 'Configuración y cuenta',
    title: 'Mi perfil y seguridad',
    summary: 'Cambia tu nombre y el de la tienda, tu contraseña, activa la verificación en dos pasos y cierra sesiones.',
    icon: ShieldCheck,
    paths: ['/perfil'],
    keywords: ['perfil', 'mi cuenta', 'nombre', 'cambiar nombre', 'nombre de la tienda', 'contraseña', 'clave', 'dos pasos', '2fa', 'authenticator', 'sesiones', 'cerrar sesion', 'seguridad'],
    sections: [
      {
        title: 'Cambiar tu nombre o el de la tienda',
        steps: [
          'Toca tu foto o iniciales (arriba a la derecha) y entra a Mi perfil.',
          'En la tarjeta con tu nombre toca "Editar".',
          'Cambia "Tu nombre" y, si eres dueño o administrador, el "Nombre de la tienda".',
          'Toca "Guardar".',
        ],
        tip: 'El nombre de la tienda es el que ven tus clientes en el catálogo, WhatsApp y facturas.',
      },
      {
        title: 'Cambiar la contraseña',
        text: 'Escribe tu contraseña actual y la nueva dos veces (mínimo 10 caracteres, con letras y números) y toca "Cambiar contraseña". Cerramos tu cuenta en los otros dispositivos por seguridad.',
      },
      {
        title: 'Verificación en dos pasos',
        steps: [
          'Instala en tu celular Google Authenticator, Microsoft Authenticator o Authy.',
          'En Mi perfil toca "Activar" y escanea el código QR con la app.',
          'Escribe el código de 6 dígitos que aparece en la app y toca "Activar".',
        ],
        tip: 'Es muy recomendada para dueños y administradores: aunque alguien sepa tu contraseña, no puede entrar sin tu celular.',
      },
      {
        title: 'Sesiones activas',
        text: 'Ves los dispositivos donde tu cuenta está abierta. Si no reconoces alguno, toca "Cerrar" en esa sesión y cambia tu contraseña.',
      },
    ],
    faqs: [
      { q: 'Olvidé mi contraseña', a: 'En la pantalla de entrada toca "¿Olvidaste tu contraseña?" y te enviamos un enlace a tu correo.' },
      { q: 'Cambié de celular y no tengo la app de autenticación', a: 'Pídele al propietario del negocio o a soporte de VendeYa que te ayude a recuperar el acceso.' },
    ],
    links: [{ label: 'Ir a Mi perfil', route: 'profile' }],
  },
];

/** Todas las guías: las generales de cada módulo y las de cada acción (carpeta guides-modulos). */
export const GUIDES: Guide[] = [...BASE_GUIDES, ...MODULE_GUIDES];

/** A dónde lleva el botón "?" del encabezado: la guía de la pantalla actual, o el centro de ayuda. */
export function helpTargetFor(path: string): RouteLocationRaw {
  if (path === '/ayuda' || path.startsWith('/ayuda/')) return { name: 'help' };
  const g = guideForPath(GUIDES, path);
  return g ? { name: 'help-guide', params: { slug: g.slug } } : { name: 'help' };
}
