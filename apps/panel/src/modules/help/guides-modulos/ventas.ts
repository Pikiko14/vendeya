import {
  CopyPlus,
  CreditCard,
  FileCheck2,
  FilePlus2,
  Files,
  Filter,
  Home,
  KeyRound,
  LogIn,
  MailCheck,
  PackagePlus,
  Repeat,
  Send,
  ShieldCheck,
  Truck,
  UserCog,
  UserPlus,
  Undo2,
  Rocket,
  Handshake,
} from 'lucide-vue-next';
import type { Guide } from '../search';

/** Guías por tarea de los módulos "Empezar" y "Ventas y clientes". Todo está verificado contra las pantallas del panel. */
export const VENTAS_GUIDES: Guide[] = [
  // ───────────────────────── EMPEZAR ─────────────────────────
  {
    slug: 'empezar-crear-cuenta-entrar',
    module: 'Empezar',
    title: 'Crear tu cuenta y entrar al panel',
    summary: 'Registra tu negocio en un minuto y aprende a iniciar sesión, también con el código de dos pasos.',
    icon: LogIn,
    keywords: ['registro', 'registrarme', 'crear cuenta', 'iniciar sesion', 'login', 'entrar', 'ingresar', 'contrasena', 'dos pasos', 'codigo', 'mfa', 'autenticacion', 'terminos'],
    sections: [
      {
        title: 'Crear tu cuenta',
        steps: [
          'En la pantalla de entrada toca "Crea tu tienda gratis" (te lleva a "Crea tu tienda").',
          'Escribe "Tu nombre", tu "Correo electrónico" y una "Contraseña" de mínimo 10 caracteres, con letras y números.',
          'Escribe el "Nombre del negocio" y elige el "Tipo de negocio" de la lista.',
          'Si quieres, escribe tu "Celular" (es opcional).',
          'Marca la casilla "Acepto los Términos y Política de tratamiento de datos (Ley 1581 de 2012)". Si tocas el texto azul puedes leerlos antes.',
          'Toca "Crear mi tienda". Después te lleva al asistente de bienvenida.',
        ],
        tip: 'Sin marcar la casilla de términos no te deja crear la cuenta.',
      },
      {
        title: 'Entrar cuando ya tienes cuenta',
        steps: [
          'En "Inicia sesión" escribe tu "Correo electrónico" y tu "Contraseña".',
          'Toca "Entrar".',
          'Si tienes activada la verificación en dos pasos, te pide el código de 6 dígitos de tu aplicación de autenticación. Escríbelo y toca "Verificar". Si te equivocaste de cuenta, toca "Volver".',
        ],
        text: 'Si fallas la contraseña varias veces, la cuenta se bloquea un rato por seguridad y te lo avisamos en pantalla. Espera un momento o toca "Recuperar contraseña".',
      },
    ],
    faqs: [
      { q: '¿Cuánta gente puede usar mi cuenta?', a: 'Tú entras como propietario. Para que otras personas entren, invítalas en Configuración › Equipo (mira la guía "Aceptar una invitación al equipo").' },
      { q: '¿Qué hago si olvidé mi contraseña?', a: 'Toca "¿La olvidaste?" debajo del campo de contraseña. Mira la guía "Recuperar tu contraseña".' },
    ],
    links: [{ label: 'Ir a Inicio', route: 'dashboard' }],
  },
  {
    slug: 'empezar-recuperar-contrasena',
    module: 'Empezar',
    title: 'Recuperar tu contraseña',
    summary: 'Pide un enlace por correo y crea una contraseña nueva si no recuerdas la tuya.',
    icon: KeyRound,
    keywords: ['olvide contrasena', 'olvidaste', 'recuperar', 'restablecer', 'clave', 'password', 'no puedo entrar', 'cuenta bloqueada', 'enlace'],
    sections: [
      {
        title: 'Pedir el enlace',
        steps: [
          'En "Inicia sesión" toca "¿La olvidaste?" o "Recuperar contraseña".',
          'En "¿Olvidaste tu contraseña?" escribe tu "Correo electrónico".',
          'Toca "Enviar enlace". Verás el aviso "Revisa tu correo".',
        ],
        tip: 'Si no llega, mira en la carpeta de spam o correo no deseado. El enlace vence pronto y sirve una sola vez.',
      },
      {
        title: 'Crear la contraseña nueva',
        steps: [
          'Abre el correo y toca el enlace. Se abre "Crea una nueva contraseña".',
          'Escribe la "Nueva contraseña" (mínimo 10 caracteres, con letras y números) y repítela en "Confirmar contraseña".',
          'Toca "Guardar contraseña". Cuando veas "Contraseña actualizada", toca "Iniciar sesión".',
        ],
        text: 'Por seguridad cerramos tus otras sesiones abiertas (por ejemplo, la del otro computador o celular).',
      },
    ],
    faqs: [
      { q: 'Me sale "Enlace inválido".', a: 'El enlace ya se usó o venció. Toca "Solicitar enlace" y pide uno nuevo.' },
      { q: 'Mi cuenta dice "bloqueada temporalmente".', a: 'Pasa cuando se falla la contraseña varias veces. Espera un rato o recupérala con el enlace por correo.' },
    ],
    links: [{ label: 'Ir a Inicio', route: 'dashboard' }],
  },
  {
    slug: 'empezar-aceptar-invitacion',
    module: 'Empezar',
    title: 'Aceptar una invitación al equipo',
    summary: 'Si tu jefe te invitó a su negocio, así te unes con el enlace que te llegó al correo.',
    icon: UserPlus,
    keywords: ['invitacion', 'invitado', 'unirme', 'equipo', 'empleado', 'vendedor', 'enlace de invitacion', 'ya tengo cuenta'],
    sections: [
      {
        title: 'Unirte al equipo',
        steps: [
          'Abre el correo de invitación y toca el enlace. Verás "Únete al equipo".',
          'Si es tu primera vez en VendeYa, escribe "Tu nombre" y crea una contraseña (mínimo 10 caracteres, con letras y números).',
          'Si ya tienes cuenta en VendeYa, activa el interruptor "Ya tengo una cuenta en VendeYa" y escribe la contraseña de tu cuenta actual.',
          'Toca "Aceptar invitación". Entras directo al panel del negocio.',
        ],
        tip: 'Lo que ves en el panel depende del rol que te dieron (vendedor, bodeguero, contador, etc.).',
      },
      {
        title: 'Si eres quien invita',
        text: 'El propietario o administrador invita en Configuración › Equipo, con el botón "Invitar a alguien". La invitación vence en 7 días, y para invitar primero debes verificar tu correo.',
      },
    ],
    faqs: [
      { q: 'Me sale "Invitación inválida".', a: 'El enlace está incompleto, ya se usó o venció. Pídele a tu administrador que te envíe una invitación nueva.' },
    ],
    links: [{ label: 'Ir a Inicio', route: 'dashboard' }, { label: 'Equipo (administradores)', route: 'settings-team' }],
  },
  {
    slug: 'empezar-verificar-correo',
    module: 'Empezar',
    title: 'Verificar tu correo',
    summary: 'Confirma tu correo para poder invitar a tu equipo y usar todas las funciones de la cuenta.',
    icon: MailCheck,
    keywords: ['verificar correo', 'confirmar correo', 'email', 'reenviar correo', 'banner amarillo', 'no me llego el correo'],
    sections: [
      {
        title: 'Cómo verificarlo',
        steps: [
          'Si tu correo no está verificado, ves una franja arriba que dice "Verifica tu correo".',
          'Toca "Reenviar correo" si no te llegó.',
          'Abre el correo y toca el enlace. Verás "¡Correo verificado!". Toca "Ir al panel".',
        ],
        text: 'Mientras no lo verifiques, algunas acciones (como invitar a tu equipo) no te dejan avanzar.',
      },
    ],
    faqs: [
      { q: 'Me sale "No pudimos verificar tu correo".', a: 'El enlace venció o ya se usó. Entra al panel y toca "Reenviar correo" en la franja de arriba.' },
    ],
    links: [{ label: 'Ir a Inicio', route: 'dashboard' }],
  },
  {
    slug: 'empezar-asistente-5-pasos',
    module: 'Empezar',
    title: 'Completar el asistente de bienvenida paso a paso',
    summary: 'Qué pide cada uno de los 5 pasos, qué puedes saltarte y cómo retomarlo si lo dejas a medias.',
    icon: Rocket,
    roles: ['OWNER', 'ADMIN'],
    keywords: ['bienvenida', 'asistente', 'onboarding', 'configurar negocio', 'logo', 'colores', 'sede', 'horario', 'metodos de pago', 'whatsapp', 'nit', 'cedula', 'lo hare despues'],
    sections: [
      {
        title: 'Cómo funciona',
        text: 'Se abre solo la primera vez que entras. Arriba ves la barra de avance. Cada paso se guarda al tocar "Continuar", así que puedes salir con "Salir" y retomarlo después donde quedaste. En los pasos 2 a 5 hay un botón "Atrás".',
      },
      {
        title: 'Paso 1 · Tu negocio',
        steps: [
          'Revisa el "Nombre del negocio".',
          'En "Documento" elige NIT o Cédula y escribe el número. Es opcional por ahora, pero lo necesitas para facturar.',
          'Elige el "Tipo de negocio" y toca "Continuar".',
        ],
        example: 'Un NIT se escribe como 900.123.456-7 y una cédula como 1.020.304.050.',
      },
      {
        title: 'Paso 2 · Marca',
        steps: [
          'Toca una de las "Combinaciones sugeridas" o elige tú el "Color principal" y el "Color de acento".',
          'Si quieres, toca "Subir logo" (PNG, JPG o WebP hasta 5 MB). Es opcional.',
          'Mira la vista previa del catálogo y toca "Continuar".',
        ],
      },
      {
        title: 'Paso 3 · Tu primera sede',
        text: 'Ya creamos tu "Sede principal". Completa la dirección y el "Horario de atención" (hora de Colombia). Si una franja tiene la hora de cierre antes de la de apertura, te avisamos que revises el horario. Los festivos se manejan después en Configuración › Sedes.',
      },
      {
        title: 'Paso 4 · Pagos',
        text: 'En "¿Cómo te pagan tus clientes?" activa los métodos que aceptas. Los datos de tu cuenta se le muestran al comprador al confirmar su pedido.',
      },
      {
        title: 'Paso 5 · WhatsApp',
        steps: [
          'Escribe el "Número de WhatsApp del negocio". Se usa para el botón de WhatsApp de tu catálogo.',
          'Lee "Formas de conectar según tu plan": Link de WhatsApp (plan Gratis), Conexión por QR (Emprendedor) o WhatsApp Cloud API oficial. Se marca la que incluye tu plan.',
          'Toca "Guardar y terminar" o, si prefieres, "Lo haré después".',
        ],
        text: 'Al terminar ves "¡Tu tienda está lista!" y entras a Inicio.',
      },
    ],
    faqs: [
      { q: '¿Puedo cambiar todo esto después?', a: 'Sí. Todo lo del asistente se puede editar luego en Configuración y en Tienda.' },
      { q: '¿Quién ve el asistente?', a: 'Solo el propietario y los administradores.' },
    ],
    links: [{ label: 'Ir al asistente', route: 'onboarding' }, { label: 'Ir a Inicio', route: 'dashboard' }],
  },
  {
    slug: 'empezar-pantalla-inicio',
    module: 'Empezar',
    title: 'Entender tu pantalla de Inicio',
    summary: 'Qué significa cada número y cada tarea de la pantalla de Inicio.',
    icon: Home,
    keywords: ['inicio', 'dashboard', 'tablero', 'resumen', 'ventas de hoy', 'pendientes', 'stock bajo', 'deja lista tu tienda', 'tareas', 'tu negocio', 'plan', 'grafico'],
    sections: [
      {
        title: 'Los cinco números de arriba',
        text: 'Cada tarjeta es un botón: al tocarla vas a la pantalla donde se ve en detalle. Los ven propietario, administrador, vendedor, contador y solo lectura.',
        steps: [
          'Ventas de hoy: cuánto vendiste hoy, con cuántos pedidos confirmados (te lleva a Reportes).',
          'Pedidos de hoy: cuántos pedidos entraron hoy (te lleva a Pedidos).',
          'Pendientes: pedidos "por confirmar".',
          'Chats con agente: conversaciones abiertas que esperan a una persona.',
          'Stock bajo: productos que se están acabando (te lleva a las alertas de Inventario).',
        ],
        example: 'Si hoy vendiste dos pedidos de $53.000 y uno de $35.000, "Ventas de hoy" muestra $141.000.',
      },
      {
        title: 'Gráfico de los últimos 7 días',
        text: 'Barras con lo que vendiste cada día de la última semana. El botón "Ver reportes" abre el detalle.',
      },
      {
        title: '"Deja lista tu tienda" (propietario y administrador)',
        text: 'Una lista con barra de avance. Lo que ya está hecho se tacha; lo que falta tiene un botón.',
        steps: [
          'Completa la dirección de tu sede (botón "Editar sede").',
          'Crea tus zonas de entrega (botón "Crear zona").',
          'Configura cómo te pagan (botón "Configurar pagos").',
          'Invita a tu equipo (botón "Invitar").',
          'Activa la verificación en dos pasos (botón "Activar").',
        ],
      },
      {
        title: 'Tarjeta "Tu negocio" y avisos',
        text: 'Muestra cuántas sedes, zonas de entrega y personas de equipo tienes (y el límite de tu plan), y la dirección de tu catálogo. Arriba a la derecha ves tu plan. Si tu facturación electrónica tiene una resolución por vencerse o agotarse, sale un aviso con el enlace "Ver resoluciones".',
      },
    ],
    faqs: [
      { q: 'No veo los números de ventas.', a: 'Esas tarjetas solo las ven propietario, administrador, vendedor, contador y solo lectura. Otros roles ven una Inicio más sencilla. El cajero va directo al punto de venta.' },
      { q: '¿Qué es el cuadro oscuro de "Vende más con inteligencia artificial"?', a: 'Aparece si tu plan no es Distribuidor. Toca "Conocer el plan Distribuidor" para ver qué incluye.' },
    ],
    links: [{ label: 'Ir a Inicio', route: 'dashboard' }, { label: 'Ver reportes', route: 'reports' }],
  },

  // ───────────────────────── VENTAS Y CLIENTES ─────────────────────────
  {
    slug: 'pedido-crear-a-mano',
    module: 'Ventas y clientes',
    title: 'Crear un pedido a mano (mostrador, chat o preventa)',
    summary: 'Arma un pedido paso a paso: productos, cliente, entrega, canal y forma de pago.',
    icon: PackagePlus,
    roles: ['OWNER', 'ADMIN', 'SELLER', 'CHAT_AGENT'],
    paths: ['/pedidos/nuevo'],
    keywords: ['nuevo pedido', 'crear pedido', 'venta de mostrador', 'pedido manual', 'preventa', 'descontar inventario', 'domicilio', 'recoge en tienda', 'programar'],
    sections: [
      {
        title: 'Armar el pedido',
        steps: [
          'En Pedidos toca "Nuevo pedido" (también desde la ficha de un cliente, con su botón "Nuevo pedido").',
          'En "Productos" busca por nombre o SKU, o escanea el código de barras. Cada producto que eliges se suma a la lista.',
          'Ajusta la cantidad con los botones − y +, cambia la unidad de venta si el producto tiene varias, o quítalo con el tacho.',
          'En "Cliente" busca por nombre o celular, o toca "Cliente nuevo" y escribe "Nombre" y "Celular". En una venta de mostrador el cliente es opcional.',
          'En "Entrega" elige "Recoge en tienda" (y la sede) o "Domicilio" (y escribe "Dirección", "Barrio" y "Zona de entrega"). Si quieres, usa "Programar para".',
          'A la derecha, en "Resumen", elige el "Canal" (Mostrador, Chat, WhatsApp o Preventa), el "Método de pago" y escribe "Notas" si hace falta.',
          'Revisa el total y toca "Crear pedido".',
        ],
        example: '2 gaseosas de $3.500 + 1 pan de $4.000 = $11.000. Con domicilio de $5.000, el pedido queda en $16.000. Los totales los calcula VendeYa con tus precios de hoy.',
      },
      {
        title: 'Venta de mostrador: descontar inventario',
        text: 'Si el canal es "Mostrador" aparece la casilla "Confirmar y descontar inventario ya (venta de mostrador)", que viene marcada. Así el pedido queda confirmado y el stock baja de una vez. Desmárcala si prefieres confirmarlo luego.',
      },
      {
        title: 'Avisos que puede mostrar',
        text: 'Si un producto no alcanza en inventario, te lo marcamos en rojo en su línea y en un aviso del resumen. Si el pedido lo armaste desde un chat o con IA, verás un cuadro "Pedido armado…" o "Borrador generado por IA": revisa productos, cantidades, cliente y entrega antes de crearlo.',
        tip: 'Si usas el cliente, su lista de precios (por ejemplo "Mayoristas") se aplica sola.',
      },
    ],
    faqs: [
      { q: '¿Quién puede crear pedidos?', a: 'Propietario, administrador, vendedor y agente de chat.' },
      { q: 'Me dice "Elige o crea el cliente".', a: 'Solo en canales distintos a Mostrador el cliente es obligatorio. Búscalo o toca "Cliente nuevo".' },
      { q: '¿Y si el cliente es nuevo y no tengo su autorización de datos?', a: 'Al crear un cliente nuevo registramos que autorizó el tratamiento de sus datos para gestionar el pedido (Ley 1581).' },
    ],
    links: [{ label: 'Crear pedido', route: 'order-new' }, { label: 'Ir a Pedidos', route: 'orders' }],
  },
  {
    slug: 'pedido-buscar-filtrar',
    module: 'Ventas y clientes',
    title: 'Buscar y filtrar tus pedidos',
    summary: 'Encuentra un pedido por número, cliente, estado, canal, sede o fechas.',
    icon: Filter,
    keywords: ['buscar pedido', 'filtrar', 'filtros', 'estado', 'canal', 'sede', 'fecha', 'desde', 'hasta', 'lista de pedidos', 'pendientes', 'nuevo pedido aviso', 'exportar'],
    sections: [
      {
        title: 'Filtros rápidos',
        text: 'Arriba de la lista hay botones redondos: Todos, Pendientes, Confirmados, En preparación, Listos y Enviados. Toca uno para ver solo esos pedidos; toca "Todos" para volver a ver todo.',
      },
      {
        title: 'Búsqueda y filtros completos',
        steps: [
          'En la caja de búsqueda escribe el N.º de pedido, el nombre del cliente o su celular.',
          'Con la lista "Estado" ves, por ejemplo, solo los Cancelados o Devueltos (los botones rápidos no los traen).',
          'Con "Canal" filtras por Catálogo, WhatsApp, Preventa, Mostrador o Chat.',
          'Con "Sede" ves los pedidos de una sola sede.',
          'Con "Desde" y "Hasta" eliges un rango de fechas (hora de Colombia).',
        ],
        example: 'Para ver lo que se vendió por WhatsApp esta semana: Canal = WhatsApp, Desde = el lunes, Hasta = hoy.',
      },
      {
        title: 'Pedidos nuevos en tiempo real',
        text: 'La lista se actualiza sola. Cuando llega un pedido nuevo te sale el aviso "Nuevo pedido por …" y aparece arriba. Toca cualquier fila para abrir el pedido.',
      },
    ],
    faqs: [
      { q: '¿Puedo exportar los pedidos a Excel?', a: 'La lista de pedidos no tiene botón de exportar. Para ver cifras y descargarlas usa Reportes.' },
      { q: 'Veo la columna "Factura" y casillas de selección.', a: 'Aparecen si tu plan incluye facturación electrónica. Mira la guía "Facturar varios pedidos a la vez".' },
    ],
    links: [{ label: 'Ir a Pedidos', route: 'orders' }, { label: 'Ver reportes', route: 'reports' }],
  },
  {
    slug: 'pedido-cambiar-estado',
    module: 'Ventas y clientes',
    title: 'Pasar un pedido de estado (confirmar, preparar, despachar, entregar)',
    summary: 'Qué significa cada estado y qué botón tocar para avanzar el pedido.',
    icon: Truck,
    roles: ['OWNER', 'ADMIN', 'SELLER', 'CHAT_AGENT', 'WAREHOUSE'],
    keywords: ['estado del pedido', 'confirmar pedido', 'preparacion', 'listo', 'despachar', 'entregado', 'siguiente paso', 'reserva', 'historial', 'domiciliario'],
    sections: [
      {
        title: 'Los estados',
        text: 'Pendiente → Confirmado → En preparación → Listo → Enviado → Entregado. Cancelado y Devuelto son estados finales.',
      },
      {
        title: 'Cambiar el estado',
        steps: [
          'Abre el pedido desde la lista de Pedidos.',
          'En el bloque "Siguiente paso" verás solo los botones que se pueden usar ahora: "Confirmar pedido", "Empezar preparación", "Marcar listo", "Despachar" o "Marcar entregado".',
          'Toca el que corresponda. Arriba a la derecha el estado cambia y en "Historial" queda la fecha y hora.',
        ],
        tip: 'Puedes saltarte pasos: desde Confirmado puedes ir directo a "Marcar listo" o "Despachar", y desde Listo a "Marcar entregado".',
      },
      {
        title: 'Reserva de productos',
        text: 'Mientras el pedido está Pendiente te mostramos "Productos reservados hasta …". Si no lo confirmas a tiempo, la reserva se libera sola para que otro cliente pueda comprar esas unidades.',
      },
      {
        title: 'Quién puede hacerlo',
        text: 'Propietario, administrador, vendedor, agente de chat y bodeguero ven el bloque "Siguiente paso". Los demás roles solo consultan.',
      },
    ],
    faqs: [
      { q: 'No me aparece ningún botón.', a: 'Si el pedido está Entregado, Cancelado o Devuelto, ya no cambia de estado (Entregado solo permite registrar una devolución). También puede ser que tu rol solo pueda consultar.' },
      { q: '¿El cliente se entera de los cambios?', a: 'El estado queda registrado en el pedido. Para avisarle, usa el botón "WhatsApp" de la tarjeta "Cliente".' },
    ],
    links: [{ label: 'Ir a Pedidos', route: 'orders' }],
  },
  {
    slug: 'pedido-cancelar-devolucion',
    module: 'Ventas y clientes',
    title: 'Cancelar un pedido o registrar una devolución',
    summary: 'Cuándo usar cada opción, qué pasa con el inventario y por qué pedimos el motivo.',
    icon: Undo2,
    roles: ['OWNER', 'ADMIN', 'SELLER', 'CHAT_AGENT', 'WAREHOUSE'],
    keywords: ['cancelar pedido', 'devolucion', 'devolver', 'anular pedido', 'motivo', 'reingresar stock', 'cliente no recibio'],
    sections: [
      {
        title: 'Cancelar un pedido',
        text: 'Úsalo cuando el pedido no se va a entregar (el cliente se arrepintió, no hay producto). Se puede antes de despachar: estados Pendiente, Confirmado, En preparación o Listo.',
        steps: [
          'Abre el pedido y, en "Siguiente paso", toca "Cancelar".',
          'En la ventana "Cancelar pedido" puedes escribir el "Motivo" (opcional, hasta 300 letras).',
          'Toca el botón rojo "Cancelar pedido". Para arrepentirte toca "Volver".',
        ],
      },
      {
        title: 'Registrar una devolución',
        text: 'Úsalo cuando el pedido ya salió o ya se entregó y el cliente lo devuelve. Solo está disponible desde Enviado o Entregado.',
        steps: [
          'Abre el pedido y toca "Registrar devolución".',
          'Escribe el "Motivo" (opcional) y toca "Registrar devolución".',
        ],
      },
      {
        title: 'Qué pasa con el inventario',
        text: 'Al cancelar liberamos las reservas o reingresamos el stock que ya se había descontado. Al registrar una devolución reingresamos los productos al inventario.',
        example: 'Pedido de $53.000 ya entregado y el cliente devuelve todo: registras la devolución y las unidades vuelven a tu stock.',
      },
    ],
    faqs: [
      { q: '¿Puedo deshacerlo?', a: 'No. Un pedido Cancelado o Devuelto ya no cambia de estado. Si fue un error, crea un pedido nuevo (puedes usar el botón "Repetir" del pedido).' },
      { q: '¿Se devuelve el dinero solo?', a: 'No. VendeYa registra el estado y el inventario; el reembolso del dinero lo haces tú con tu cliente.' },
    ],
    links: [{ label: 'Ir a Pedidos', route: 'orders' }],
  },
  {
    slug: 'pedido-registrar-pago-recibo',
    module: 'Ventas y clientes',
    title: 'Registrar el pago de un pedido y dar el recibo',
    summary: 'Anota un pago con su comprobante, confírmalo o recházalo y descarga el recibo en PDF.',
    icon: CreditCard,
    roles: ['OWNER', 'ADMIN', 'SELLER', 'CHAT_AGENT'],
    keywords: ['registrar pago', 'pago', 'abono', 'comprobante', 'nequi', 'daviplata', 'transferencia', 'confirmar pago', 'rechazar pago', 'recibo', 'pdf', 'saldo', 'leer con ia', 'whatsapp'],
    sections: [
      {
        title: 'Registrar un pago',
        steps: [
          'Abre el pedido. En la tarjeta "Pagos" toca "Registrar pago".',
          'Elige el "Método" (viene el que escogió el cliente).',
          'En "Valor" escribe cuánto pagó. Ya viene escrito el saldo pendiente; cámbialo si fue un abono.',
          'Si quieres, escribe la "Referencia" (número de transacción) y adjunta la "Foto del comprobante" (JPG, PNG o WebP hasta 5 MB).',
          'Toca "Registrar pago".',
        ],
        example: 'Pedido de $53.000. El cliente te manda $30.000 por Nequi hoy: registras $30.000 (queda "Pago parcial", saldo $23.000). Mañana paga el resto y registras $23.000: queda "Pagado".',
      },
      {
        title: 'Confirmar o rechazar',
        text: 'Un pago nuevo queda "Por confirmar". Cuando verifiques que el dinero llegó a tu cuenta, toca "Confirmar". Si no llegó o el comprobante no sirve, toca "Rechazar" y confirma. Con "Comprobante" abres la foto (el enlace dura 5 minutos).',
      },
      {
        title: 'Leer el comprobante con IA (plan Distribuidor)',
        text: 'Si el pago tiene foto y tu plan incluye IA, aparece el botón "Leer con IA": lee el valor, la referencia y el banco y te dice si coincide. Revísalo tú antes de confirmar.',
      },
      {
        title: 'El recibo',
        steps: ['En la parte de arriba del pedido toca "Recibo PDF". Se abre el recibo para imprimir o guardar.'],
        text: 'Para enviarlo por WhatsApp, guarda el PDF y adjúntalo en la conversación con el cliente. Con el botón "WhatsApp" de la tarjeta "Cliente" abres el chat con un saludo ya escrito sobre su pedido.',
      },
    ],
    faqs: [
      { q: '¿Por qué no me deja registrar pago?', a: 'En un pedido Cancelado no se registran pagos. Además, el botón solo lo ven propietario, administrador, vendedor y agente de chat.' },
      { q: '¿Qué significan "Sin pagar", "Pago parcial" y "Pagado"?', a: 'Es cuánto se ha pagado del total: nada, una parte, o todo. El "Saldo" en rojo es lo que falta.' },
    ],
    links: [{ label: 'Ir a Pedidos', route: 'orders' }],
  },
  {
    slug: 'pedido-repetir-contactar-cliente',
    module: 'Ventas y clientes',
    title: 'Repetir un pedido y escribirle al cliente',
    summary: 'Vuelve a crear un pedido igual en un clic y habla con el cliente desde su pedido.',
    icon: Repeat,
    roles: ['OWNER', 'ADMIN', 'SELLER', 'CHAT_AGENT'],
    keywords: ['repetir pedido', 'pedido igual', 'cliente frecuente', 'ver chat', 'ver ficha', 'whatsapp al cliente', 'volver a pedir'],
    sections: [
      {
        title: 'Repetir un pedido',
        steps: [
          'Abre el pedido que el cliente quiere pedir otra vez y toca "Repetir" (arriba a la derecha).',
          'Confirma en "¿Repetir el pedido #…?" tocando "Repetir".',
          'Se crea un pedido nuevo con los mismos productos y los precios de hoy, y te lleva a él.',
        ],
        example: 'El mes pasado pidió 10 cajas a $42.000. Si hoy la caja cuesta $44.000, el pedido nuevo sale en $440.000.',
      },
      {
        title: 'Hablar con el cliente',
        text: 'En la tarjeta "Cliente" del pedido tienes "Ver ficha" (sus datos e historial), "WhatsApp" (abre WhatsApp con el mensaje "Hola, te escribimos por tu pedido #…") y, si el pedido vino de una conversación, "Ver chat".',
      },
    ],
    faqs: [
      { q: '¿Repetir descuenta inventario?', a: 'Crea un pedido nuevo y sigue su flujo normal: lo confirmas tú desde el pedido.' },
    ],
    links: [{ label: 'Ir a Pedidos', route: 'orders' }, { label: 'Ir a Clientes', route: 'customers' }],
  },
  {
    slug: 'pedido-facturar',
    module: 'Ventas y clientes',
    title: 'Facturar un pedido',
    summary: 'Convierte un pedido en factura electrónica desde el mismo pedido y mira su estado.',
    icon: FileCheck2,
    roles: ['OWNER', 'ADMIN', 'ACCOUNTANT'],
    feature: 'eInvoicing',
    keywords: ['facturar', 'factura electronica', 'dian', 'ver factura', 'emitir', 'pedido a factura'],
    sections: [
      {
        title: 'Facturar desde el pedido',
        steps: [
          'Abre el pedido y toca "Facturar" (arriba a la derecha).',
          'Se abre la pantalla de emitir factura con el pedido ya cargado. Revisa los datos y emítela.',
          'Cuando ya tiene factura, ese botón cambia a "Ver factura" y muestra el estado de la factura.',
        ],
      },
      {
        title: 'Cuándo aparece el botón',
        text: 'Solo si tu plan incluye facturación electrónica (Pro y Distribuidor), tu rol puede emitir (propietario, administrador o contador), el pedido no está Cancelado ni en Borrador y todavía no tiene factura. En la lista de Pedidos también ves "Facturar" en la columna "Factura" de cada fila.',
      },
    ],
    faqs: [
      { q: 'No veo el botón "Facturar".', a: 'Revisa tu plan en Configuración › Plan, que tu rol pueda emitir y que el pedido no esté cancelado ni ya facturado. Con rol "Solo lectura" solo ves "Ver factura".' },
    ],
    links: [{ label: 'Ir a Pedidos', route: 'orders' }, { label: 'Facturas electrónicas', route: 'einvoicing' }],
  },
  {
    slug: 'pedido-facturar-varios',
    module: 'Ventas y clientes',
    title: 'Facturar varios pedidos a la vez',
    summary: 'Selecciona pedidos de un mismo cliente y emite una sola factura.',
    icon: Files,
    roles: ['OWNER', 'ADMIN', 'ACCOUNTANT'],
    feature: 'eInvoicing',
    keywords: ['facturar seleccionados', 'varios pedidos', 'una sola factura', 'seleccionar pedidos', 'facturar en lote', 'casillas'],
    sections: [
      {
        title: 'Paso a paso',
        steps: [
          'En Pedidos marca la casilla de cada pedido que quieres facturar. La casilla de arriba selecciona todos los facturables de la página.',
          'Abajo aparece la barra "pedido(s) seleccionado(s)". Con "Limpiar" desmarcas todo.',
          'Toca "Facturar seleccionados". Se abre la pantalla de emitir factura con esos pedidos juntos.',
        ],
        example: 'Un cliente tiene 3 pedidos del mes: $53.000, $35.000 y $12.000. Los seleccionas y sale una sola factura por $100.000.',
      },
      {
        title: 'Reglas',
        text: 'Todos los pedidos deben ser del mismo cliente: si mezclas clientes te avisa "Elige pedidos de un mismo cliente". Los pedidos cancelados, en borrador o ya facturados no tienen casilla. La selección se conserva si cambias de página.',
      },
    ],
    faqs: [
      { q: '¿Por qué no veo casillas?', a: 'Aparecen cuando tu plan incluye facturación electrónica y tu rol puede emitir facturas.' },
    ],
    links: [{ label: 'Ir a Pedidos', route: 'orders' }, { label: 'Facturas electrónicas', route: 'einvoicing' }],
  },
  {
    slug: 'cotizacion-crear',
    module: 'Ventas y clientes',
    paths: ['/pedidos/cotizaciones/nueva'],
    title: 'Crear una cotización',
    summary: 'Arma una propuesta de precios con vigencia, notas y condiciones para tu cliente.',
    icon: FilePlus2,
    roles: ['OWNER', 'ADMIN', 'SELLER', 'CHAT_AGENT'],
    keywords: ['nueva cotizacion', 'crear cotizacion', 'presupuesto', 'proforma', 'valida hasta', 'condiciones', 'vigencia', 'notas para el cliente'],
    sections: [
      {
        title: 'Paso a paso',
        steps: [
          'En Pedidos toca "Nueva cotización" (o entra a la pestaña Cotizaciones y toca el mismo botón).',
          'En "Productos" agrega lo que vas a cotizar y sus cantidades. Puedes cotizar aunque no tengas stock: se revisa al convertirla en pedido.',
          'En "Cliente" elige uno existente o toca "Cliente nuevo". Aquí es obligatorio, y puedes escribir su "Correo" para enviarle el PDF.',
          'En "Entrega" elige "Recoge en tienda" o "Domicilio".',
          'En "Resumen" revisa "Válida hasta" (por defecto 15 días), y escribe "Notas para el cliente" y "Condiciones" (salen al final del PDF).',
          'Toca "Crear cotización". Te lleva al detalle para enviarla.',
        ],
        example: '10 cajas a $42.000 = $420.000 + domicilio $8.000 = $428.000.',
      },
    ],
    faqs: [
      { q: '¿La cotización aparta inventario?', a: 'No. El inventario solo se mueve cuando la conviertes en pedido.' },
      { q: '¿Qué condiciones trae por defecto?', a: 'Un texto sencillo (precios con IVA incluido, sujeto a disponibilidad). Puedes cambiarlo en cada cotización.' },
    ],
    links: [{ label: 'Nueva cotización', route: 'quote-new' }, { label: 'Ir a Cotizaciones', route: 'quotes' }],
  },
  {
    slug: 'cotizacion-enviar',
    module: 'Ventas y clientes',
    title: 'Enviar una cotización por WhatsApp, correo o enlace',
    summary: 'Manda la cotización en PDF al cliente y qué hacer si WhatsApp no la pudo enviar.',
    icon: Send,
    roles: ['OWNER', 'ADMIN', 'SELLER', 'CHAT_AGENT'],
    keywords: ['enviar cotizacion', 'por whatsapp', 'por correo', 'copiar enlace', 'pdf', 'descargar pdf', 'abrir en mi whatsapp', 'no se envio'],
    sections: [
      {
        title: 'Enviar',
        text: 'Abre la cotización. En "¿Qué quieres hacer?" › "Enviar al cliente" tienes tres opciones:',
        steps: [
          '"Por WhatsApp": le llega el PDF a su conversación y queda en el Chat Center.',
          '"Por correo": escribe o confirma el "Correo del cliente", si quieres un "Mensaje", y toca "Enviar". Va con tu logo y el PDF adjunto.',
          '"Copiar enlace": copia un texto y enlace para pegarlo donde quieras.',
        ],
      },
      {
        title: 'Descargar el PDF',
        text: 'Arriba a la derecha toca "Descargar PDF" para tenerlo en tu equipo.',
      },
      {
        title: 'Si no se envió por WhatsApp',
        text: 'Verás el aviso "No se envió por WhatsApp" (por ejemplo, el cliente no te ha escrito en las últimas 24 horas). Entonces toca "Abrir en mi WhatsApp", "Copiar texto y enlace" o "Enviar por correo". Si hay conversación, también "Ir al chat".',
      },
    ],
    faqs: [
      { q: 'No me salen los botones de enviar.', a: 'No se puede enviar una cotización Vencida, Anulada o Convertida en pedido. Duplícala para hacer una nueva.' },
      { q: '¿Quién puede enviarlas?', a: 'Propietario, administrador, vendedor y agente de chat.' },
    ],
    links: [{ label: 'Ir a Cotizaciones', route: 'quotes' }],
  },
  {
    slug: 'cotizacion-aceptada-convertir',
    module: 'Ventas y clientes',
    title: 'Registrar la respuesta del cliente y convertir la cotización en pedido',
    summary: 'Marca si aceptó o no, y crea el pedido sin volver a escribir nada, incluso si cambiaron los precios.',
    icon: Handshake,
    roles: ['OWNER', 'ADMIN', 'SELLER', 'CHAT_AGENT'],
    keywords: ['convertir en pedido', 'acepto', 'no la acepto', 'rechazada', 'precios cambiaron', 'precios de hoy', 'cotizacion aceptada', 'estados de cotizacion'],
    sections: [
      {
        title: 'Marcar la respuesta',
        steps: [
          'Abre la cotización y busca "¿Qué respondió el cliente?".',
          'Toca "Aceptó" o "No la aceptó". El estado cambia a Aceptada o Rechazada y queda en el "Historial".',
        ],
        text: 'Los estados son: Borrador, Enviada, Aceptada, Rechazada, Vencida, Convertida en pedido y Anulada. Si marcaste "No la aceptó" por error, puedes tocar "Aceptó".',
      },
      {
        title: 'Convertir en pedido',
        steps: [
          'Toca "Convertir en pedido" (disponible en Borrador, Enviada o Aceptada).',
          'Confirma con "Crear pedido". Creamos un pedido Pendiente y apartamos el inventario.',
          'Te lleva al pedido: confírmalo desde ahí cuando quieras despacharlo.',
        ],
      },
      {
        title: 'Si los precios cambiaron',
        text: 'Aparece "Los precios cambiaron" con lo que antes costaba y lo que cuesta hoy. Toca "Crear pedido con precios de hoy" para seguir, o "Volver" y duplica la cotización para mandarle primero los precios nuevos al cliente.',
        example: 'Cotizaste a $42.000 la caja y hoy vale $44.000: el total pasa de $420.000 a $440.000 y te lo mostramos antes de crear el pedido.',
      },
    ],
    faqs: [
      { q: 'Ya convertí la cotización, ¿puedo convertirla otra vez?', a: 'No se duplica: te dice que ya era el pedido #… y te muestra el enlace "Ver el pedido".' },
    ],
    links: [{ label: 'Ir a Cotizaciones', route: 'quotes' }, { label: 'Ir a Pedidos', route: 'orders' }],
  },
  {
    slug: 'cotizacion-duplicar-anular',
    module: 'Ventas y clientes',
    title: 'Duplicar o anular una cotización',
    summary: 'Haz una copia con precios de hoy cuando venció, o anúlala si ya no aplica.',
    icon: CopyPlus,
    roles: ['OWNER', 'ADMIN', 'SELLER', 'CHAT_AGENT'],
    keywords: ['duplicar cotizacion', 'anular cotizacion', 'cotizacion vencida', 'renovar', 'copiar cotizacion', 'vigencia'],
    sections: [
      {
        title: 'Duplicar',
        steps: [
          'Abre la cotización y toca "Duplicar" (arriba a la derecha). Sirve en cualquier estado.',
          'Se crea una nueva con los mismos productos, los precios de hoy y una vigencia nueva. Te lleva a ella.',
        ],
        tip: 'Es lo que debes hacer cuando una cotización venció: ves el aviso "Esta cotización venció" y la duplicas.',
      },
      {
        title: 'Anular',
        steps: [
          'Abre la cotización y toca "Anular cotización" (abajo a la derecha de la pantalla).',
          'Confirma con "Anular". Ya no se podrá enviar ni convertir en pedido.',
        ],
        text: 'No se puede anular una cotización que ya se convirtió en pedido; ahí cancela el pedido.',
      },
    ],
    faqs: [
      { q: '¿Puedo reactivar una anulada?', a: 'No, pero puedes duplicarla y enviar la copia.' },
    ],
    links: [{ label: 'Ir a Cotizaciones', route: 'quotes' }],
  },
  {
    slug: 'cliente-crear-editar',
    module: 'Ventas y clientes',
    title: 'Crear, buscar y editar un cliente',
    summary: 'Agrega un cliente, encuéntralo con filtros y completa su ficha con precios, crédito y etiquetas.',
    icon: UserCog,
    roles: ['OWNER', 'ADMIN', 'SELLER', 'CHAT_AGENT'],
    keywords: ['nuevo cliente', 'agregar cliente', 'editar cliente', 'etiquetas', 'lista de precios', 'cupo de credito', 'dias de visita', 'notas internas', 'documento', 'exportar clientes', 'excel', 'eliminar cliente', 'buscar cliente'],
    sections: [
      {
        title: 'Crear un cliente',
        steps: [
          'En Clientes toca "Nuevo cliente".',
          'Escribe "Nombre" y "Celular". El "Correo" es opcional.',
          'Toca "Crear cliente". Se abre su ficha.',
        ],
        text: 'Al crearlo registramos que autorizó el tratamiento de sus datos para gestionar pedidos. Además, los clientes se crean solos con cada pedido del catálogo, de WhatsApp o del chat.',
      },
      {
        title: 'Buscar y filtrar',
        text: 'Escribe nombre o celular en la caja de búsqueda. Puedes filtrar por una "Etiqueta" (por ejemplo, mayorista) y por consentimiento: "Aceptan marketing" o "No aceptan marketing". La lista muestra pedidos, total comprado, ticket promedio y última compra.',
      },
      {
        title: 'Editar la ficha',
        steps: [
          'Abre el cliente. Arriba ves sus cifras: Pedidos, Total comprado, Ticket promedio y Última compra.',
          'En "Datos del cliente" cambia lo que necesites: Nombre, Celular, Correo, Documento (se guarda cifrado), Barrio, "Lista de precios", "Cupo de crédito", "Días de visita (preventa)", "Etiquetas" y "Notas internas".',
          'Toca "Guardar cambios".',
        ],
        example: 'Cliente mayorista con lista "Mayoristas": la gaseosa de $3.000 le sale en $2.500. Con un cupo de crédito de $500.000 puedes venderle fiado hasta ese valor.',
      },
      {
        title: 'Exportar la lista y eliminar',
        text: 'El propietario y el administrador tienen el botón "Exportar" en Clientes: descarga un Excel con tus clientes. En la ficha, el botón "Eliminar" oculta al cliente de la lista (para borrar sus datos personales usa "Anonimizar").',
      },
    ],
    faqs: [
      { q: 'El celular me da error.', a: 'Debe tener entre 7 y 20 números (puede llevar +, espacios o paréntesis).' },
      { q: 'No me deja editar.', a: 'Solo propietario, administrador, vendedor y agente de chat editan clientes; contador y solo lectura consultan.' },
      { q: '¿Dónde creo las listas de precios?', a: 'En Productos › Listas de precios.' },
    ],
    links: [{ label: 'Ir a Clientes', route: 'customers' }, { label: 'Listas de precios', route: 'price-lists' }],
  },
  {
    slug: 'cliente-consentimientos-datos',
    module: 'Ventas y clientes',
    title: 'Consentimientos y datos personales de un cliente (Ley 1581)',
    summary: 'Registra si autorizó sus datos o promociones, y atiende cuando pide ver o borrar su información.',
    icon: ShieldCheck,
    roles: ['OWNER', 'ADMIN'],
    keywords: ['ley 1581', 'habeas data', 'consentimiento', 'marketing', 'promociones', 'anonimizar', 'exportar datos', 'borrar datos', 'derechos del titular', 'privacidad', 'autorizacion'],
    sections: [
      {
        title: 'Consentimientos',
        text: 'En la ficha del cliente, la tarjeta "Consentimientos" tiene dos interruptores: "Tratamiento de datos" y "Marketing". Cada cambio queda guardado con su fecha en "Historial".',
        steps: [
          'Abre el cliente y busca la tarjeta "Consentimientos".',
          'Activa "Marketing" solo si el cliente te dio permiso de enviarle promociones. Sin eso no le llegan campañas.',
          'Si activas o apagas "Tratamiento de datos", queda registrado (al apagarlo te pedimos confirmar con "Registrar").',
        ],
      },
      {
        title: 'Cuando el cliente pide sus datos',
        steps: [
          'En la tarjeta "Derechos del titular" toca "Exportar datos (JSON)".',
          'Se descarga un archivo. Entrégaselo al cliente por un canal seguro.',
        ],
      },
      {
        title: 'Cuando el cliente pide que lo borres',
        steps: [
          'En "Derechos del titular" toca "Anonimizar cliente".',
          'Lee el aviso: borramos nombre, celular, correo, documento, direcciones y notas, y no se puede deshacer.',
          'Escribe ANONIMIZAR y toca "Anonimizar definitivamente".',
        ],
        text: 'Sus pedidos se conservan para tu contabilidad, pero sin datos que lo identifiquen.',
      },
    ],
    faqs: [
      { q: '¿Quién ve "Derechos del titular"?', a: 'Solo el propietario y los administradores.' },
      { q: '¿Cuál es la diferencia entre "Eliminar" y "Anonimizar"?', a: '"Eliminar" solo oculta al cliente de la lista. "Anonimizar" borra de verdad sus datos personales.' },
    ],
    links: [{ label: 'Ir a Clientes', route: 'customers' }],
  },
];
