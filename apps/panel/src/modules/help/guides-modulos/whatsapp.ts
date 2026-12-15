import {
  BadgeCheck,
  BarChart3,
  Bell,
  Bot,
  CalendarClock,
  Clock,
  FileText,
  Gauge,
  Hand,
  ImagePlus,
  KeyRound,
  Megaphone,
  MessageCircleQuestion,
  MessageSquareText,
  QrCode,
  ShoppingBag,
  UserCheck,
  Users,
  Wrench,
} from 'lucide-vue-next';
import type { Guide } from '../search';

/** Guías de acciones concretas de WhatsApp, Chat Center, Asistente y Campañas. Deben coincidir con lo que hacen las pantallas. */
export const WHATSAPP_GUIDES: Guide[] = [
  {
    slug: 'whatsapp-conectar-qr',
    module: 'WhatsApp y chat',
    title: 'Conectar WhatsApp por QR paso a paso',
    summary: 'Vincula tu WhatsApp actual escaneando un código, como cuando abres WhatsApp Web.',
    icon: QrCode,
    roles: ['OWNER', 'ADMIN'],
    feature: 'whatsappBaileys',
    keywords: ['qr', 'codigo qr', 'escanear', 'vincular', 'dispositivos vinculados', 'conectar whatsapp', 'baileys', 'emprendedor'],
    sections: [
      {
        title: 'Antes de empezar',
        text: 'La conexión por QR está en el plan Emprendedor. Si tu plan no la incluye, el botón aparece con un candado. Necesitas tener tu correo verificado y el celular con WhatsApp a la mano. Solo el propietario o el administrador pueden conectar.',
      },
      {
        title: 'Conectar el número',
        steps: [
          'Entra a Configuración › WhatsApp. Estás en la pestaña "Canales".',
          'En la tarjeta "Conexión por QR" toca "Conectar por QR".',
          'Lee el aviso "Lee esto antes de continuar". Explica que esta conexión no es la oficial de Meta.',
          'Revisa el "Nombre del canal" (viene como "WhatsApp principal") y, si tienes varias, elige la "Sede". Por defecto sirve para "Todas las sedes".',
          'Marca la casilla "Entiendo los riesgos de la conexión por QR (no oficial) y los acepto." Sin marcarla el botón no se activa.',
          'Toca "Generar QR". Aparece tu canal con el estado "Esperando QR" y el código en pantalla.',
          'En tu celular abre WhatsApp › Dispositivos vinculados › Vincular un dispositivo y escanea el código.',
          'Espera unos segundos: el estado cambia a "Conectado" solo. El código se actualiza solo si tarda.',
        ],
        tip: 'Si ves el aviso "Debes verificar tu correo para conectar canales", verifica tu correo primero y vuelve a intentar.',
      },
      {
        title: 'Cuándo usar el QR y cuándo no',
        text: 'Sirve para atender clientes en el Chat y para que el asistente responda. No es para envíos masivos: las campañas solo funcionan con la conexión oficial de Meta (planes Pro y Distribuidor).',
      },
    ],
    faqs: [
      { q: 'Me quedé en "Esperando QR" y no pasa nada, ¿qué hago?', a: 'Escanea el código desde WhatsApp › Dispositivos vinculados. El código se renueva solo; si se te pasó el tiempo, espera el nuevo y vuelve a escanear. La pantalla se actualiza sola cada pocos segundos.' },
      { q: '¿Por qué el botón "Conectar por QR" tiene un candado?', a: 'Porque tu plan no incluye la conexión por QR. Sube de plan desde el aviso que aparece junto al candado.' },
    ],
    links: [
      { label: 'Ir a WhatsApp', route: 'settings-whatsapp' },
      { label: 'Ir al Chat', route: 'chat' },
    ],
  },
  {
    slug: 'whatsapp-conectar-meta',
    module: 'WhatsApp y chat',
    title: 'Conectar la API oficial de Meta (WhatsApp Cloud)',
    summary: 'Conecta tu número con la ventana de Meta para tener plantillas y campañas.',
    icon: BadgeCheck,
    roles: ['OWNER', 'ADMIN'],
    feature: 'whatsappCloud',
    keywords: ['meta', 'cloud api', 'api oficial', 'embedded signup', 'facebook', 'conectar con meta', 'whatsapp business', 'oficial', 'pro', 'distribuidor'],
    sections: [
      {
        title: 'Antes de empezar',
        text: 'Esta conexión es de los planes Pro y Distribuidor. Necesitas tu cuenta de Facebook y el número de WhatsApp que usarás para vender. Ojo: el número que conectes aquí no puede estar abierto al mismo tiempo en la app de WhatsApp del celular. Los mensajes que pasen el límite gratis los cobra Meta directamente a tu cuenta.',
      },
      {
        title: 'Conectar con un clic',
        steps: [
          'Entra a Configuración › WhatsApp, pestaña "Canales".',
          'En la tarjeta "WhatsApp Cloud API (oficial)" toca "Conectar con Meta".',
          'En la ventana que se abre, toca "Abrir ventana de Meta" e inicia sesión con tu Facebook.',
          'Elige tu negocio y el número de WhatsApp (o crea uno nuevo: te llega un código por SMS).',
          'Termina los pasos de Meta. VendeYa conecta tu número solo y verás el aviso "¡Tu WhatsApp quedó conectado!".',
          'Tu canal aparece en "Tus canales" con el estado "Conectado". Los mensajes de tus clientes llegan al Chat.',
        ],
        tip: 'Si ves el aviso "La conexión oficial aún no está activa", escríbenos y te ayudamos a conectarlo. Mientras tanto puedes usar la conexión por QR.',
      },
      {
        title: 'Si soporte te dio los datos a mano',
        text: 'Debajo del botón está el enlace "Soporte me dio los datos: ingresarlos a mano". Al abrirlo llenas el "Código de autorización", el "Phone number ID", el "WABA ID" y el nombre, y tocas "Conectar". Solo hazlo si soporte te lo pide.',
      },
    ],
    faqs: [
      { q: '¿Puedo seguir usando el mismo número en mi celular?', a: 'No al mismo tiempo. El número conectado con la API oficial no puede estar abierto en la app de WhatsApp del celular.' },
      { q: '¿Quién paga los mensajes?', a: 'Meta se los cobra directamente a tu cuenta cuando pasas el cupo gratis. En la pestaña "Consumo" ves una estimación.' },
    ],
    links: [
      { label: 'Ir a WhatsApp', route: 'settings-whatsapp' },
      { label: 'Ver el consumo del mes', route: 'settings-whatsapp' },
    ],
  },
  {
    slug: 'whatsapp-token-experto',
    module: 'WhatsApp y chat',
    title: 'Conectar con un token de Meta (para expertos)',
    summary: 'Configuración manual con el Phone number ID, el WABA ID y el token de acceso.',
    icon: KeyRound,
    roles: ['OWNER'],
    feature: 'whatsappCloud',
    keywords: ['token', 'token de acceso', 'manual', 'waba', 'phone number id', 'configuracion manual', 'usuario del sistema', 'experto'],
    sections: [
      {
        title: 'Quién puede hacerlo',
        text: 'Solo el propietario ve la pestaña "Configuración manual". Si no eres técnico, usa mejor la conexión con un clic o pídele ayuda a soporte.',
      },
      {
        title: 'Guardar la configuración manual',
        steps: [
          'Entra a Configuración › WhatsApp y toca "Conectar con Meta".',
          'En la ventana, abre la pestaña "Configuración manual".',
          'Escribe el "Phone number ID" y el "WABA ID" (solo números).',
          'Pega el "Token de acceso". Usa un token de usuario del sistema de Meta.',
          'Si quieres, escribe el "Número" y cambia el "Nombre del canal".',
          'Toca "Guardar configuración". Verás "Canal configurado".',
        ],
        tip: 'El token se guarda cifrado y nunca se vuelve a mostrar. Guárdalo en un lugar seguro por si lo necesitas de nuevo. Debe tener al menos 20 caracteres.',
      },
    ],
    faqs: [
      { q: '¿Dónde saco el token?', a: 'Lo crea quien administra tu cuenta de Meta (usuario del sistema). Si no sabes cómo, escríbenos y te ayudamos.' },
      { q: 'Me dice "Revisa los IDs y el token de acceso", ¿qué falla?', a: 'Los dos IDs deben ser solo números (entre 5 y 25 dígitos) y el token debe estar completo.' },
    ],
    links: [{ label: 'Ir a WhatsApp', route: 'settings-whatsapp' }],
  },
  {
    slug: 'whatsapp-arreglar-conexion',
    module: 'WhatsApp y chat',
    title: 'Arreglar, editar, desconectar o eliminar una conexión',
    summary: 'Qué hacer cuando venció el token, quieres cambiar el nombre o la sede, o debes reconectar un número.',
    icon: Wrench,
    roles: ['OWNER', 'ADMIN'],
    keywords: ['token vencido', 'venció', 'editar conexion', 'desconectar', 'cerrar sesion', 'eliminar canal', 'reconectar', 'error', 'canal', 'desconectado', 'sede'],
    sections: [
      {
        title: 'Cambiar el nombre, la sede o el token (Editar)',
        steps: [
          'Entra a Configuración › WhatsApp, pestaña "Canales". En "Tus canales" busca el número.',
          'Toca "Editar".',
          'Cambia el "Nombre del canal" o la "Sede" (los chats de este número se asignan a esa sede).',
          'Si es una conexión de Meta y Meta te dio un token nuevo, pégalo en "Nuevo token de Meta". Déjalo vacío para conservar el actual. Solo el propietario puede cambiar el token.',
          'Toca "Guardar cambios".',
        ],
        tip: 'Si tu conexión ya fallaba, cuando termines ve al Chat y toca "Reenviar" en los mensajes que salieron con "Error al enviar".',
      },
      {
        title: 'Cuando se venció el token de Meta',
        text: 'Verás un mensaje en rojo en la conexión y los mensajes saldrán con error. Usa "Editar" y pega el token nuevo: no necesitas conectar el número otra vez y tus chats siguen igual. Si tu cuenta tiene la conexión con un clic, en "Editar" también aparece "Reconecta con la ventana de Meta" para no copiar tokens: si eliges el mismo número, se actualiza la misma conexión.',
      },
      {
        title: 'Conectar, desconectar y cerrar sesión (conexión por QR)',
        steps: [
          'Si el canal dice "Desconectado", toca "Conectar" y escanea el QR otra vez.',
          'Para pausarlo, toca "Desconectar" y confirma. Dejarás de recibir mensajes hasta reconectar.',
          'Para sacar tu WhatsApp por completo, toca "Cerrar sesión" y confirma: tendrás que escanear el QR de nuevo.',
        ],
      },
      {
        title: 'Eliminar un canal',
        text: 'El botón con el ícono de basura (solo lo ve el propietario) elimina el canal. Las conversaciones se conservan. Antes de eliminar piensa si no te basta con "Editar": al eliminar tendrás que conectar el número de nuevo.',
      },
    ],
    faqs: [
      { q: '¿Por qué no veo el botón de eliminar?', a: 'Solo el propietario puede eliminar un canal. El administrador puede editar, conectar y desconectar.' },
      { q: 'Veo el botón "Simular mensaje", ¿qué es?', a: 'Es una herramienta de pruebas: crea un mensaje de un cliente falso para ver cómo llega al Chat. No envía nada a nadie.' },
    ],
    links: [
      { label: 'Ir a WhatsApp', route: 'settings-whatsapp' },
      { label: 'Ir al Chat', route: 'chat' },
    ],
  },
  {
    slug: 'whatsapp-plantillas-crear',
    module: 'WhatsApp y chat',
    title: 'Crear una plantilla de WhatsApp y enviarla a revisión',
    summary: 'Prepara un mensaje que Meta debe aprobar para escribir a clientes fuera de las 24 horas y para campañas.',
    icon: FileText,
    roles: ['OWNER', 'ADMIN'],
    feature: 'whatsappCloud',
    keywords: ['plantilla', 'plantillas', 'template', 'revision', 'aprobada', 'rechazada', 'meta', 'variables', 'utilidad', 'marketing', 'eliminar plantilla'],
    sections: [
      {
        title: 'Qué es una plantilla',
        text: 'Es un mensaje que Meta revisa y aprueba antes de que lo uses. Hay dos categorías: "Utilidad (pedidos, pagos)" y "Marketing (promociones)". Necesitas la conexión oficial de Meta (Pro o Distribuidor). Solo el propietario o el administrador las crean.',
      },
      {
        title: 'Crear la plantilla',
        steps: [
          'Entra a Configuración › WhatsApp y abre la pestaña "Plantillas".',
          'Toca "Nueva plantilla".',
          'Escribe el "Nombre": solo minúsculas, números y guion bajo, de 3 a 60 caracteres.',
          'Elige la "Categoría" e "Idioma" (Español, Español (Colombia) o Inglés).',
          'Si tienes más de un número oficial, elige el "Número".',
          'Escribe el "Mensaje". Para datos que cambian usa {{1}}, {{2}}… en orden.',
          'Toca "Crear plantilla". Queda en estado "Borrador".',
        ],
        example: 'Nombre: confirmacion_pedido. Mensaje: "Hola {{1}}, tu pedido #{{2}} por {{3}} está confirmado. ¡Gracias por comprar!". Al enviarla pondrás por ejemplo Laura, 1024 y $35.000.',
      },
      {
        title: 'Enviar a revisión y seguir el estado',
        steps: [
          'En la lista, en tu plantilla en "Borrador" toca "Enviar a revisión". Pasa a "En revisión de Meta".',
          'Cuando pase un rato, toca "Actualizar estado" para ver si cambió.',
          'Si queda "Aprobada", ya la puedes usar en el Chat y en campañas de marketing.',
          'Si queda "Rechazada", lee el "Motivo de rechazo" que aparece en rojo, corrige y vuelve a tocar "Enviar a revisión". Si prefieres empezar de cero, elimínala con el ícono de basura y crea otra.',
        ],
        tip: 'Para eliminar una plantilla toca el ícono de basura y confirma "Eliminar".',
      },
    ],
    faqs: [
      { q: '¿Cuánto demora Meta en aprobar?', a: 'Depende de Meta. Mientras diga "En revisión de Meta" no puedes usarla; toca "Actualizar estado" para consultar.' },
      { q: '¿Por qué me dice "Nombre: minúsculas, números y guion bajo"?', a: 'El nombre no puede tener mayúsculas, espacios ni tildes. Usa algo como confirmacion_pedido.' },
    ],
    links: [
      { label: 'Plantillas de WhatsApp', route: 'settings-whatsapp' },
      { label: 'Nueva campaña', route: 'campaign-new' },
    ],
  },
  {
    slug: 'whatsapp-consumo',
    module: 'WhatsApp y chat',
    title: 'Ver cuánto has gastado en WhatsApp este mes',
    summary: 'Revisa el cupo gratis y el costo estimado de cada número.',
    icon: Gauge,
    roles: ['OWNER', 'ADMIN'],
    keywords: ['consumo', 'costo', 'gasto', 'cupo gratis', 'conversaciones de servicio', 'cuanto cuesta', 'meta cobra'],
    sections: [
      {
        title: 'Dónde verlo',
        steps: [
          'Entra a Configuración › WhatsApp y abre la pestaña "Consumo".',
          'Verás una tarjeta por cada número conectado, con las "Conversaciones de servicio" usadas frente al cupo gratis del mes.',
          'Abajo ves las plantillas de utilidad, las de marketing, las conversaciones "Desde anuncios" y el "Costo estimado".',
        ],
        text: 'La barra cambia de color: verde, amarillo desde el 80% y rojo al llegar al 100%. Desde el 80% aparece un aviso: las conversaciones adicionales tienen costo en Meta.',
        example: 'Si el costo estimado dice $35.000, es lo que Meta te cobraría a tu cuenta ese mes con tarifas de referencia.',
      },
      {
        title: 'Importante',
        text: 'Los mensajes de WhatsApp Cloud los cobra Meta directamente al comercio. VendeYa solo muestra una estimación con tarifas de referencia.',
      },
    ],
    faqs: [{ q: 'No me sale ningún consumo.', a: 'Aparece "Sin consumo" cuando aún no has conectado un número de WhatsApp. Conéctalo y vuelve a mirar.' }],
    links: [{ label: 'Ir a WhatsApp', route: 'settings-whatsapp' }],
  },
  {
    slug: 'chat-bandeja-y-control',
    module: 'WhatsApp y chat',
    title: 'Atender una conversación: tomar control, devolver al bot, resolver',
    summary: 'Encuentra el chat, responde tú, pásalo de nuevo al bot y ciérralo.',
    icon: Hand,
    roles: ['OWNER', 'ADMIN', 'SELLER', 'CHAT_AGENT'],
    keywords: ['bandeja', 'filtros', 'tomar control', 'devolver al bot', 'resolver', 'reabrir', 'buscar chat', 'sin leer', 'nota interna', 'responder'],
    sections: [
      {
        title: 'Encontrar la conversación',
        steps: [
          'Abre Chat. A la izquierda está la bandeja, en vivo.',
          'Busca por nombre o celular en "Buscar nombre o celular".',
          'Elige la pestaña de estado: "Abiertas", "Pendientes" o "Resueltas".',
          'Afina con los filtros: asignación (Todos, Mías, Sin asignar), modo (Bot y humano, Con bot, Con agente), canal y etiqueta. Prende "Solo sin leer" si solo quieres los que no has abierto.',
          'Toca la conversación para abrirla. El círculo con número muestra cuántos mensajes no has leído.',
        ],
      },
      {
        title: 'Responder y devolver',
        steps: [
          'Si el chat tiene bot, arriba toca "Tomar control": el bot se pausa y la conversación queda asignada a ti.',
          'Escribe en "Escribe un mensaje…" y presiona Enter (Shift + Enter para otra línea). Toca el botón de enviar si prefieres.',
          'Para dejar un comentario solo para tu equipo, cambia de "Responder" a "Nota interna". La nota no le llega al cliente y se ve en amarillo.',
          'Cuando termines, toca "Devolver al bot" para que el asistente siga atendiendo, o "Resolver" para cerrar la conversación.',
          'Si el cliente vuelve a escribir sobre lo mismo, abre una resuelta y toca "Reabrir".',
        ],
        tip: 'Los roles de solo lectura pueden mirar los chats pero no ven los botones para responder ni cambiar el estado.',
      },
      {
        title: 'Entender las marcas de la bandeja',
        text: 'La insignia "Bot" indica que el asistente está respondiendo. Si ves avisos como "A tiempo", "Por vencer" o "SLA vencido" son los tiempos de primera respuesta: contesta primero los que están por vencer.',
      },
    ],
    faqs: [
      { q: '¿Qué pasa si no toco "Tomar control" y escribo?', a: 'Puedes escribir, pero el bot sigue activo y también puede responder. Toca "Tomar control" para que no se crucen.' },
      { q: '¿Cómo recibo un aviso cuando llega un mensaje?', a: 'Toca la campana de la parte de arriba de la bandeja ("Activar notificaciones") y permite las notificaciones en tu navegador. Te avisa cuando tienes otra pestaña abierta.' },
    ],
    links: [
      { label: 'Ir al Chat', route: 'chat' },
      { label: 'Configurar el asistente', route: 'assistant' },
    ],
  },
  {
    slug: 'chat-asignar-y-etiquetar',
    module: 'WhatsApp y chat',
    title: 'Asignar chats a tu equipo y ponerles etiquetas',
    summary: 'Reparte las conversaciones entre tus compañeros y organízalas con etiquetas.',
    icon: UserCheck,
    roles: ['OWNER', 'ADMIN', 'SELLER', 'CHAT_AGENT'],
    keywords: ['asignar', 'asignacion', 'equipo', 'agente', 'etiquetas', 'organizar', 'tomar conversacion', 'compañero', 'multi agente'],
    sections: [
      {
        title: 'Asignar una conversación',
        steps: [
          'Abre la conversación. A la derecha está el panel con los datos del cliente. En pantallas pequeñas toca el ícono de persona de arriba.',
          'En "Asignación" elige a la persona del equipo. Elige "Sin asignar" para quitarla.',
          'Si no puedes ver a tu equipo en la lista (solo propietario y administrador la ven), toca "Tomar conversación" para quedártela tú.',
        ],
        tip: 'En la bandeja usa el filtro "Mías" para ver solo lo tuyo y "Sin asignar" para repartir lo que nadie ha tomado.',
      },
      {
        title: 'Poner etiquetas',
        steps: [
          'En el panel del cliente, busca "Etiquetas".',
          'Escribe una etiqueta nueva en "Agregar etiqueta" y presiona Enter, o toca una de las que ya existen (aparecen con un +).',
          'Las etiquetas del chat se guardan solas.',
          'Después, en la bandeja, filtra por esa etiqueta.',
        ],
        example: 'Etiquetas útiles: reclamo, mayorista, pago pendiente.',
      },
    ],
    faqs: [
      { q: '¿Por qué no me sale la lista del equipo?', a: 'La lista completa del equipo solo la ven el propietario y los administradores. Los demás roles pueden tomar la conversación para ellos.' },
      { q: '¿Cómo creo etiquetas con color?', a: 'En Chat › "Respuestas rápidas y etiquetas" (ícono del mensaje arriba de la bandeja). Mira la guía de respuestas rápidas.' },
    ],
    links: [
      { label: 'Ir al Chat', route: 'chat' },
      { label: 'Respuestas rápidas y etiquetas', route: 'chat-settings' },
    ],
  },
  {
    slug: 'chat-respuestas-rapidas-etiquetas',
    module: 'WhatsApp y chat',
    title: 'Crear respuestas rápidas y etiquetas',
    summary: 'Guarda los mensajes que repites mucho y úsalos escribiendo una barra "/".',
    icon: MessageSquareText,
    roles: ['OWNER', 'ADMIN', 'CHAT_AGENT'],
    paths: ['/chat/respuestas'],
    keywords: ['respuestas rapidas', 'atajo', 'plantilla de chat', 'barra', 'etiqueta', 'color', 'frases', 'mensajes guardados', 'nombre del cliente'],
    sections: [
      {
        title: 'Crear una respuesta rápida',
        steps: [
          'En Chat toca el ícono del mensaje ("Respuestas rápidas y etiquetas") arriba de la bandeja.',
          'En "Respuestas rápidas" toca "Nueva respuesta".',
          'Escribe el "Atajo": minúsculas, números, guion o guion bajo, máximo 30. No hace falta poner la barra.',
          'Escribe el "Mensaje". Puedes usar {nombre} para que salga el nombre del cliente.',
          'Toca "Guardar".',
        ],
        example: 'Atajo: horario. Mensaje: "Hola {nombre}, atendemos de lunes a sábado de 8 a. m. a 6 p. m.".',
      },
      {
        title: 'Usarla en un chat',
        steps: [
          'En la caja de mensaje escribe "/". Aparece la lista de tus atajos.',
          'Sigue escribiendo para filtrar, usa las flechas y toca Enter, o toca la opción.',
          'El mensaje se llena (con el nombre del cliente) y lo revisas antes de enviarlo.',
        ],
      },
      {
        title: 'Editar o eliminar',
        text: 'Cada respuesta tiene un lápiz para editarla y una basura para eliminarla (pide confirmación).',
      },
      {
        title: 'Crear etiquetas',
        steps: [
          'En la misma pantalla, tarjeta "Etiquetas", escoge un color.',
          'Escribe el nombre en "Nueva etiqueta (ej.: reclamo)" (máximo 30 letras).',
          'Toca "Agregar". Para borrar una, toca la basura junto a su nombre: solo propietario y administrador la ven.',
        ],
      },
    ],
    faqs: [
      { q: '¿Por qué no me deja guardar el atajo?', a: 'Solo acepta minúsculas, números, guion o guion bajo, de 1 a 30 caracteres. Sin espacios ni tildes.' },
      { q: '¿Quién puede crearlas?', a: 'El propietario, el administrador y el agente de chat. Los demás roles las usan, pero no las editan.' },
    ],
    links: [
      { label: 'Respuestas rápidas y etiquetas', route: 'chat-settings' },
      { label: 'Ir al Chat', route: 'chat' },
    ],
  },
  {
    slug: 'chat-escribir-despues-24h',
    module: 'WhatsApp y chat',
    title: 'Escribirle a un cliente después de 24 horas',
    summary: 'Usa una plantilla aprobada cuando WhatsApp ya no deja escribir mensajes normales.',
    icon: Clock,
    roles: ['OWNER', 'ADMIN', 'SELLER', 'CHAT_AGENT'],
    keywords: ['24 horas', 'ventana', 'ventana cerrada', 'plantilla', 'enviar plantilla', 'fuera de ventana', 'no puedo escribir', 'retomar conversacion'],
    sections: [
      {
        title: 'Por qué pasa',
        text: 'En la conexión oficial de Meta, WhatsApp solo deja responder con texto libre durante 24 horas después del último mensaje del cliente. Arriba de la conversación ves "Ventana de 24 h abierta · quedan…" o "Ventana de 24 h cerrada: solo puedes enviar plantillas aprobadas.".',
      },
      {
        title: 'Enviar una plantilla',
        steps: [
          'Abre la conversación. Si la ventana está cerrada, aparece "La ventana de 24 horas está cerrada." con el botón "Enviar plantilla" (también sale solo si intentas escribir).',
          'Toca "Enviar plantilla". Se listan solo las plantillas "Aprobadas".',
          'Elige la que necesitas.',
          'Llena las variables ({{1}}, {{2}}…). La primera se llena con el primer nombre del cliente. Debes completar todas.',
          'Mira la vista previa verde y toca "Enviar plantilla". Verás "Plantilla enviada".',
        ],
        tip: 'Si la lista sale vacía ("No tienes plantillas aprobadas"), toca "Crea una en WhatsApp" y sigue la guía de plantillas.',
      },
    ],
    faqs: [
      { q: '¿Y con la conexión por QR?', a: 'La ventana de 24 horas aplica a la conexión oficial de Meta. Con QR no verás ese aviso.' },
      { q: 'Cuando el cliente responde, ¿ya puedo escribir normal?', a: 'Sí: su respuesta abre de nuevo la ventana de 24 horas.' },
    ],
    links: [
      { label: 'Ir al Chat', route: 'chat' },
      { label: 'Plantillas de WhatsApp', route: 'settings-whatsapp' },
    ],
  },
  {
    slug: 'chat-fotos-audios-reenviar',
    module: 'WhatsApp y chat',
    title: 'Enviar fotos y notas de voz, citar un mensaje y reenviar los que fallaron',
    summary: 'Adjunta una foto o audio, graba una nota de voz, contesta un mensaje específico y reintenta los errores.',
    icon: ImagePlus,
    roles: ['OWNER', 'ADMIN', 'SELLER', 'CHAT_AGENT'],
    keywords: ['foto', 'imagen', 'audio', 'nota de voz', 'microfono', 'adjuntar', 'citar', 'responder mensaje', 'reenviar', 'error al enviar', 'fallido', '16 mb'],
    sections: [
      {
        title: 'Enviar una foto o un audio',
        steps: [
          'En una conversación de WhatsApp, toca el ícono de imagen "Adjuntar foto o audio".',
          'Elige una foto (JPG, PNG o WebP) o un audio de tu equipo. Máximo 16 MB.',
          'Si antes escribiste un texto en la caja, sale como pie de foto.',
        ],
        tip: 'Estos botones solo aparecen en chats de WhatsApp, en modo "Responder" (no en "Nota interna").',
      },
      {
        title: 'Grabar una nota de voz',
        steps: [
          'Toca el micrófono "Grabar nota de voz" y permite el acceso al micrófono si el navegador lo pide.',
          'Habla. Verás el tiempo en rojo (máximo 5 minutos).',
          'Toca el cuadrado "Detener y enviar nota de voz" para enviar, o la X "Cancelar grabación" para descartar.',
        ],
      },
      {
        title: 'Responder citando un mensaje',
        steps: [
          'Pasa el mouse sobre el mensaje (en el celular, tócalo) y toca la flecha "Responder este mensaje".',
          'Arriba de la caja aparece "Respondiendo a …". Escribe tu respuesta y envía.',
          'Para arrepentirte, toca la X "Cancelar respuesta".',
        ],
      },
      {
        title: 'Reenviar un mensaje que falló',
        steps: [
          'Los mensajes con problemas dicen "Error al enviar" en rojo. Pasa el mouse sobre el texto para ver el motivo.',
          'Si ya arreglaste la causa (por ejemplo, el token de Meta vencido), toca "Reenviar" junto al mensaje.',
          'Si el problema es que pasaron 24 horas, el sistema te abre las plantillas.',
        ],
        text: 'Solo se pueden reenviar mensajes de texto, botones, fotos y audios.',
      },
    ],
    faqs: [
      { q: 'No me deja grabar la nota de voz.', a: 'Permite el micrófono en tu navegador. Si tu navegador no graba audio, adjunta un archivo de audio con el clip.' },
      { q: '¿Qué hago con muchos "Error al enviar"?', a: 'Casi siempre es la conexión. Arréglala en Configuración › WhatsApp (guía "Arreglar, editar, desconectar o eliminar una conexión") y luego toca "Reenviar".' },
    ],
    links: [
      { label: 'Ir al Chat', route: 'chat' },
      { label: 'Revisar la conexión', route: 'settings-whatsapp' },
    ],
  },
  {
    slug: 'chat-pedido-desde-chat',
    module: 'WhatsApp y chat',
    title: 'Crear un pedido desde el chat (o armarlo con IA)',
    summary: 'Convierte la conversación en un pedido sin volver a escribir los productos.',
    icon: ShoppingBag,
    roles: ['OWNER', 'ADMIN', 'SELLER', 'CHAT_AGENT'],
    keywords: ['pedido desde el chat', 'crear pedido', 'armar pedido con ia', 'carrito del bot', 'vender por whatsapp', 'distribuidor'],
    sections: [
      {
        title: 'Crear el pedido',
        steps: [
          'Abre la conversación con el cliente. En el panel de la derecha (o con el ícono de persona en pantallas pequeñas) toca "Crear pedido desde el chat".',
          'Se abre "Nuevo pedido" con los productos del carrito del bot o los que el cliente nombró, y con el cliente ya puesto.',
          'Revisa productos, cantidades y datos. Ajusta lo que haga falta.',
          'Guarda el pedido desde esa pantalla, como cualquier pedido nuevo.',
        ],
        example: 'El cliente escribió "mándame 2 arroces y una panela". El pedido llega con 2 × arroz y 1 × panela para que confirmes el total, por ejemplo $10.100.',
      },
      {
        title: 'Armar el pedido con IA',
        text: 'El botón "Armar pedido con IA" lee la conversación y propone productos y cantidades. Está en el plan Distribuidor: en otros planes te muestra la invitación a subir de plan. Siempre revisas antes de guardar.',
      },
      {
        title: 'Si el cliente aún no existe',
        text: 'El panel dice "Este contacto aún no está vinculado a un cliente. Se vincula al crear su primer pedido." Se pasa el nombre y el celular al pedido para que lo vincules.',
      },
    ],
    faqs: [
      { q: '¿Se crea el pedido solo?', a: 'No. Solo se arma el borrador en "Nuevo pedido". Tú lo revisas y lo guardas.' },
      { q: '¿Por qué "Armar pedido con IA" me pide subir de plan?', a: 'La IA es del plan Distribuidor. "Crear pedido desde el chat" funciona sin IA.' },
    ],
    links: [
      { label: 'Ir al Chat', route: 'chat' },
      { label: 'Ver pedidos', route: 'orders' },
    ],
  },
  {
    slug: 'chat-metricas',
    module: 'WhatsApp y chat',
    paths: ['/chat/metricas'],
    title: 'Leer las métricas del Chat Center',
    summary: 'Mira qué tan rápido respondes, cuánto resuelve el bot y cuánto vendes por el chat.',
    icon: BarChart3,
    roles: ['OWNER', 'ADMIN', 'CHAT_AGENT'],
    keywords: ['metricas', 'tiempo de respuesta', 'primera respuesta', 'sla', 'resueltas por el bot', 'ventas desde el chat', 'conversaciones por canal'],
    sections: [
      {
        title: 'Abrirlas y elegir el periodo',
        steps: [
          'En Chat toca el ícono de barras "Métricas" arriba de la bandeja.',
          'Arriba a la derecha elige "Últimos 7 días", "Últimos 30 días" o "Últimos 90 días".',
        ],
        text: 'Solo las ven el propietario, el administrador y el agente de chat.',
      },
      {
        title: 'Qué significa cada número',
        steps: [
          '"Primera respuesta promedio": minutos que tardas en contestar por primera vez. Entre menos, mejor.',
          '"Resueltas por el bot" y "Resueltas por agentes": cuántas conversaciones cerró el asistente y cuántas tu equipo.',
          '"Ventas desde el chat": pesos y número de pedidos que salieron de conversaciones.',
          '"Conversaciones por canal": qué número o canal recibe más mensajes.',
        ],
        example: 'Si "Ventas desde el chat" dice $350.000 con 7 pedidos, vendiste en promedio $50.000 por pedido.',
      },
    ],
    faqs: [{ q: '¿Por qué mi tiempo de respuesta es alto?', a: 'Mira en la bandeja los chats con la insignia "Por vencer" o "SLA vencido" y contéstalos primero. Asignar chats al equipo también ayuda.' }],
    links: [
      { label: 'Métricas del chat', route: 'chat-metrics' },
      { label: 'Ir al Chat', route: 'chat' },
    ],
  },
  {
    slug: 'asistente-horario-tono-mensajes',
    module: 'WhatsApp y chat',
    title: 'Configurar el nombre, tono, horario y mensajes del bot',
    summary: 'Dale nombre, elige si trata de tú o de usted, define cuándo responde y personaliza sus mensajes.',
    icon: Bot,
    roles: ['OWNER', 'ADMIN'],
    feature: 'bot',
    keywords: ['asistente', 'bot', 'nombre del bot', 'tono', 'tu', 'usted', 'horario', 'saludo', 'fuera de horario', 'confirmacion de pedido', 'palabras para hablar con persona', 'apagar bot', 'asesor', 'humano', 'ia'],
    sections: [
      {
        title: 'Antes de empezar',
        text: 'El Asistente es del plan Emprendedor en adelante. Solo el propietario y el administrador pueden cambiar la configuración; los demás la ven pero no pueden editarla. El asistente básico no usa IA y no cobra por mensaje.',
      },
      {
        title: 'Ajustes generales',
        steps: [
          'Entra a Asistente y abre la pestaña "Configuración".',
          'En "General", deja prendido "Asistente activo" para que responda en WhatsApp y chat web. Apágalo si quieres pausarlo.',
          'Escribe el "Nombre del asistente" (de 2 a 30 letras).',
          'Elige el "Tono": "Cercano (tú)" o "Formal (usted)".',
          'Si quieres que solo responda en ciertas horas, prende "Horario propio del asistente" y pon "Desde" y "Hasta". Apagado, responde siempre y, fuera del horario de la sede, avisa que está cerrado.',
          'En "Palabras para pasar a un humano" agrega palabras extra (por ejemplo reclamo, garantía) y presiona Enter. Cuando el cliente las escribe, el chat pasa a una persona. Palabras como "asesor" o "humano" ya funcionan.',
        ],
      },
      {
        title: 'Personalizar los mensajes',
        steps: [
          'En la tarjeta "Mensajes" llena "Saludo", "Fuera de horario" y "Confirmación de pedido" (hasta 500 letras cada uno).',
          'Toca {nombre}, {total} o {pedido} para insertar esa variable donde está el cursor. Se cambian por los datos reales.',
          'Toca "Guardar configuración". Verás "Asistente actualizado".',
        ],
        example: 'Confirmación: "¡Listo {nombre}! Tu pedido #{pedido} por {total} quedó registrado." Al cliente le llega: "¡Listo Laura! Tu pedido #1024 por $35.000 quedó registrado."',
      },
      {
        title: 'IA avanzada (opcional)',
        text: 'Si tu plan incluye IA (Distribuidor), puedes prender "Usar IA cuando el asistente básico no entienda". Gasta créditos de IA. En otros planes verás el candado y la invitación a subir de plan.',
      },
    ],
    faqs: [
      { q: 'El bot no responde, ¿qué reviso?', a: 'Mira en Configuración que "Asistente activo" esté prendido y, si usas horario propio, que la hora actual esté dentro. En el Simulador, un aviso dice si está apagado.' },
      { q: '¿Cómo pasa el cliente a hablar conmigo?', a: 'Escribiendo "asesor", "humano" u otra de las palabras que agregaste. También puedes tocar "Tomar control" en el Chat.' },
    ],
    links: [
      { label: 'Ir al Asistente', route: 'assistant' },
      { label: 'Ir al Chat', route: 'chat' },
    ],
  },
  {
    slug: 'asistente-preguntas-frecuentes-simulador',
    module: 'WhatsApp y chat',
    title: 'Enseñarle preguntas frecuentes al bot y probarlo',
    summary: 'Agrega preguntas con sus respuestas, sinónimos de tus productos y prueba como si fueras un cliente.',
    icon: MessageCircleQuestion,
    roles: ['OWNER', 'ADMIN', 'CHAT_AGENT'],
    feature: 'bot',
    keywords: ['preguntas frecuentes', 'faq', 'simulador', 'probar bot', 'sinonimos', 'variantes', 'respuestas automaticas', 'domicilio', 'horario'],
    sections: [
      {
        title: 'Agregar una pregunta frecuente',
        steps: [
          'Entra a Asistente › pestaña "Preguntas frecuentes".',
          'Toca "Nueva pregunta".',
          'Escribe la "Pregunta" (ej.: ¿Hacen domicilios?).',
          'En "Otras formas de preguntarlo" agrega variantes y presiona Enter en cada una (ej.: mandan a domicilio, envían a casa).',
          'Escribe la "Respuesta" y deja "Activa" prendido.',
          'Toca "Guardar". Verás "Pregunta guardada".',
        ],
        tip: 'Con el lápiz editas y con la basura eliminas (te pide confirmar). Si desactivas "Activa", la pregunta queda guardada pero el bot no la usa.',
        example: 'Pregunta: "¿Hacen domicilios?". Respuesta: "Sí, en el barrio y alrededores. El domicilio cuesta $5.000 y llega en 1 hora."',
      },
      {
        title: 'Enseñarle cómo llamas a tus productos (Sinónimos)',
        steps: [
          'Abre la pestaña "Sinónimos". Solo propietario y administrador pueden agregarlos.',
          'En "Término" escribe la palabra principal (ej.: buzo).',
          'En el segundo campo agrega las otras palabras (saco, hoodie, chaqueta) con Enter.',
          'Toca "Agregar". Para quitar uno, usa la basura.',
        ],
      },
      {
        title: 'Probar como si fueras el cliente',
        steps: [
          'Abre la pestaña "Simulador". Es la que se abre primero.',
          'Elige el canal "WhatsApp" o "Chat web".',
          'Escribe como un cliente en "Escribe un mensaje como cliente…" o toca una sugerencia ("Hola", "Quiero ver el catálogo"…). También puedes tocar los botones que ponga el bot.',
          'A la derecha ves el "Estado de la conversación" y el "Carrito".',
          'Toca el ícono "Reiniciar conversación" para empezar de cero.',
        ],
        tip: 'El simulador usa tus productos y precios reales, pero no envía nada a clientes.',
      },
    ],
    faqs: [
      { q: 'El simulador dice que el asistente no respondió.', a: 'Puede estar apagado o fuera de horario. Revisa la pestaña "Configuración".' },
      { q: '¿El bot cobra por responder estas preguntas?', a: 'No. El asistente básico, sin IA, cuesta $0 por mensaje.' },
    ],
    links: [
      { label: 'Ir al Asistente', route: 'assistant' },
      { label: 'Ir al Chat', route: 'chat' },
    ],
  },
  {
    slug: 'campanas-crear-audiencia',
    module: 'WhatsApp y chat',
    title: 'Crear una campaña y elegir la audiencia',
    summary: 'Escoge la plantilla, filtra a quién le llega y mira cuántos destinatarios hay.',
    icon: Users,
    roles: ['OWNER', 'ADMIN'],
    feature: 'campaigns',
    paths: ['/campanas/nueva'],
    keywords: ['campaña', 'crear campaña', 'audiencia', 'segmento', 'destinatarios', 'etiquetas', 'ultima compra', 'marketing', 'opt-in', 'autorizacion', 'plantilla de marketing', 'masivo'],
    sections: [
      {
        title: 'Lo que necesitas',
        text: 'Plan con campañas (Pro y Distribuidor), un número conectado con la API oficial de Meta y una plantilla de marketing "Aprobada". Si falta algo, la pantalla avisa con "Necesitas WhatsApp Cloud API" o con el enlace para crear la plantilla. Solo el propietario y el administrador crean campañas.',
      },
      {
        title: 'Paso 1: Mensaje',
        steps: [
          'Entra a Campañas y toca "Nueva campaña".',
          'Elige el "Número de WhatsApp" y la "Plantilla de marketing".',
          'Completa las "Variables" de la plantilla. Toca {nombre} para usar el primer nombre de cada cliente.',
          'Revisa la "Vista previa del mensaje" a la derecha y ponle un "Nombre interno de la campaña" (mínimo 3 letras).',
          'Toca "Continuar".',
        ],
      },
      {
        title: 'Paso 2: Audiencia',
        steps: [
          'Filtra por "Etiquetas del cliente".',
          'Pon "Última compra hace al menos" y/o "máximo" en días.',
          'Elige uno o varios productos en "Compraron alguno de estos productos".',
          'Filtra por "Sede", "Zona de entrega" o "Lista de precios". En el plan Distribuidor también aparecen los "Días de visita (preventa)".',
          'A la derecha, en "Audiencia y costo", mira los "Destinatarios" y el "Costo estimado". Se actualizan al cambiar un filtro.',
          'Toca "Continuar".',
        ],
        text: 'Solo entran clientes con autorización de marketing vigente (Ley 1581). Si hay cero destinatarios, no te deja continuar.',
        example: 'Quieres escribirle a clientes que no compran hace 30 días o más: pon "Última compra hace al menos" 30.',
      },
    ],
    faqs: [
      { q: '¿Por qué no aparece mi cliente en la audiencia?', a: 'Porque no ha autorizado recibir promociones.' },
      { q: '¿Por qué no me salen plantillas?', a: 'Solo se listan plantillas de categoría Marketing que ya estén "Aprobadas". Crea una en Configuración › WhatsApp.' },
    ],
    links: [
      { label: 'Nueva campaña', route: 'campaign-new' },
      { label: 'Plantillas de WhatsApp', route: 'settings-whatsapp' },
    ],
  },
  {
    slug: 'campanas-programar-presupuesto',
    module: 'WhatsApp y chat',
    title: 'Programar una campaña con tope de presupuesto',
    summary: 'Fija cuánto estás dispuesto a gastar, elige la fecha y confirma el envío o guárdala como borrador.',
    icon: CalendarClock,
    roles: ['OWNER', 'ADMIN'],
    feature: 'campaigns',
    keywords: ['programar', 'tope', 'presupuesto', 'confirmar', 'enviar campaña', 'borrador', 'costo', 'enviar ahora', 'cancelar campaña', 'fecha y hora'],
    sections: [
      {
        title: 'Paso 3: Presupuesto y envío',
        steps: [
          'En "Tope de presupuesto" escribe el máximo en pesos que no quieres pasar. Es opcional pero recomendado.',
          'Si quieres, en "Producto destacado" escribe la dirección del producto en tu catálogo (por ejemplo camiseta-basica).',
          'Para enviarla después, marca "Programar el envío" y elige fecha y hora (hora de Colombia).',
          'Toca "Revisar y confirmar".',
        ],
        example: 'Si pones un tope de $50.000 y el costo estimado es $60.000, no te deja crearla: baja la audiencia o sube el tope.',
        tip: 'Los mensajes de marketing los cobra Meta a tu cuenta. El envío sale en lotes para cuidar la calidad de tu número.',
      },
      {
        title: 'Confirmar',
        steps: [
          'Se abre "Confirma el envío de la campaña" con los destinatarios y el costo estimado.',
          'Marca la casilla "Entiendo que este envío tiene un costo estimado…".',
          'Escribe ENVIAR en el recuadro.',
          'Toca "Enviar ahora" (o "Programar" si elegiste fecha).',
        ],
      },
      {
        title: 'Si todavía no estás seguro',
        text: 'En esa misma ventana toca "Guardar como borrador". La campaña queda en la lista como "Borrador". Para enviarla después, ábrela y toca "Confirmar envío". Si quieres frenarla, toca "Cancelar" mientras esté en borrador, programada o enviando: los mensajes pendientes no salen.',
      },
      {
        title: 'Si pasas el cupo del plan',
        text: 'En "Audiencia y costo" verás "Te quedan este mes" y un aviso "Superas el cupo mensual de tu plan." si la audiencia es muy grande.',
      },
    ],
    faqs: [
      { q: '¿Cuánto cuesta cada mensaje?', a: 'El costo por mensaje lo fija Meta; ves la "Tarifa por mensaje" y el costo estimado antes de confirmar.' },
      { q: '¿Puedo cancelar después de confirmar?', a: 'Sí, si aún no se envió todo: en la campaña toca "Cancelar" y los pendientes no saldrán. Lo que ya se envió no se puede deshacer.' },
    ],
    links: [
      { label: 'Nueva campaña', route: 'campaign-new' },
      { label: 'Ver campañas', route: 'campaigns' },
    ],
  },
  {
    slug: 'campanas-resultados',
    module: 'WhatsApp y chat',
    title: 'Ver los resultados de una campaña',
    summary: 'Revisa cuántos mensajes llegaron, cuántos respondieron y cuánto vendiste.',
    icon: Megaphone,
    roles: ['OWNER', 'ADMIN'],
    feature: 'campaigns',
    keywords: ['resultados', 'embudo', 'ventas atribuidas', 'entregados', 'leidos', 'respuestas', 'clics', 'fallidos', 'bajas', 'estado de campaña'],
    sections: [
      {
        title: 'Abrir los resultados',
        steps: [
          'Entra a Campañas. Cada campaña muestra su estado: "Borrador", "Programada", "Enviando", "Enviada" o "Cancelada".',
          'Toca la campaña para ver el detalle.',
          'Mientras está "Programada" o "Enviando", los números se actualizan solos. También puedes tocar el botón de actualizar.',
        ],
      },
      {
        title: 'Qué verás',
        steps: [
          '"Ventas atribuidas": pesos y pedidos de clientes que compraron después del mensaje, dentro de la ventana de días que indica la pantalla.',
          '"Respuestas" y "Clics".',
          '"Fallidos / bajas": mensajes que no se pudieron entregar y clientes que pidieron no recibir más.',
          '"Embudo de la campaña": destinatarios, enviados, entregados, leídos, respuestas y pedidos. Si quedan mensajes por salir, lo dice abajo.',
        ],
        example: 'Si enviaste a 200 clientes, 150 los leyeron, 20 respondieron y 5 compraron por $175.000, esa campaña te devolvió $175.000.',
      },
    ],
    faqs: [
      { q: '¿Por qué mis ventas atribuidas están en cero?', a: 'Se cuentan los pedidos de quienes recibieron el mensaje dentro de los días de la ventana de atribución. Espera unos días y vuelve a mirar.' },
      { q: 'Respondieron a la campaña, ¿dónde los atiendo?', a: 'En el Chat. Sus respuestas llegan como cualquier conversación.' },
    ],
    links: [
      { label: 'Ver campañas', route: 'campaigns' },
      { label: 'Ir al Chat', route: 'chat' },
    ],
  },
  {
    slug: 'chat-notificaciones',
    module: 'WhatsApp y chat',
    title: 'Activar los avisos de mensajes nuevos',
    summary: 'Recibe una notificación y un sonido cuando un cliente te escribe y no estás mirando el Chat.',
    icon: Bell,
    roles: ['OWNER', 'ADMIN', 'SELLER', 'CHAT_AGENT'],
    keywords: ['notificaciones', 'avisos', 'campana', 'sonido', 'mensaje nuevo', 'permiso del navegador', 'en vivo'],
    sections: [
      {
        title: 'Activarlos',
        steps: [
          'En Chat, arriba de la bandeja, toca la campana "Activar notificaciones".',
          'Cuando el navegador pregunte, toca "Permitir".',
          'La campana cambia a "Notificaciones activas".',
        ],
        text: 'Cuando entra un mensaje y tienes otra pestaña o ventana abierta, suena un aviso corto y sale "Nuevo mensaje de …". Si tocas el aviso, te lleva a esa conversación.',
      },
      {
        title: 'Si no funcionan',
        text: 'Si negaste el permiso, verás "No se activaron las notificaciones": permítelas desde la configuración del navegador. Mira también que al lado del título "Chat Center" diga "En vivo". Si dice "Sin conexión en vivo", revisa tu internet.',
      },
    ],
    faqs: [{ q: '¿Me avisa con el panel cerrado?', a: 'No. Solo avisa mientras VendeYa esté abierto en alguna pestaña del navegador.' }],
    links: [{ label: 'Ir al Chat', route: 'chat' }],
  },
];
