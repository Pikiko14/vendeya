import {
  BadgePercent,
  BarChart3,
  Building2,
  CalendarDays,
  FileCheck2,
  FileCog,
  FileMinus2,
  FilePlus2,
  FileText,
  HandCoins,
  Hash,
  ListChecks,
  Receipt,
  Search,
  Send,
  Settings2,
  ShoppingBag,
  Undo2,
  UtensilsCrossed,
  Wallet,
} from 'lucide-vue-next';
import type { Guide } from '../search';

const WRITERS = ['OWNER', 'ADMIN', 'ACCOUNTANT'] as const;

/**
 * Guías paso a paso de Facturación electrónica e Impuestos. Hoy el envío a la DIAN pasa por un proveedor simulado
 * (modo "Simulado (pruebas internas, sin DIAN)"): las guías no prometen más de lo que muestra la pantalla.
 */
export const FACTURACION_GUIDES: Guide[] = [
  // ───────────────────────── Facturación electrónica ─────────────────────────
  {
    slug: 'facturacion-habilitacion-paso-a-paso',
    module: 'Facturación electrónica',
    title: 'Habilitarte como facturador paso a paso',
    summary: 'Los 5 pasos del asistente "Habilitación DIAN" para empezar a facturar, y cómo marcarlos.',
    icon: ListChecks,
    roles: [...WRITERS],
    feature: 'eInvoicing',
    paths: ['/facturacion/habilitacion'],
    keywords: ['habilitacion', 'habilitarme', 'facturador electronico', 'rut', 'responsabilidad 52', 'set de pruebas', 'produccion', 'proveedor tecnologico', 'dian', 'empezar a facturar'],
    sections: [
      {
        title: 'Qué es y dónde está',
        text: 'Antes de emitir tu primera factura debes completar unos trámites con la DIAN. En Facturación › "Habilitación DIAN" ves el "Asistente de habilitación DIAN": 5 pasos con una barra de avance ("X de 5 pasos listos"). Si algo falta, arriba aparece el aviso "Antes de emitir facturas, resuelve esto"; cuando todo está bien ves "¡Listo para facturar!".',
      },
      {
        title: 'Los 5 pasos',
        steps: [
          'RUT actualizado con la responsabilidad de facturador: tu RUT debe tener la responsabilidad 52 "Facturador electrónico". Entra a los servicios en línea de la DIAN, actualízalo y copia esos datos en Configuración › Datos fiscales.',
          'Habilitación como facturador electrónico: en el portal de facturación electrónica de la DIAN regístrate, elige "Software de un proveedor tecnológico" y solicita la numeración. Luego la registras en Resoluciones.',
          'Elegir y configurar el proveedor tecnológico: es quien firma y transmite tus facturas. Sus credenciales las guarda el propietario en Facturación › Configuración › Proveedor tecnológico.',
          'Set de pruebas: la DIAN pide enviar un grupo de documentos de prueba. Toca "Ejecutar set de pruebas" y revisa el resultado (aceptados y rechazados).',
          'Paso a producción: cuando la DIAN te habilite, cambia el ambiente a "Producción" y activa tu resolución definitiva.',
        ],
        tip: 'Cada paso tiene un selector con tres estados: "Pendiente", "En curso" y "Listo". Cámbialo tú mismo a medida que avances. Solo Propietario, Administrador y Contador pueden cambiarlo.',
      },
      {
        title: 'Importante sobre las pruebas',
        text: 'Hoy VendeYa funciona con un proveedor simulado: mientras el modo sea "Simulado (pruebas internas, sin DIAN)", las facturas no se envían a la DIAN ni tienen validez fiscal. Sirven para practicar todo el flujo. Los trámites reales ante la DIAN los haces tú en su portal.',
      },
    ],
    faqs: [
      { q: '¿Quién puede marcar los pasos?', a: 'Propietario, Administrador y Contador. El rol Solo lectura únicamente ve el estado.' },
      { q: '¿Tengo que hacer los pasos en orden?', a: 'Se explican en orden porque cada uno depende del anterior, pero puedes marcar el estado de cualquiera.' },
      { q: '¿Por qué no puedo pasar a Producción?', a: 'En Configuración, el sistema solo deja pasar a Producción cuando el set de pruebas está en "Listo". Apruébalo primero.' },
      { q: '¿Con qué plan está disponible?', a: 'La facturación electrónica es de los planes Pro y Distribuidor. Si tu plan no la incluye verás un candado.' },
    ],
    links: [
      { label: 'Habilitación DIAN', route: 'einvoicing-enablement' },
      { label: 'Configuración de facturación', route: 'einvoicing-settings' },
      { label: 'Datos fiscales', route: 'settings-fiscal' },
    ],
  },
  {
    slug: 'facturacion-configurar-proveedor',
    module: 'Facturación electrónica',
    title: 'Configurar proveedor, retenciones sugeridas y conservación',
    summary: 'Guarda las credenciales del proveedor tecnológico y ajusta las retenciones que se sugieren al facturar.',
    icon: FileCog,
    roles: [...WRITERS],
    feature: 'eInvoicing',
    paths: ['/facturacion/configuracion'],
    keywords: ['configuracion facturacion', 'proveedor tecnologico', 'api key', 'pin del software', 'ambiente', 'habilitacion', 'produccion', 'simulado', 'conservar documentos', 'retenciones sugeridas'],
    sections: [
      {
        title: 'Datos del emisor',
        text: 'Arriba ves la tarjeta "Datos del emisor" (cómo sales en cada factura). Esos datos no se editan aquí: se cambian una sola vez en Configuración › Datos fiscales.',
      },
      {
        title: 'Retenciones sugeridas y conservación',
        steps: [
          'En la tarjeta "Retenciones y conservación" ajusta "Retención en la fuente" (%), "ReteIVA" (% sobre el IVA) y "ReteICA" (por mil).',
          'En "Conservar documentos" escribe cuántos años guardas tus facturas: entre 5 y 20 (5 es el mínimo legal).',
          'Toca "Guardar".',
        ],
        tip: 'Estas retenciones solo se proponen cuando le facturas a una empresa que te retiene. Son informativas: no cambian el total de la factura.',
      },
      {
        title: 'Proveedor tecnológico (solo el propietario)',
        steps: [
          'En la tarjeta "Proveedor tecnológico" elige el "Modo": "Simulado (pruebas internas, sin DIAN)" o "Proveedor tecnológico real".',
          'Elige el "Ambiente DIAN": "Habilitación (set de pruebas)" o "Producción".',
          'Con el proveedor real, escribe la API key, el API secret, el identificador del software, el PIN y el TestSetId.',
          'Toca "Guardar proveedor".',
        ],
        tip: 'Las credenciales se guardan cifradas y nunca se vuelven a mostrar. Si ya están configuradas, deja los campos vacíos para conservarlas.',
      },
    ],
    faqs: [
      { q: '¿Por qué no veo los campos del proveedor?', a: 'Solo el propietario del comercio puede cambiarlos. Los demás roles ven únicamente el estado.' },
      { q: '¿Qué pasa en modo simulado?', a: 'Las facturas no se envían a la DIAN ni tienen validez fiscal; es para probar el flujo.' },
      { q: '¿Por qué no me deja elegir Producción?', a: 'Primero debe estar aprobado el set de pruebas en el asistente de Habilitación DIAN.' },
    ],
    links: [
      { label: 'Configuración de facturación', route: 'einvoicing-settings' },
      { label: 'Habilitación DIAN', route: 'einvoicing-enablement' },
      { label: 'Datos fiscales', route: 'settings-fiscal' },
    ],
  },
  {
    slug: 'facturacion-registrar-resolucion',
    module: 'Facturación electrónica',
    title: 'Registrar y activar tu resolución de numeración',
    summary: 'Copia los datos de tu resolución de la DIAN y actívala para numerar tus facturas.',
    icon: Hash,
    roles: [...WRITERS],
    feature: 'eInvoicing',
    paths: ['/facturacion/resoluciones'],
    keywords: ['resolucion', 'numeracion', 'prefijo', 'rango', 'clave tecnica', 'formulario 1876', 'vigencia', 'activar resolucion', 'se acaban los numeros'],
    sections: [
      {
        title: 'Registrarla',
        steps: [
          'Primero solicita la numeración en el portal de la DIAN (Servicios en línea › Numeración de facturación).',
          'Entra a Facturación › Resoluciones y toca "Registrar resolución".',
          'Elige el "Tipo de documento" y escribe el "Número de resolución".',
          'Escribe el "Prefijo" (hasta 4 letras o números, por ejemplo SETP o FE).',
          'Llena el rango "Desde" y "Hasta", y las fechas "Vigente desde" y "Vigente hasta".',
          'Pega la "Clave técnica" (obligatoria para facturas de venta). Se guarda cifrada y no se vuelve a mostrar.',
          'Toca "Registrar".',
        ],
        tip: 'Los datos están en el formulario 1876 de la DIAN. Para el documento soporte no se pide clave técnica (prefijo sugerido: DS).',
      },
      {
        title: 'Activarla',
        text: 'Registrar no es lo mismo que usar. Después de registrarla, toca "Activar" en su tarjeta y confirma. Desde ese momento las próximas facturas usan ese prefijo desde el "siguiente número". No puedes activar una resolución ya vencida.',
      },
      {
        title: 'Cómo leer cada tarjeta',
        text: 'Cada resolución muestra el prefijo y el rango, la vigencia, una barra "Usado X %" con cuántos números quedan, y cuántos días faltan para que venza. También ves si la clave técnica está configurada o si "Falta clave técnica". Cuando se agota el rango o se acerca el vencimiento, la tarjeta se pone en alerta y aparece un aviso arriba en Facturación.',
        example: 'Resolución con prefijo FE del 1 al 5.000, usada al 80 %: quedan 1.000 facturas. Pide la nueva antes de llegar al final.',
      },
    ],
    faqs: [
      { q: '¿Puedo tener varias resoluciones?', a: 'Sí, se agrupan por tipo de documento. Solo una por tipo está "Activa" a la vez.' },
      { q: '¿Y las notas de ajuste del documento soporte?', a: 'Usan una numeración interna automática (NAS): normalmente no necesitas registrarla.' },
      { q: '¿Quién puede registrar resoluciones?', a: 'Propietario, Administrador y Contador. Solo lectura puede verlas.' },
    ],
    links: [
      { label: 'Resoluciones de numeración', route: 'einvoicing-resolutions' },
      { label: 'Habilitación DIAN', route: 'einvoicing-enablement' },
    ],
  },
  {
    slug: 'facturacion-emitir-factura-manual',
    module: 'Facturación electrónica',
    title: 'Emitir una factura electrónica manual',
    summary: 'Crea una factura sin pedido: elige productos, cliente, forma de pago y emítela.',
    icon: FilePlus2,
    roles: [...WRITERS],
    feature: 'eInvoicing',
    paths: ['/facturacion/emitir'],
    keywords: ['factura manual', 'emitir factura', 'facturar', 'consumidor final', 'linea libre', 'vista previa', 'cliente', 'retenciones', 'a credito'],
    sections: [
      {
        title: 'Paso a paso',
        steps: [
          'Entra a Facturación y toca "Factura manual" (o la pestaña "Emitir factura").',
          '1. Productos o servicios: busca un producto del catálogo, escanea su código de barras o toca "Línea libre" para escribir una descripción.',
          '2. Cliente: elige o crea el cliente, y completa sus datos de facturación si aparece "Faltan datos". Si la persona no pide factura a su nombre, activa "Consumidor final".',
          '3. Pago y retenciones: elige la "Forma de pago". Si es a crédito, pon la "Fecha de vencimiento". Puedes agregar "Observaciones".',
          'Si tu cliente es una empresa que te retiene, activa "Mi cliente es empresa y me practica retenciones" y revisa los porcentajes.',
          'Toca "Ver vista previa": el servidor calcula los totales tal como se enviarán.',
          'Si todo está bien toca "Emitir factura". Para cambiar algo antes, toca "Editar".',
        ],
        example: 'Vendes 1 producto de $119.000 con IVA del 19 % incluido: la factura queda con base $100.000 + IVA $19.000 = $119.000.',
        tip: 'Los precios se escriben con el impuesto incluido, como en tus pedidos. Máximo 100 líneas por factura (se avisa si llegas al límite).',
      },
      {
        title: 'Después de emitir',
        text: 'Verás la barra "En cola › Enviada › Aceptada por la DIAN" (o "Rechazada"). Toca "Ver factura" para abrir el detalle. Una factura emitida no se puede editar: se corrige con una nota crédito o débito. Si se cortó la conexión al emitir, vuelve a tocar el botón: usa la misma clave y no se duplica la factura.',
      },
      {
        title: 'Si no te deja emitir',
        text: 'Arriba aparece un aviso con lo que falta (por ejemplo la habilitación, una resolución activa o datos fiscales). Completa eso y vuelve. El botón de emitir queda desactivado con el mensaje "Completa la habilitación para poder emitir".',
      },
      {
        title: 'Atajos de teclado (computador)',
        text: 'Con el botón "Atajos" ves la lista: "/" busca producto, Alt+N agrega una línea libre y Ctrl+Enter (Cmd+Enter en Mac) hace la vista previa y luego emite.',
      },
    ],
    faqs: [
      { q: '¿Quién puede emitir?', a: 'Propietario, Administrador y Contador. Solo lectura puede consultar las facturas.' },
      { q: '¿Qué es "Consumidor final"?', a: 'Para personas que no piden factura a su nombre: la factura sale con la identificación 222222222222.' },
      { q: '¿Las retenciones cambian el total?', a: 'No. Son informativas: muestran cuánto recibirás neto.' },
      { q: '¿Se envía de verdad a la DIAN?', a: 'Solo si tu proveedor está en modo "Proveedor tecnológico real". En modo simulado es una práctica sin validez fiscal.' },
    ],
    links: [
      { label: 'Emitir factura', route: 'einvoice-new' },
      { label: 'Facturas electrónicas', route: 'einvoicing' },
      { label: 'Resoluciones', route: 'einvoicing-resolutions' },
    ],
  },
  {
    slug: 'facturacion-factura-desde-pedido',
    module: 'Facturación electrónica',
    title: 'Facturar un pedido (o varios) en un clic',
    summary: 'Convierte uno o varios pedidos en factura electrónica sin volver a digitar nada.',
    icon: Receipt,
    roles: [...WRITERS],
    feature: 'eInvoicing',
    keywords: ['facturar pedido', 'factura desde pedido', 'facturar seleccionados', 'varios pedidos', 'un clic', 'ya tiene factura'],
    sections: [
      {
        title: 'Facturar un solo pedido',
        steps: [
          'Entra a Pedidos y abre el pedido (o usa el enlace "Facturar" en su fila de la lista).',
          'Toca el botón "Facturar". Se abre la pantalla "Facturar pedido".',
          'En "1. Pedidos a facturar" revisa el pedido. En "2. Cliente" confirma el cliente o activa "Consumidor final".',
          'En "3. Pago y retenciones" elige la forma de pago.',
          'Toca "Ver vista previa" y luego "Emitir factura".',
        ],
      },
      {
        title: 'Facturar varios pedidos juntos',
        steps: [
          'En la lista de Pedidos marca los pedidos que quieres facturar.',
          'Toca "Facturar seleccionados". La pantalla se llama "Facturar N pedidos".',
          'Sigue los mismos pasos: cliente, pago, vista previa y "Emitir factura".',
        ],
        example: 'Un cliente hizo 3 pedidos en la semana ($40.000, $60.000 y $19.000). Los facturas juntos y sale una sola factura por $119.000.',
      },
      {
        title: 'Qué pasa si el pedido ya tiene factura',
        text: 'La pantalla te lo avisa con "Ya tiene factura" y un enlace "Ver factura". Si la factura anterior fue rechazada puedes volver a facturar el pedido.',
      },
    ],
    faqs: [
      { q: '¿Por qué no veo el botón "Facturar"?', a: 'Necesitas un plan con facturación electrónica (Pro o Distribuidor) y rol de Propietario, Administrador o Contador.' },
      { q: '¿Qué pasa si el pedido no tiene cliente?', a: 'Se factura a "Consumidor final".' },
    ],
    links: [
      { label: 'Pedidos', route: 'orders' },
      { label: 'Facturas electrónicas', route: 'einvoicing' },
      { label: 'Emitir factura', route: 'einvoice-new' },
    ],
  },
  {
    slug: 'facturacion-estados-dian',
    module: 'Facturación electrónica',
    title: 'Ver el estado de una factura en la DIAN',
    summary: 'Qué significa cada estado, cómo buscar y qué hacer si una factura es rechazada.',
    icon: Search,
    roles: [...WRITERS, 'READONLY'],
    feature: 'eInvoicing',
    paths: ['/facturacion/facturas'],
    keywords: ['estado factura', 'rechazada', 'aceptada', 'en cola', 'enviada', 'cufe', 'cude', 'reintentar', 'buscar factura', 'filtrar', 'pdf', 'xml', 'historial'],
    sections: [
      {
        title: 'Los estados',
        text: 'En Facturación › Facturas cada documento tiene una etiqueta de color. "En cola": está esperando salir. "Enviada": ya salió y esperamos respuesta. "Aceptada por la DIAN": todo bien. "Rechazada": la DIAN encontró un problema. "Anulada (nota crédito)": se anuló con una nota crédito. Los "Borrador" no aparecen en la lista.',
      },
      {
        title: 'Buscar y filtrar',
        steps: [
          'Usa los botones de arriba para filtrar por estado ("Todas", "En cola", "Enviada", etc.).',
          'En el buscador escribe el número, el CUFE o el cliente.',
          'Elige el "Tipo de documento" y las fechas "Desde" y "Hasta".',
          'Toca una fila para abrir el detalle.',
        ],
      },
      {
        title: 'Dentro del detalle',
        text: 'Verás el progreso del envío, los datos de cliente y vendedor, las líneas con sus impuestos, el "Historial" de eventos y la tarjeta "Datos DIAN" con el CUFE (copiable), el contenido del QR, el ambiente y las fechas. Con "Descargar PDF" y "XML" bajas el documento. Si la factura sigue en cola, la página se actualiza sola.',
      },
      {
        title: 'Si fue rechazada',
        steps: [
          'Abre la factura: arriba verás "La DIAN rechazó el documento" con el código y el motivo.',
          'Corrige la causa (normalmente datos fiscales del cliente o la resolución de numeración).',
          'Toca "Reintentar" para volver a enviarla.',
        ],
        tip: 'El CUFE (para facturas) o CUDE (para notas) es el código único del documento; solo lo necesitas si tu contador o un cliente te lo pide.',
      },
    ],
    faqs: [
      { q: '¿Cuánto demora en quedar aceptada?', a: 'La página se actualiza sola mientras espera la respuesta. Si tarda, vuelve más tarde: el estado queda guardado.' },
      { q: '¿Quién puede reintentar?', a: 'Propietario, Administrador y Contador.' },
      { q: '¿Una factura en modo simulado es válida ante la DIAN?', a: 'No. En el ambiente simulado o de habilitación las facturas son de prueba y el detalle te lo muestra en "Ambiente".' },
    ],
    links: [
      { label: 'Facturas electrónicas', route: 'einvoicing' },
      { label: 'Habilitación DIAN', route: 'einvoicing-enablement' },
    ],
  },
  {
    slug: 'facturacion-nota-credito',
    module: 'Facturación electrónica',
    title: 'Hacer una nota crédito por devolución o anulación',
    summary: 'Corrige una factura aceptada: devuelve unidades, da un descuento o anúlala completa.',
    icon: FileMinus2,
    roles: [...WRITERS],
    feature: 'eInvoicing',
    keywords: ['nota credito', 'anular factura', 'devolucion', 'descuento', 'corregir factura', 'reversar', 'anulacion'],
    sections: [
      {
        title: 'Cuándo usarla',
        text: 'Una factura emitida no se edita. Si el cliente devolvió productos, pediste un descuento o te equivocaste, haces una nota crédito. Solo aparece en facturas de venta que ya están "Aceptada por la DIAN".',
      },
      {
        title: 'Paso a paso',
        steps: [
          'Abre la factura en Facturación › Facturas y toca "Nota crédito".',
          'Elige el "Concepto de corrección (DIAN)": 1 devolución parcial, 2 anulación, 3 rebaja o descuento, 4 ajuste de precio, 5 descuento por pronto pago, 6 descuento por volumen.',
          'Para devolver todo lo pendiente activa "Nota por el total pendiente". Con el concepto 2 "Anulación" esta opción queda siempre activa.',
          'Si es parcial, en "Unidades a devolver por línea" usa + y − para elegir cuántas unidades devuelve el cliente.',
          'Escribe la "Descripción" del motivo (mínimo 3 letras).',
          'Revisa el "Resultado de la nota (estimado)" y toca "Emitir nota crédito".',
        ],
        example: 'Vendiste 3 camisetas a $39.667 (total $119.000). El cliente devuelve 1: eliges concepto 1, pones 1 unidad y la nota acredita unos $39.667.',
      },
      {
        title: 'Después',
        text: 'La nota se envía a la DIAN y te avisamos cuando quede aceptada. En la factura original aparece en "Documentos relacionados" junto con el "Saldo vigente de la factura". Si ya acreditaste todo, el diálogo dice "Esta factura ya fue acreditada por completo".',
      },
    ],
    faqs: [
      { q: '¿Sirve para anular una factura completa?', a: 'Sí: usa el concepto "2. Anulación de factura electrónica". La factura queda como "Anulada (nota crédito)".' },
      { q: '¿Puedo devolver más unidades de las facturadas?', a: 'No. El diálogo solo deja devolver las unidades "disponibles para devolver".' },
      { q: '¿Y si quiero cobrar de más?', a: 'Eso se hace con una nota débito.' },
    ],
    links: [
      { label: 'Facturas electrónicas', route: 'einvoicing' },
    ],
  },
  {
    slug: 'facturacion-nota-debito',
    module: 'Facturación electrónica',
    title: 'Hacer una nota débito para cobrar un valor adicional',
    summary: 'Suma intereses, gastos o un cambio de valor a una factura ya aceptada.',
    icon: FilePlus2,
    roles: [...WRITERS],
    feature: 'eInvoicing',
    keywords: ['nota debito', 'intereses', 'gastos por cobrar', 'cobrar de mas', 'cambio del valor', 'ajuste'],
    sections: [
      {
        title: 'Paso a paso',
        steps: [
          'Abre la factura aceptada en Facturación › Facturas y toca "Nota débito".',
          'Elige el "Concepto de corrección (DIAN)": 1 intereses, 2 gastos por cobrar, 3 cambio del valor, 4 otros.',
          'Escribe la "Descripción" del motivo.',
          'En las líneas agrega cada concepto a cobrar con su descripción, cantidad, precio e impuesto.',
          'Revisa el "Resultado de la nota (estimado)" y toca "Emitir nota débito".',
        ],
        example: 'Un cliente pagó 30 días tarde y le cobras $50.000 de intereses: concepto 1, una línea "Intereses por mora" de $50.000.',
      },
      {
        title: 'Detalles',
        text: 'La nota se envía a la DIAN y queda en "Documentos relacionados" de la factura, sumando al saldo. Solo se puede crear sobre facturas de venta "Aceptada por la DIAN".',
      },
    ],
    faqs: [
      { q: '¿Puedo editar la factura en vez de hacer la nota?', a: 'No. Los documentos emitidos no se editan: se corrigen con notas crédito o débito.' },
      { q: '¿Cuántas líneas puedo poner?', a: 'Hasta 50 en la nota.' },
    ],
    links: [{ label: 'Facturas electrónicas', route: 'einvoicing' }],
  },
  {
    slug: 'facturacion-reenviar-factura-cliente',
    module: 'Facturación electrónica',
    title: 'Enviar o reenviar una factura a tu cliente',
    summary: 'Manda el PDF y el XML por correo o WhatsApp, o descárgalos tú.',
    icon: Send,
    roles: [...WRITERS],
    feature: 'eInvoicing',
    keywords: ['enviar factura', 'reenviar', 'correo', 'whatsapp', 'pdf', 'xml', 'descargar factura'],
    sections: [
      {
        title: 'Enviarla',
        steps: [
          'Abre la factura aceptada en Facturación › Facturas.',
          'Toca "Enviar por correo o WhatsApp". Se abre "Enviar factura al cliente".',
          'Revisa o escribe el "Correo" del cliente (se llena con el que tiene guardado).',
          'Si quieres, activa "Enviar también por WhatsApp": usa el número del cliente y tu canal de WhatsApp conectado.',
          'Toca "Enviar".',
        ],
        tip: 'Se envían el PDF y el XML en formato DIAN. Puedes repetir el envío las veces que haga falta si el cliente no lo recibió.',
      },
      {
        title: 'Descargarla tú',
        text: 'En el mismo detalle están los botones "Descargar PDF" y "XML". Los puedes bajar en cualquier estado.',
      },
    ],
    faqs: [
      { q: '¿Por qué no veo el botón de envío?', a: 'Solo aparece cuando la factura está "Aceptada por la DIAN" y tu rol es Propietario, Administrador o Contador.' },
      { q: '¿Y si el cliente no tiene correo?', a: 'Escríbelo en el campo "Correo" o activa solo WhatsApp. Debes elegir al menos uno.' },
    ],
    links: [
      { label: 'Facturas electrónicas', route: 'einvoicing' },
      { label: 'Clientes', route: 'customers' },
    ],
  },
  {
    slug: 'facturacion-reportes',
    module: 'Facturación electrónica',
    title: 'Ver y exportar el reporte de facturación',
    summary: 'Cuánto facturaste en un periodo, con IVA, notas y rechazos, y descárgalo en Excel.',
    icon: BarChart3,
    roles: [...WRITERS, 'READONLY'],
    feature: 'eInvoicing',
    paths: ['/facturacion/reportes'],
    keywords: ['reporte facturacion', 'facturado', 'iva generado', 'exportar excel', 'notas credito', 'rechazos'],
    sections: [
      {
        title: 'Paso a paso',
        steps: [
          'Entra a Facturación › Reportes.',
          'Elige el rango con "Este mes", "30 días" o "90 días", o escribe las fechas "Desde" y "Hasta".',
          'Revisa las tarjetas: "Facturado", "IVA generado", "Impuesto al consumo", "Notas crédito", "Notas débito" y "Rechazos DIAN".',
          'Mira la gráfica "Facturado por día" y la tabla "Por impuesto" (base e impuesto por tarifa).',
          'Toca "Exportar a Excel" para descargar el archivo.',
        ],
        example: 'En el mes facturaste $5.950.000: el reporte separa la base de $5.000.000 y el IVA de $950.000 para tu declaración.',
      },
    ],
    faqs: [
      { q: '¿Para qué sirve?', a: 'Para saber lo facturado y como apoyo a tu declaración de IVA y a tu contador.' },
      { q: '¿Cuenta el documento soporte?', a: 'No. Las compras a quienes no facturan no cuentan como ventas en estos reportes.' },
    ],
    links: [
      { label: 'Reportes de facturación', route: 'einvoicing-reports' },
      { label: 'IVA del periodo', route: 'taxes-iva' },
    ],
  },
  {
    slug: 'facturacion-documento-soporte',
    module: 'Facturación electrónica',
    title: 'Emitir un documento soporte a quien no factura',
    summary: 'Documenta tus compras a proveedores que no están obligados a facturar, y corrígelas con una nota de ajuste.',
    icon: FileCheck2,
    roles: [...WRITERS],
    feature: 'eInvoicing',
    keywords: ['documento soporte', 'proveedor sin factura', 'no obligado a facturar', 'nota de ajuste', 'compras sin factura', 'DS'],
    sections: [
      {
        title: 'Dónde está',
        text: 'Se maneja en Compras y gastos › Documento soporte (dentro de las opciones avanzadas del menú de Compras) y usa tu facturación electrónica: por eso necesita plan Pro o Distribuidor y la numeración con prefijo (sugerido: DS) registrada en Resoluciones.',
      },
      {
        title: 'Emitirlo',
        steps: [
          'En Documento soporte toca "Nuevo documento soporte".',
          '¿A quién le compraste?: elige un proveedor registrado o escribe sus datos (tipo y número de documento, nombre, residencia, municipio, dirección y correo).',
          '¿Qué compraste?: llena descripción, cantidad, precio unitario e impuesto (lo normal es "Excluido de IVA"). Usa "Agregar línea" si hay más.',
          'Pon la "Fecha de la compra" y la "Forma de pago" (a crédito pide la "Fecha de pago").',
          'Toca "Emitir documento soporte".',
        ],
        example: 'Le compras a un señor del mercado 10 kilos de queso a $18.000 cada uno: el documento soporte es por $180.000.',
      },
      {
        title: 'Corregirlo',
        text: 'Si el documento está "Aceptada por la DIAN", usa "Nota de ajuste" en su fila: elige el concepto, escribe la descripción y toca "Enviar nota de ajuste". Si fue rechazado, usa el botón "Reintentar".',
      },
    ],
    faqs: [
      { q: '¿Cuándo hace falta?', a: 'Cuando le compras bienes o servicios a alguien que no está obligado a expedirte factura. Pregúntale a tu contador si tu caso aplica.' },
      { q: '¿Se envía a la DIAN?', a: 'Igual que tus facturas: depende de si tu proveedor está en modo real o simulado.' },
    ],
    links: [
      { label: 'Documento soporte', route: 'purchases-support-docs' },
      { label: 'Resoluciones', route: 'einvoicing-resolutions' },
    ],
  },

  // ───────────────────────── Impuestos ─────────────────────────
  {
    slug: 'impuestos-preparar-iva',
    module: 'Impuestos',
    title: 'Preparar tu declaración de IVA',
    summary: 'Revisa el IVA del periodo, baja el borrador y registra la presentación y el pago.',
    icon: Receipt,
    roles: [...WRITERS],
    feature: 'accounting',
    paths: ['/impuestos/iva'],
    keywords: ['iva', 'formulario 300', 'declaracion de iva', 'iva generado', 'iva descontable', 'bimestral', 'cuatrimestral', 'registrar presentacion', 'registrar pago', 'saldo a favor'],
    sections: [
      {
        title: 'Ver el IVA del periodo',
        steps: [
          'Entra a Impuestos › IVA. Se abre el periodo que te corresponde según tu periodicidad.',
          'Si estás en el Régimen SIMPLE, el IVA se muestra por año.',
          'Lee el resumen: IVA que cobraste menos IVA de tus compras, menos retenciones de IVA que te hicieron. Abajo ves si "Le pagas" a la DIAN o si te queda "saldo a favor".',
          'En "¿De dónde sale?" revisa las pestañas "Ventas", "Compras y gastos" y "Te retuvieron"; toca un movimiento para ver su origen.',
        ],
        example: 'Cobraste $190.000 de IVA y pagaste $120.000 en compras con factura válida: debes $70.000.',
        tip: 'Si ves "Valor estimado" es porque el periodo aún no termina: el valor puede cambiar con nuevas ventas y compras.',
      },
      {
        title: 'Llevar el borrador a tu contador',
        text: 'Toca "Borrador en PDF" o "Excel para tu contador". VendeYa no presenta nada ante la DIAN: tú o tu contador lo presentan en la DIAN.',
      },
      {
        title: 'Registrar lo que hiciste',
        steps: [
          'Cuando el periodo termine y ya presentaste el formulario, en "Tu declaración" toca "Registrar presentación".',
          'Escribe el "Número del formulario", la "Fecha de presentación" y confirma el "Valor a pagar" (viene del borrador). Opcional: adjunta el PDF.',
          'Luego de pagar, toca "Registrar pago": fecha del pago, intereses de mora si pagaste tarde y la referencia del recibo.',
        ],
      },
    ],
    faqs: [
      { q: '¿Cada cuánto declaro IVA?', a: 'Lo ves y confirmas en Impuestos › Configuración. Es bimestral o cuatrimestral; el sistema te sugiere una según tus ingresos y tu contador la confirma en Datos fiscales.' },
      { q: '¿Qué hago si el IVA no me cuadra?', a: 'Abre cada movimiento en "¿De dónde sale?" y revisa la sección de conciliación con tu contabilidad. Si hay diferencias, consulta con tu contador.' },
      { q: '¿Quién puede registrar presentación y pago?', a: 'Propietario, Administrador y Contador. Solo lectura puede ver.' },
      { q: '¿No tengo que declarar IVA?', a: 'Si tu negocio no está marcado como responsable de IVA, Impuestos te lo indica con el aviso "No declaras IVA".' },
    ],
    links: [
      { label: 'IVA del periodo', route: 'taxes-iva' },
      { label: 'Calendario tributario', route: 'taxes-calendar' },
      { label: 'Datos fiscales', route: 'settings-fiscal' },
    ],
  },
  {
    slug: 'impuestos-retencion-en-la-fuente',
    module: 'Impuestos',
    title: 'Declarar la retención en la fuente del mes',
    summary: 'Lo que les descontaste a tus proveedores al pagarles y que debes pagarle a la DIAN.',
    icon: HandCoins,
    roles: [...WRITERS],
    feature: 'accounting',
    paths: ['/impuestos/retenciones'],
    keywords: ['retefuente', 'retencion en la fuente', 'formulario 350', 'agente de retencion', 'reteiva', 'retenciones del mes'],
    sections: [
      {
        title: 'Paso a paso',
        steps: [
          'Entra a Impuestos › Retenciones del mes (con el modo contador se llama "Retención · formulario 350").',
          'Elige el mes. Verás cuánto retuviste por renta y por IVA, y el detalle "¿A quién le retuviste?" por comprobante.',
          'Toca "Borrador en PDF" o "Excel para tu contador".',
          'Después de presentar y pagar en la DIAN, registra la presentación y el pago con los botones de "Tu declaración".',
        ],
        example: 'Compraste $1.000.000 a un proveedor y retuviste 2,5 %: pagas $25.000 a la DIAN.',
        tip: 'Si no hubo retenciones, la pantalla dice que no tienes que presentar el formulario 350. La retención de ICA no va aquí: se declara a tu municipio (ver ReteICA).',
      },
      {
        title: 'No me aparece nada',
        text: 'Si no eres agente de retención verás el aviso "No eres agente de retención". Revisa en Datos fiscales si te corresponde. Las retenciones salen de lo que registras en Compras y gastos.',
      },
    ],
    faqs: [
      { q: '¿Con el Régimen SIMPLE la veo?', a: 'No: con el SIMPLE se ocultan Retenciones e ICA del menú porque van dentro del SIMPLE.' },
      { q: '¿Cada cuánto se declara?', a: 'Cada mes.' },
    ],
    links: [
      { label: 'Retenciones del mes', route: 'taxes-withholding' },
      { label: 'Certificados de retención', route: 'taxes-certificates' },
      { label: 'Compras y gastos', route: 'purchases' },
    ],
  },
  {
    slug: 'impuestos-certificados-retencion',
    module: 'Impuestos',
    title: 'Generar y enviar certificados de retención',
    summary: 'Dale a cada proveedor el certificado de lo que le retuviste: ver, descargar o enviar por correo.',
    icon: FileText,
    roles: [...WRITERS],
    feature: 'accounting',
    paths: ['/impuestos/certificados'],
    keywords: ['certificado de retencion', 'certificados', 'proveedores', 'reteiva', 'retefuente', 'enviar certificado', 'pdf'],
    sections: [
      {
        title: 'Paso a paso',
        steps: [
          'Entra a Impuestos › Certificados.',
          'Elige la pestaña: "Retención en la fuente (anual)" o "Retención de IVA (cada dos meses)".',
          'Elige el "Periodo". Aparece la lista de proveedores a quienes les retuviste.',
          'Toca "Ver" para revisar el certificado, "PDF" para descargarlo o "Enviar" para mandarlo por correo.',
          'Al enviar, confirma o escribe el "Correo del proveedor" y toca "Sí, enviar".',
        ],
        tip: 'Si al certificado le faltan datos verás un aviso amarillo "Le faltan datos al certificado" con lo que debes completar. En "Historial de envíos" queda registro de lo descargado y enviado.',
      },
      {
        title: 'Envío automático',
        text: 'Si en Impuestos › Configuración dejas activo "Enviar solos los certificados de retención", VendeYa los manda a los proveedores que tengan correo. La pantalla muestra el plazo de cada tipo (el de IVA es obligatorio y se entrega después de cada bimestre).',
      },
    ],
    faqs: [
      { q: '¿Para qué le sirve al proveedor?', a: 'Es el soporte para descontar en sus impuestos lo que le retuviste.' },
      { q: '¿Quién puede enviarlos?', a: 'Propietario, Administrador y Contador. Solo lectura puede ver y descargar.' },
    ],
    links: [
      { label: 'Certificados de retención', route: 'taxes-certificates' },
      { label: 'Configuración de impuestos', route: 'taxes-profile' },
    ],
  },
  {
    slug: 'impuestos-retenciones-sufridas',
    module: 'Impuestos',
    title: 'Ver las retenciones que te hicieron tus clientes',
    summary: 'Consulta lo que te descontaron al pagarte y úsalo como anticipo en tus declaraciones.',
    icon: Undo2,
    roles: [...WRITERS, 'READONLY'],
    feature: 'accounting',
    paths: ['/impuestos/retenciones-sufridas'],
    keywords: ['retenciones sufridas', 'me retuvieron', 'te retuvieron', 'anticipo', 'casilla 85', 'certificado del cliente'],
    sections: [
      {
        title: 'Paso a paso',
        steps: [
          'Entra a Impuestos › Te retuvieron (modo contador: "Retenciones sufridas").',
          'Elige el "Periodo".',
          'Mira las tarjetas con el total "De renta", "De IVA" y "De ICA" y cómo se usa cada una.',
          'Revisa la tabla "Por cliente" y los "Movimientos".',
          'Toca "Excel" si quieres bajar el detalle para tu contador.',
        ],
        tip: 'Pídele a cada cliente su certificado de retención: es el soporte para descontar. La retención de IVA solo se puede descontar en el periodo en que te la hicieron o en los dos siguientes; si no la usas a tiempo se pierde.',
      },
      {
        title: 'Cómo se usan',
        text: 'La de renta se descuenta en tu declaración de renta del año; la de IVA, en tu declaración de IVA (casilla 85); la de ICA, en tu declaración de industria y comercio del municipio. Son un anticipo: no las pierdes, las descuentas.',
      },
    ],
    faqs: [
      { q: '¿De dónde salen los datos?', a: 'De las retenciones que quedan registradas en tus ventas y en tu contabilidad.' },
      { q: '¿Cómo registro una retención nueva?', a: 'Al facturar a una empresa que te retiene, activa "Mi cliente es empresa y me practica retenciones" en la factura; el valor aparece aquí cuando queda contabilizado.' },
    ],
    links: [
      { label: 'Retenciones que te practicaron', route: 'taxes-suffered' },
      { label: 'IVA del periodo', route: 'taxes-iva' },
    ],
  },
  {
    slug: 'impuestos-calendario-tributario',
    module: 'Impuestos',
    title: 'Usar el calendario tributario',
    summary: 'Cuándo vence cada declaración según el último dígito de tu NIT, y los avisos por correo.',
    icon: CalendarDays,
    roles: [...WRITERS, 'READONLY'],
    feature: 'accounting',
    paths: ['/impuestos/calendario'],
    keywords: ['calendario tributario', 'vencimientos', 'fechas', 'nit', 'avisos', 'declaraciones', 'cuando vence'],
    sections: [
      {
        title: 'Paso a paso',
        steps: [
          'Entra a Impuestos › Calendario.',
          'Elige el "Año" arriba a la derecha.',
          'Cambia entre "Por fecha" (lista en orden de vencimiento) y "Por obligación" (agrupado por impuesto).',
          'Cada fila muestra la fecha, la obligación, el periodo y el valor estimado si ya hay.',
        ],
        tip: 'Te avisamos por correo 10, 5 y 1 día antes de cada vencimiento. Puedes agregar hasta 5 correos (por ejemplo el de tu contador) en Impuestos › Configuración › "Correos adicionales para los avisos".',
      },
      {
        title: 'Si faltan fechas',
        text: 'Si ves "Aún no está cargado el calendario de este año" o "Fechas por cargar" para alguna ciudad, esas fechas todavía no están disponibles en VendeYa: consúltalas con tu contador o en la DIAN o tu municipio. Si ves "No tienes obligaciones este año", revisa que tus datos tributarios estén completos.',
      },
    ],
    faqs: [
      { q: '¿Por qué mis fechas dependen del NIT?', a: 'Porque la DIAN fija el vencimiento según el último dígito del NIT.' },
      { q: '¿Quién recibe los avisos?', a: 'Los dueños y administradores, más los correos adicionales que agregues.' },
    ],
    links: [
      { label: 'Calendario tributario', route: 'taxes-calendar' },
      { label: 'Configuración de impuestos', route: 'taxes-profile' },
    ],
  },
  {
    slug: 'impuestos-configuracion-perfil-tributario',
    module: 'Impuestos',
    title: 'Configurar tu perfil tributario y los avisos',
    summary: 'Qué datos usa Impuestos, dónde se cambian y cómo activar avisos y envío automático de certificados.',
    icon: Settings2,
    roles: [...WRITERS],
    feature: 'accounting',
    paths: ['/impuestos/configuracion'],
    keywords: ['perfil tributario', 'datos fiscales', 'periodicidad', 'avisos', 'correos', 'regimen', 'establecimientos', 'sedes', 'ingresos del año anterior', 'certificados automaticos'],
    sections: [
      {
        title: 'Qué verás',
        text: 'En Impuestos › Configuración hay un resumen de tus datos fiscales (NIT, régimen, municipio, si eres agente de retención, INC, bolsas…). Esos datos se editan una sola vez en Configuración › Datos fiscales; aquí tienes el botón para ir. También ves tus establecimientos (sedes) con su ciudad y actividad, que definen el ICA.',
      },
      {
        title: 'Avisos y certificados',
        steps: [
          'En la tarjeta "Avisos y certificados" agrega "Correos adicionales para los avisos" (hasta 5).',
          'Activa o desactiva "Enviar solos los certificados de retención".',
          'Toca "Guardar avisos".',
        ],
      },
      {
        title: 'Periodicidad del IVA',
        text: 'Si eres responsable de IVA verás "¿Cada cuánto declaras IVA?" con una sugerencia (bimestral o cuatrimestral). Se confirma en Datos fiscales ("Confirmar en Datos fiscales"), preferiblemente con tu contador. Si no eres responsable verás "No declaras IVA".',
      },
      {
        title: 'Ingresos del año anterior',
        text: 'Si aparece la tarjeta con "Ingresos brutos de [año]", escribe el valor y toca "Guardar ingresos". Normalmente lo hace el contador; ayuda a sugerir periodicidad y obligaciones.',
      },
    ],
    faqs: [
      { q: '¿Por qué no puedo editar el NIT aquí?', a: 'Porque los datos fiscales tienen una sola fuente: Configuración › Datos fiscales. Así no se piden dos veces.' },
      { q: '¿Y si solo tengo acceso de lectura?', a: 'Verás el aviso "Tienes acceso de solo lectura" y no podrás guardar cambios.' },
    ],
    links: [
      { label: 'Configuración de impuestos', route: 'taxes-profile' },
      { label: 'Datos fiscales', route: 'settings-fiscal' },
      { label: 'Sedes', route: 'settings-locations' },
    ],
  },
  {
    slug: 'impuestos-ica-por-ciudad',
    module: 'Impuestos',
    title: 'Liquidar el ICA de tu municipio',
    summary: 'Revisa el ICA de cada ciudad donde tienes sedes y baja el borrador para presentarlo.',
    icon: Building2,
    roles: [...WRITERS],
    feature: 'accounting',
    paths: ['/impuestos/ica'],
    keywords: ['ica', 'industria y comercio', 'municipio', 'ciudad', 'avisos y tableros', 'bomberil', 'ciiu', 'tarifa por mil', 'sedes'],
    sections: [
      {
        title: 'Antes de empezar',
        text: 'El ICA se calcula por ciudad con lo que vendió cada sede y la tarifa de su actividad (CIIU). Por eso cada sede debe tener su municipio y actividad: en Impuestos › Configuración o en Configuración › Sedes. Si falta, verás "Registra tus establecimientos" con el botón "Completar mis sedes".',
      },
      {
        title: 'Paso a paso',
        steps: [
          'Entra a Impuestos › ICA por ciudad.',
          'Elige la "Ciudad" y el periodo.',
          'Lee la liquidación paso a paso: ingresos, tarifa, avisos y tableros, sobretasa bomberil y retenciones que te hicieron, hasta "Le pagas a la ciudad" o "Te queda a favor".',
          'Toca "Borrador en PDF" y entrégaselo a tu contador.',
          'Cuando presentes en tu municipio y pagues, registra la presentación y el pago en "Tu declaración".',
        ],
        example: 'Vendiste $10.000.000 en Bogotá con tarifa de 11,04 por mil: el ICA es $110.400.',
      },
      {
        title: 'Avisos que puedes ver',
        text: '"Ciudad sin investigar: datos por cargar" significa que aún no tenemos la tarifa, el calendario o el formulario de esa ciudad: pídele la tarifa a tu contador. "Datos de la ciudad por validar con tu contador" significa que él debe confirmarlos antes de declarar. "Ingresos sin sede" te dice que parte de tus ventas no está asignada a una ciudad.',
      },
    ],
    faqs: [
      { q: '¿Por qué no veo ICA en el menú?', a: 'Si estás en el Régimen SIMPLE el ICA va dentro del anticipo del SIMPLE y se oculta.' },
      { q: '¿El régimen de ICA ("Sugerido · por confirmar") qué es?', a: 'Es cómo declaras en esa ciudad (periodicidad y régimen). Tu contador lo confirma; mientras tanto es una sugerencia.' },
      { q: '¿Puedo confiar en las tarifas?', a: 'Las que dicen "por validar" no están verificadas contra la norma oficial: confírmalas con tu contador.' },
    ],
    links: [
      { label: 'ICA por ciudad', route: 'taxes-ica' },
      { label: 'ReteICA que practicas', route: 'taxes-reteica' },
      { label: 'Sedes', route: 'settings-locations' },
    ],
  },
  {
    slug: 'impuestos-reteica',
    module: 'Impuestos',
    title: 'Declarar la ReteICA que practicas a tus proveedores',
    summary: 'La retención de ICA que descuentas al pagar compras y que se declara en la ciudad.',
    icon: Wallet,
    roles: [...WRITERS],
    feature: 'accounting',
    paths: ['/impuestos/reteica'],
    keywords: ['reteica', 'retencion de ica', 'por mil', 'proveedores', 'municipio', 'tarifa de la ciudad', 'compras'],
    sections: [
      {
        title: 'Paso a paso',
        steps: [
          'Entra a Impuestos › ReteICA que practicas.',
          'Elige la "Ciudad" y el periodo.',
          'Lee la tarjeta "Regla de [ciudad]": tarifa fija por mil, o tarifa según la actividad de cada proveedor.',
          'Si compara tu tarifa en Compras con la de la ciudad y no coinciden, aparece un aviso con el botón "Usar X por mil en Compras" para alinearla.',
          'Revisa el detalle "¿A quién le retuviste?" y toca "Borrador en PDF".',
          'Presenta y paga en tu municipio, y registra la presentación y el pago.',
        ],
      },
      {
        title: 'Si no practicas ReteICA',
        text: 'Verás "No practicas ReteICA". Si eso cambió, actívalo en Compras y gastos › Configuración. Si no hubo retenciones en el periodo, no tienes que presentar la declaración.',
      },
    ],
    faqs: [
      { q: '¿La ReteICA va en el SIMPLE?', a: 'Si practicas ReteICA, esa declaración sigue aunque estés en el SIMPLE.' },
      { q: '¿Qué diferencia hay con "ICA por ciudad"?', a: 'El ICA es lo que tú pagas por tus ventas; la ReteICA es lo que retienes a otros al pagarles.' },
    ],
    links: [
      { label: 'ReteICA que practicas', route: 'taxes-reteica' },
      { label: 'Configuración de Compras', route: 'purchases-settings' },
      { label: 'ICA por ciudad', route: 'taxes-ica' },
    ],
  },
  {
    slug: 'impuestos-impuesto-al-consumo',
    module: 'Impuestos',
    title: 'Impuesto al consumo para restaurantes y bares',
    summary: 'Cómo ver el 8 % de comidas y bebidas y declararlo cada dos meses en el formulario 310.',
    icon: UtensilsCrossed,
    roles: [...WRITERS],
    feature: 'accounting',
    paths: ['/impuestos/consumo'],
    keywords: ['inc', 'impuesto al consumo', 'restaurante', 'cafeteria', 'bar', 'formulario 310', 'comidas y bebidas', '8%', 'franquicia'],
    sections: [
      {
        title: 'Quién lo cobra',
        text: 'Restaurantes, cafeterías, bares y similares cobran 8 % de impuesto al consumo, en lugar de IVA, sobre las comidas y bebidas que venden. La pantalla explica quién es responsable: las empresas que venden comidas y bebidas siempre; las personas naturales según sus ingresos del año anterior o si tienen más de un local. Debajo te dice si tú "Eres responsable" o "No eres responsable".',
      },
      {
        title: 'Activarlo y declararlo',
        steps: [
          'Si aparece "No tienes impuesto al consumo", entra a Datos fiscales y marca que eres responsable del INC (el aviso trae el enlace).',
          'Vende como siempre: los productos con impuesto al consumo suman a este formulario desde tus pedidos y facturas.',
          'Entra a Impuestos › Impuesto al consumo y elige el bimestre.',
          'Revisa el resumen y el detalle "Ventas con impuesto al consumo o bolsas".',
          'Toca "Borrador en PDF" (formulario 310), preséntalo y registra la presentación y el pago.',
        ],
        example: 'Vendiste $5.000.000 de comidas con el 8 % de consumo incluido en tu precio: el impuesto va separado de tu ingreso para declararlo.',
      },
      {
        title: 'Con el régimen SIMPLE',
        text: 'El impuesto al consumo de comidas y bebidas se suma a tu anticipo del SIMPLE (formulario 2593) y no va en el 310. Las bolsas plásticas sí se declaran en el 310.',
      },
    ],
    faqs: [
      { q: '¿Cada cuánto se declara?', a: 'Cada dos meses (bimestral).' },
      { q: '¿Por qué no me aparece el menú?', a: 'Aparece si eres responsable de INC o tienes activado el impuesto a las bolsas.' },
      { q: '¿Y si soy franquicia?', a: 'La pantalla tiene una nota sobre franquicias: consúltala con tu contador.' },
    ],
    links: [
      { label: 'Impuesto al consumo', route: 'taxes-inc' },
      { label: 'Bolsas plásticas', route: 'taxes-bags' },
      { label: 'Datos fiscales', route: 'settings-fiscal' },
    ],
  },
  {
    slug: 'impuestos-bolsas-plasticas',
    module: 'Impuestos',
    title: 'Impuesto a las bolsas plásticas',
    summary: 'Activa el impuesto, cuéntalo en tus ventas y declara las bolsas cada dos meses.',
    icon: ShoppingBag,
    roles: [...WRITERS],
    feature: 'accounting',
    paths: ['/impuestos/bolsas'],
    keywords: ['bolsas', 'bolsas plasticas', 'impuesto a las bolsas', 'tarifa por bolsa', 'formulario 310'],
    sections: [
      {
        title: 'Activarlo',
        steps: [
          'Entra a Impuestos › Bolsas plásticas. Si ves "No tienes activado el impuesto de bolsas", toca "Activarlo en Datos fiscales".',
          'Activa la opción de bolsas plásticas y guarda.',
        ],
      },
      {
        title: 'Registrar las bolsas y declarar',
        steps: [
          'Registra las bolsas que entregas en cada venta: en el punto de venta (contador "Bolsas") y en los pedidos.',
          'En Impuestos › Bolsas plásticas elige el bimestre y revisa el total y la fórmula (bolsas por tarifa).',
          'Mira "¿De dónde salen?" para ver cada venta con sus bolsas.',
          'Se declara junto con el impuesto al consumo: toca el enlace "ver el formulario 310 del bimestre".',
        ],
        example: 'Entregaste 200 bolsas y la tarifa del año es $73 por bolsa: el impuesto es $14.600.',
        tip: 'El impuesto no se suma solo al precio de la venta. Para cobrárselo al cliente, crea un producto "Bolsa plástica" con el valor de la tarifa y véndelo junto con la compra, o inclúyelo en tus precios.',
      },
    ],
    faqs: [
      { q: '¿Cuál es la tarifa?', a: 'La pantalla muestra la "Tarifa" del año por bolsa. Si dice "Falta la tarifa del año", aún no está cargada: consúltala con tu contador.' },
      { q: '¿Tengo que ser responsable de INC?', a: 'No. Las bolsas plásticas pagan su propio impuesto aunque no seas responsable de INC.' },
    ],
    links: [
      { label: 'Bolsas plásticas', route: 'taxes-bags' },
      { label: 'Impuesto al consumo', route: 'taxes-inc' },
      { label: 'Datos fiscales', route: 'settings-fiscal' },
    ],
  },
  {
    slug: 'impuestos-regimen-simple',
    module: 'Impuestos',
    title: 'Anticipos y declaración anual del régimen SIMPLE',
    summary: 'Si estás en el SIMPLE: el anticipo cada dos meses y la declaración del año.',
    icon: BadgePercent,
    roles: [...WRITERS],
    feature: 'accounting',
    paths: ['/impuestos/simple'],
    keywords: ['simple', 'regimen simple', 'anticipo', 'formulario 2593', 'formulario 260', 'declaracion anual', 'grupo del simple', 'ica consolidado'],
    sections: [
      {
        title: 'Cómo funciona',
        text: 'El SIMPLE reúne renta, ICA y consumo en un solo pago: un anticipo cada dos meses y una declaración al año que descuenta esos anticipos. Si no estás en el SIMPLE, la pantalla dice "Tu negocio no está en el Régimen SIMPLE" y te lleva a Datos fiscales para cambiarlo.',
      },
      {
        title: 'Paso a paso',
        steps: [
          'Entra a Impuestos › Régimen SIMPLE.',
          'Elige la pestaña "Anticipo bimestral" (formulario 2593) o "Declaración del año" (formulario 260).',
          'Revisa tu grupo del SIMPLE. Si ves "Falta tu grupo del SIMPLE", complétalo en tus datos fiscales.',
          'Mira el cálculo, el "ICA de cada ciudad (va dentro del anticipo)" y los "Anticipos del año".',
          'Toca "Borrador en PDF" y revísalo con tu contador.',
          'Presenta en la DIAN y registra la presentación y el pago.',
        ],
        tip: 'Algunas personas naturales no pagan anticipos: la pantalla lo avisa con "No pagas anticipos" y solo presentas la declaración anual. Si ves "Fecha por cargar", el calendario de la declaración anual aún no está cargado.',
      },
      {
        title: 'Qué cambia en el menú',
        text: 'Con el SIMPLE se ocultan Retenciones e ICA por ciudad, y el IVA se declara una vez al año. Si practicas ReteICA, esa declaración sigue en su pantalla.',
      },
    ],
    faqs: [
      { q: '¿VendeYa presenta mi SIMPLE?', a: 'No. Prepara el borrador; tú o tu contador presentan en la DIAN y luego lo registras aquí.' },
      { q: '¿Dónde se pone que estoy en el SIMPLE?', a: 'En Configuración › Datos fiscales (campo del régimen tributario).' },
    ],
    links: [
      { label: 'Régimen SIMPLE', route: 'taxes-simple' },
      { label: 'Datos fiscales', route: 'settings-fiscal' },
      { label: 'Calendario tributario', route: 'taxes-calendar' },
    ],
  },
];
