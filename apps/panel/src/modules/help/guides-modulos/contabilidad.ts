import {
  Ban,
  BarChart3,
  BookOpenCheck,
  CalendarCheck,
  FileCheck2,
  FileMinus,
  FilePlus2,
  FileUp,
  HandCoins,
  Landmark,
  ListTree,
  Network,
  PackageCheck,
  PackageOpen,
  Settings2,
  ShieldCheck,
  ShoppingCart,
  TrendingUp,
  Undo2,
  Users,
  Wallet,
  WalletCards,
  Workflow,
} from 'lucide-vue-next';
import type { Guide } from '../search';

/**
 * Guías de Compras y gastos y de Contabilidad, una por acción. Los textos salen de las pantallas reales de
 * `modules/purchases` y `modules/accounting`; si cambias una etiqueta allá, cámbiala aquí.
 */

const ESCRIBEN = ['OWNER', 'ADMIN', 'ACCOUNTANT'] as const;
const VEN_COMPRAS = ['OWNER', 'ADMIN', 'ACCOUNTANT', 'READONLY'] as const;

export const CONTABILIDAD_GUIDES: Guide[] = [
  // ───────────────────────── Compras y gastos ─────────────────────────
  {
    slug: 'registrar-compra-proveedor',
    module: 'Compras y gastos',
    title: 'Registrar una compra a un proveedor',
    summary: 'Copia los datos de la factura de tu proveedor y deja que VendeYa calcule IVA, retenciones y lo que debes.',
    icon: ShoppingCart,
    roles: [...ESCRIBEN],
    feature: 'accounting',
    paths: ['/compras/nueva'],
    keywords: ['compra', 'factura de compra', 'proveedor', 'mercancia', 'iva', 'retencion', 'registrar compra', 'cuenta por pagar'],
    sections: [
      {
        title: 'Paso a paso',
        steps: [
          'Entra a Compras y gastos y toca "Registrar compra".',
          'En "Proveedor" búscalo por nombre o documento. Si no existe, créalo ahí mismo (mira la guía "Crear y consultar proveedores").',
          'Escribe el "Número de la factura", la "Sede donde llega", la "Fecha de la factura" y la "Fecha de vencimiento" (cuándo le tienes que pagar; si la dejas vacía son 30 días). El "CUFE" es opcional.',
          'En "Lo que compraste" elige el tipo de cada línea: "Producto" (del catálogo, entra al inventario) o "Gasto o servicio" (por ejemplo, un mantenimiento). Escribe cantidad, "Costo unitario sin IVA", "Descuento" e "IVA".',
          'Para sumar otra línea toca "+ Producto" o "+ Gasto o servicio".',
          'Si la mercancía todavía no llega, enciende "La mercancía aún no ha llegado". Queda "por recibir" hasta que alguien confirme que llegó.',
          'Si quieres, adjunta la factura (PDF, XML o foto) con "Adjuntar la factura".',
          'Mira el cuadro "Resumen" de la derecha: se calcula solo mientras escribes. Cuando todo esté bien, toca "Registrar compra".',
        ],
        example: 'compras $500.000 + IVA $95.000: la factura es de $595.000. Si eres agente de retención, el Resumen te muestra la retención sugerida (por ejemplo $12.500) y "Le quedas debiendo" $582.500.',
        tip: 'Si te llegó la factura electrónica en XML o ZIP, es más rápido cargarla (guía "Cargar la factura electrónica de un proveedor") y registrar la compra desde ahí.',
      },
      {
        title: 'Retenciones y el resumen',
        text: 'Las "Retenciones sugeridas" aparecen solo si eres agente de retención (eso se configura en Configuración › Datos fiscales). Si no quieres aplicarlas en esta compra, marca "No aplicar retenciones en esta compra". Si el proveedor es persona natural no responsable de IVA y la factura no tiene CUFE, aparece el aviso "Este proveedor no factura": al registrar te ofrecen crear el documento soporte.',
      },
      {
        title: 'Si sale un error',
        text: 'Si ya habías registrado esa misma factura, te aparece el aviso con el enlace "Ver la compra" para que no la dupliques. Los campos con error salen marcados en rojo: corrígelos y toca de nuevo "Registrar compra".',
      },
    ],
    faqs: [
      { q: '¿Quién puede registrar compras?', a: 'El Propietario, el Administrador y el Contador. El rol de solo lectura puede ver las compras, y el Bodeguero solo recibe mercancía.' },
      { q: '¿La compra mueve el inventario?', a: 'Sí, las líneas tipo "Producto" suman unidades al inventario de la sede cuando la mercancía llega. Las líneas de "Gasto o servicio" no mueven inventario.' },
      { q: '¿Qué hago si la compra quedó mal?', a: 'Abre la compra y usa "Anular" (guía "Anular una compra"), o "Nota crédito" si es una devolución o un descuento. Luego la registras de nuevo.' },
      { q: '¿Desde qué plan está?', a: 'Compras y gastos viene con la contabilidad, en los planes Pro y Distribuidor.' },
    ],
    links: [
      { label: 'Registrar compra', route: 'purchase-new' },
      { label: 'Facturas de compra', route: 'purchase-invoices' },
      { label: 'Proveedores', route: 'purchases-suppliers' },
    ],
  },
  {
    slug: 'recibir-mercancia-compra',
    module: 'Compras y gastos',
    title: 'Recibir la mercancía de una compra',
    summary: 'Cuando llega el pedido, confirma que llegó para que las unidades entren al inventario.',
    icon: PackageCheck,
    roles: ['OWNER', 'ADMIN', 'ACCOUNTANT', 'WAREHOUSE'],
    feature: 'accounting',
    paths: ['/compras/por-recibir'],
    keywords: ['recibir', 'mercancia', 'por recibir', 'bodega', 'llego el pedido', 'entrada', 'inventario'],
    sections: [
      {
        title: 'Paso a paso',
        steps: [
          'En Compras y gastos entra a "Por recibir" (se llama "Mercancía por recibir"). Ahí salen las compras registradas con "La mercancía aún no ha llegado".',
          'Cada tarjeta muestra el proveedor, el número de factura, la sede y los productos con sus cantidades. Revisa que lo que llegó coincide.',
          'Toca "Recibí la mercancía".',
          'Confirma en la ventana "¿Llegó la mercancía de…?" con "Sí, llegó". Las unidades entran al inventario de la sede.',
        ],
        tip: 'También puedes hacerlo desde el detalle de la compra, con el botón "Recibí la mercancía".',
      },
      {
        title: 'Quién puede hacerlo',
        text: 'El Bodeguero ve solo "Mercancía por recibir" y "Caja menor". El Propietario, el Administrador y el Contador también pueden recibir. Un usuario de solo lectura puede ver la lista pero no confirmar.',
      },
    ],
    faqs: [
      { q: '¿Qué pasa si llegó incompleta?', a: 'La pantalla no permite recibir cantidades parciales: confirma cuando llegue todo, o registra una nota crédito al proveedor por lo que falta (guía "Registrar una nota crédito a un proveedor").' },
      { q: '¿Se puede deshacer?', a: 'No hay botón para deshacerlo. Si te equivocaste, anula la compra desde su detalle (guía "Anular una compra").' },
      { q: 'No aparece nada en la lista.', a: 'Solo salen las compras registradas con "La mercancía aún no ha llegado". Si dice "Nada por recibir", no hay pedidos pendientes.' },
    ],
    links: [
      { label: 'Mercancía por recibir', route: 'purchases-receive' },
      { label: 'Facturas de compra', route: 'purchase-invoices' },
    ],
  },
  {
    slug: 'registrar-gasto',
    module: 'Compras y gastos',
    title: 'Registrar un gasto (arriendo, servicios, transporte)',
    summary: 'En menos de un minuto: cuánto, en qué, y si ya lo pagaste o lo debes. También desde el celular.',
    icon: Wallet,
    roles: [...ESCRIBEN],
    feature: 'accounting',
    paths: ['/compras/gastos'],
    keywords: ['gasto', 'arriendo', 'servicios publicos', 'luz', 'agua', 'transporte', 'papeleria', 'recibo', 'foto del recibo', 'a credito'],
    sections: [
      {
        title: 'Paso a paso',
        steps: [
          'En Compras y gastos toca "Registrar gasto" (o entra a "Gastos" y usa el mismo botón).',
          'En "¿Cuánto pagaste?" escribe el valor con IVA incluido, como dice el recibo.',
          'En "¿En qué gastaste?" elige la categoría: Arriendo, Servicios públicos, Internet y teléfono, Publicidad, Transporte, Mantenimiento, Honorarios, Papelería, Aseo u Otros.',
          'Si quieres, escribe una "Descripción" y revisa la "Fecha" (no puede ser futura).',
          'En "¿Ya lo pagaste?" elige "Sí, ya lo pagué" o "No, lo debo (a crédito)".',
          'Si ya lo pagaste, elige con qué: por medio de pago (efectivo, transferencia, tarjeta, Nequi, Daviplata o Bre-B) o toca "Elegir una cuenta específica (banco o billetera)". El "Proveedor" es opcional.',
          'Si lo debes, el proveedor es obligatorio y puedes poner "¿Cuándo lo pagas?" (si la dejas vacía son 30 días). Después lo pagas desde "Por pagar".',
          'Opcional: toma o elige la "Foto del recibo". Con "Más datos (IVA, número de factura, sede)" puedes indicar el IVA incluido, el número de factura y la sede.',
          'Toca "Guardar gasto de $…". Verás "Gasto registrado" y las opciones "Registrar otro" o "Ver el gasto".',
        ],
        example: 'arriendo del local de $1.200.000 pagado por transferencia: eliges Arriendo, "Sí, ya lo pagué", Transferencia bancaria. Queda como gasto pagado del mes.',
      },
      {
        title: 'Leer la foto con IA',
        text: 'Después de subir la foto del recibo puedes tocar "Leer la foto con IA" para que llene los datos. Si tu plan no incluye IA verás el candado del plan en su lugar. Revisa siempre lo que llenó antes de guardar.',
      },
    ],
    faqs: [
      { q: '¿Y si el gasto se paga de la caja menor?', a: 'Se registra desde Caja menor, no desde aquí (guía "Manejar la caja menor").' },
      { q: '¿Cómo pago un gasto que dejé a crédito?', a: 'En "Por pagar" busca al proveedor y toca "Pagar" (guía "Pagarle a un proveedor").' },
      { q: '¿Dónde veo todos los gastos?', a: 'En Compras y gastos › "Gastos": puedes buscar por número de factura y filtrar entre pagadas y por pagar.' },
    ],
    links: [
      { label: 'Registrar gasto', route: 'expense-new' },
      { label: 'Gastos', route: 'purchases-expenses' },
      { label: 'Por pagar', route: 'purchases-payables' },
    ],
  },
  {
    slug: 'pagarle-a-proveedor',
    module: 'Compras y gastos',
    title: 'Pagarle a un proveedor (cuentas por pagar)',
    summary: 'Mira lo que debes, qué vence primero y registra el pago o un abono, de una o de varias facturas.',
    icon: HandCoins,
    roles: [...ESCRIBEN],
    feature: 'accounting',
    paths: ['/compras/por-pagar'],
    keywords: ['pagar', 'pago a proveedor', 'abono', 'cuentas por pagar', 'vencidas', 'por pagar', 'edades', 'antiguedad', 'excel', 'cartera de proveedores'],
    sections: [
      {
        title: 'Ver lo que debes',
        steps: [
          'En Compras y gastos entra a "Por pagar". Arriba ves tres totales: "Total por pagar", "Vence esta semana" y "Vencidas".',
          'En la pestaña "Por proveedor" ves cada proveedor con su saldo. Con el filtro puedes elegir "Todas", "Vencen esta semana" o "Vencidas".',
          'Toca el nombre de un proveedor para ver sus facturas, pagos, notas crédito e historial.',
        ],
      },
      {
        title: 'Registrar un pago',
        steps: [
          'Toca "Pagar" en la fila del proveedor (o en su ficha, o en el detalle de una compra).',
          'En "Facturas por pagar" marca las que pagas. Para abonar solo una parte, cambia el valor de esa factura.',
          'Revisa la "Fecha del pago" (no puede ser futura) y, si quieres, la "Referencia" (número de la transferencia).',
          'Elige de dónde sale la plata: por medio de pago o con "Elegir una cuenta específica (banco o billetera)".',
          'Mira el "Total a pagar" y toca "Registrar pago".',
        ],
        example: 'le debes $1.000.000 a un proveedor en dos facturas de $600.000 y $400.000. Marcas ambas y pagas por transferencia: el total del pago es $1.000.000 y su saldo queda en cero. Si solo abonas $300.000 a la primera, le quedan $300.000 en esa factura.',
      },
      {
        title: 'Antigüedad de la deuda (edades)',
        text: 'La pestaña "Antigüedad (edades)" muestra cuánto llevan vencidas las deudas. Elige la "Fecha de corte" y, si quieres el listado en una hoja de cálculo, toca "Descargar Excel".',
      },
    ],
    faqs: [
      { q: '¿Puedo pagar varias facturas del mismo proveedor a la vez?', a: 'Sí. En la ventana de pago marcas todas las que quieras y se registra un solo pago.' },
      { q: '¿Qué pasa si pago de más?', a: 'La ventana te avisa en la factura con error y no deja registrar el pago hasta que corrijas el valor.' },
      { q: '¿Quién puede pagar?', a: 'El Propietario, el Administrador y el Contador. El rol de solo lectura puede mirar las cuentas por pagar, pero no ve el botón "Pagar".' },
    ],
    links: [
      { label: 'Por pagar', route: 'purchases-payables' },
      { label: 'Proveedores', route: 'purchases-suppliers' },
      { label: 'Facturas de compra', route: 'purchase-invoices' },
    ],
  },
  {
    slug: 'cargar-factura-electronica-proveedor',
    module: 'Compras y gastos',
    title: 'Cargar la factura electrónica de un proveedor',
    summary: 'Sube el XML o ZIP que te llegó por correo y regístrala como compra en un clic.',
    icon: FileUp,
    roles: [...ESCRIBEN],
    feature: 'accounting',
    paths: ['/compras/facturas-electronicas'],
    keywords: ['factura electronica', 'xml', 'zip', 'cufe', 'recibidas', 'cargar factura', 'proveedor', 'correo'],
    sections: [
      {
        title: 'Paso a paso',
        steps: [
          'En Compras y gastos entra a "Facturas electrónicas" (o toca "Cargar factura electrónica" en Inicio).',
          'Arrastra a la zona "Arrastra aquí el XML o ZIP de la factura o la nota" los archivos que te envió el proveedor. Puedes subir hasta 10 a la vez, y facturas y notas pueden ir mezcladas. El PDF que viene en el ZIP se ignora.',
          'Verás el resultado: "nuevas", "ya estaban" y "con error". Toca el nombre del proveedor para abrir cada documento.',
          'En el detalle revisa los datos y la tabla "Productos de la factura": en "En tu catálogo" se ve qué producto reconocimos; los que dicen "Por asignar" los eliges después, al registrar.',
          'Toca "Registrar como compra". Se abre el formulario de compra ya lleno ("Borrador desde la factura electrónica"): elige el producto de tu catálogo o márcalo como gasto en las líneas que no reconocimos, y toca "Registrar compra".',
        ],
        tip: 'VendeYa recuerda lo que elijas para la próxima factura del mismo proveedor.',
      },
      {
        title: 'Buscar entre las recibidas',
        text: 'En la lista puedes buscar por NIT o nombre del proveedor y filtrar por tipo de documento, estado y si ya está "Registrada" o "Sin registrar". Si subes dos veces la misma factura, no se duplica: te muestra la que ya tenías.',
      },
    ],
    faqs: [
      { q: '¿Qué formatos acepta?', a: 'XML y ZIP. El PDF suelto no sirve para cargarla.' },
      { q: '¿Sale un aviso en "Revisa estos detalles"?', a: 'Son advertencias de la factura (por ejemplo, un dato que no pudimos leer). Léelas antes de registrar la compra.' },
      { q: '¿Y las notas crédito o débito?', a: 'También se cargan aquí. Mira la guía "Registrar una nota crédito o débito que te envió el proveedor".' },
    ],
    links: [
      { label: 'Facturas electrónicas recibidas', route: 'purchases-received' },
      { label: 'Registrar compra', route: 'purchase-new' },
    ],
  },
  {
    slug: 'responder-factura-electronica-radian',
    module: 'Compras y gastos',
    title: 'Aceptar o reclamar una factura electrónica que te enviaron',
    summary: 'Los pasos ante la DIAN (RADIAN): acuse de recibo, recibí la mercancía, aceptar o reclamar.',
    icon: ShieldCheck,
    roles: [...ESCRIBEN],
    feature: 'eInvoicing',
    keywords: ['radian', 'acuse de recibo', 'aceptar factura', 'reclamar', 'reclamo', 'aceptacion expresa', 'dian', 'titulo valor', 'evento'],
    sections: [
      {
        title: 'Antes de empezar',
        text: 'Estos pasos se envían a la DIAN y no se pueden deshacer. Necesitas la facturación electrónica en tu plan (si no, verás el candado del plan) y ser Propietario, Administrador o Contador. Los demás roles solo ven cuál es el siguiente paso.',
      },
      {
        title: 'Paso a paso',
        steps: [
          'Carga la factura en Compras y gastos › "Facturas electrónicas" y ábrela.',
          'Baja a la tarjeta "Responder a la DIAN (RADIAN)". Ahí ves los pasos ya enviados y el siguiente botón disponible.',
          'Primero toca "Acuse de recibo": confirma que la factura te llegó. No significa que la aceptes.',
          'Cuando llegue la mercancía o el servicio, toca "Recibí la mercancía". Desde ese momento tienes 3 días hábiles para decidir; la pantalla te muestra la fecha límite.',
          'Si todo está bien, toca "Aceptar factura": queda lista para cobro o para negociarse. Después ya no puedes reclamar.',
          'Si algo no está bien, toca "Reclamar", elige el "Motivo del reclamo" (documento con inconsistencias, mercancía no entregada total o parcialmente, o servicio no prestado) y, si quieres, escribe una "Nota".',
          'En cada caso confirma con "Confirmar y enviar".',
        ],
        tip: 'Si pasa el plazo de 3 días hábiles sin que aceptes ni reclames, la pantalla indica que la factura queda aceptada sola.',
      },
      {
        title: 'Notas crédito y débito',
        text: 'Las notas no llevan estos pasos. Si algo no cuadra con una nota, respóndelo en la factura que corrige o habla con el proveedor.',
      },
    ],
    faqs: [
      { q: '¿Tengo que hacer estos pasos para registrar la compra?', a: 'No. Registrar la compra y responder ante la DIAN son cosas separadas; consulta con tu contador cuáles te aplican.' },
      { q: '¿Qué pasa cuando reclamo?', a: 'La factura queda "Reclamada" y el proveedor debe corregirla con una nota.' },
      { q: '¿Puedo saltarme un paso?', a: 'No: el orden es acuse, recibí la mercancía y luego aceptar o reclamar.' },
    ],
    links: [
      { label: 'Facturas electrónicas recibidas', route: 'purchases-received' },
      { label: 'Compras y gastos', route: 'purchases' },
    ],
  },
  {
    slug: 'nota-credito-proveedor',
    module: 'Compras y gastos',
    title: 'Registrar una nota crédito a un proveedor (devolución o descuento)',
    summary: 'Devuelve mercancía o registra un descuento que te hizo el proveedor después de la compra.',
    icon: FileMinus,
    roles: [...ESCRIBEN],
    feature: 'accounting',
    keywords: ['nota credito', 'devolucion', 'devolver mercancia', 'descuento proveedor', 'rebaja', 'proveedor'],
    sections: [
      {
        title: 'Paso a paso',
        steps: [
          'En Compras y gastos › "Compras" abre la factura de compra.',
          'Toca "Nota crédito". (No aparece en gastos ni en compras que aún tienen la mercancía por recibir.)',
          'Escribe el "Número de la nota del proveedor", la "Fecha" y el "Motivo".',
          'Si devuelves mercancía, deja encendido "Devuelvo mercancía": las unidades salen de tu inventario. Apágalo si es solo un descuento en el precio.',
          'En "¿Qué cambia?" escribe, línea por línea, las unidades que devuelves (verás "Puedes devolver hasta…") o el valor sin IVA del descuento (verás "Valor sin IVA disponible").',
          'Si tienes el "CUFE de la nota", agrégalo (es opcional) y toca "Registrar nota crédito".',
        ],
        example: 'compraste 10 cajas a $50.000 y 2 llegaron dañadas: devuelves 2 cajas y la nota baja lo que debes en $100.000 más el IVA correspondiente.',
      },
      {
        title: 'Dónde queda',
        text: 'La nota aparece en el detalle de la compra, en "Pagos y notas crédito", y baja el "Saldo". También la ves en la ficha del proveedor, en "Notas crédito".',
      },
    ],
    faqs: [
      { q: '¿Y si el proveedor me envió la nota crédito electrónica?', a: 'Cárgala en "Facturas electrónicas" y regístrala desde ahí (guía "Registrar una nota crédito o débito que te envió el proveedor").' },
      { q: '¿Puedo devolver más de lo que compré?', a: 'No, la ventana limita la cantidad o el valor a lo disponible de cada línea.' },
      { q: '¿Se puede borrar una nota crédito?', a: 'No hay botón para eso. Si algo quedó mal, consulta con tu contador cómo corregirlo.' },
    ],
    links: [
      { label: 'Facturas de compra', route: 'purchase-invoices' },
      { label: 'Facturas electrónicas recibidas', route: 'purchases-received' },
    ],
  },
  {
    slug: 'nota-credito-debito-recibida',
    module: 'Compras y gastos',
    title: 'Registrar una nota crédito o débito que te envió el proveedor',
    summary: 'Carga el XML de la nota y aplícala a la compra de la factura original.',
    icon: FilePlus2,
    roles: [...ESCRIBEN],
    feature: 'accounting',
    keywords: ['nota credito recibida', 'nota debito', 'cude', 'xml nota', 'factura electronica', 'corregir factura'],
    sections: [
      {
        title: 'Paso a paso',
        steps: [
          'En Compras y gastos › "Facturas electrónicas" sube el XML o ZIP de la nota (puedes subirla junto con la factura).',
          'Ábrela desde la lista: verás la etiqueta de nota crédito o nota débito y, en "Qué corrige esta nota…", la factura a la que se refiere.',
          'Lee el cuadro "Antes de registrarla" si aparece: te dice qué falta (por ejemplo, registrar primero la compra de la factura original).',
          'Para una nota crédito toca "Registrar nota crédito". En la ventana marca las líneas que incluyes, elige a qué línea de la compra corresponde cada una y cuánto devuelve.',
          'Escribe el "Motivo". Enciende "Sacar del inventario lo devuelto" solo si le devolviste mercancía al proveedor; si es un descuento o ajuste de precio, déjalo apagado.',
          'Toca "Registrar nota crédito". El CUDE de la nota queda guardado en Compras.',
        ],
      },
      {
        title: 'Nota débito',
        text: 'Si el proveedor te cobra un valor adicional, toca "Registrar nota débito": se abre el formulario de compra y se registra como una compra nueva relacionada con la factura original.',
      },
    ],
    faqs: [
      { q: '¿Por qué el botón de nota crédito está apagado?', a: 'Porque aún no se puede aplicar: normalmente falta registrar la compra de la factura original. Revisa el cuadro "Antes de registrarla".' },
      { q: '¿Qué pasa si subo la misma nota dos veces?', a: 'No se duplica: te muestra la que ya estaba cargada.' },
    ],
    links: [
      { label: 'Facturas electrónicas recibidas', route: 'purchases-received' },
      { label: 'Facturas de compra', route: 'purchase-invoices' },
    ],
  },
  {
    slug: 'anular-compra',
    module: 'Compras y gastos',
    title: 'Anular una compra o un gasto',
    summary: 'Cuando una compra se registró por error: se anula con motivo y se reversa la contabilidad.',
    icon: Ban,
    roles: [...ESCRIBEN],
    feature: 'accounting',
    keywords: ['anular compra', 'anular gasto', 'error', 'cancelar compra', 'borrar compra', 'reversar compra'],
    sections: [
      {
        title: 'Paso a paso',
        steps: [
          'Abre la compra o el gasto desde Compras y gastos › "Compras" o "Gastos".',
          'Toca "Anular" (arriba a la derecha).',
          'Escribe el "Motivo" (obligatorio) y toca "Anular compra".',
        ],
        text: 'La ventana te explica qué pasa: la mercancía recibida sale del inventario y se reversa la contabilidad. Si la compra tiene pagos, la ventana indica que primero hay que anularlos.',
      },
      {
        title: 'Cómo queda',
        text: 'La compra se queda en la lista marcada como anulada, con su motivo visible en el detalle ("Compra anulada"). No se borra.',
      },
    ],
    faqs: [
      { q: '¿Cuándo uso "Nota crédito" y cuándo "Anular"?', a: 'Usa "Nota crédito" cuando el proveedor te hace una devolución o un descuento real. Usa "Anular" cuando la compra nunca debió registrarse o la registraste con datos equivocados.' },
      { q: '¿Se puede deshacer una anulación?', a: 'No hay botón para deshacerla; registra la compra de nuevo con los datos correctos.' },
    ],
    links: [
      { label: 'Facturas de compra', route: 'purchase-invoices' },
      { label: 'Gastos', route: 'purchases-expenses' },
    ],
  },
  {
    slug: 'proveedores-crear-consultar',
    module: 'Compras y gastos',
    title: 'Crear y consultar proveedores',
    summary: 'Registra a quién le compras, con su documento y régimen, y mira cuánto le debes a cada uno.',
    icon: Users,
    roles: [...ESCRIBEN],
    feature: 'accounting',
    paths: ['/compras/proveedores'],
    keywords: ['proveedor', 'nuevo proveedor', 'nit', 'cedula', 'regimen', 'declara renta', 'retencion', 'cuanto le debo'],
    sections: [
      {
        title: 'Crear un proveedor',
        steps: [
          'En Compras y gastos entra a "Proveedores" y toca "Nuevo proveedor". También puedes crearlo mientras registras una compra.',
          'Elige el "Tipo de documento", escribe el "Número" (si es NIT va sin dígito de verificación: lo calculamos) y el "Nombre o razón social".',
          'Elige el "Tipo de persona", si "¿Declara renta?" y el "Régimen" (míralo en el RUT o en la factura del proveedor).',
          'Opcional: marca sus "Responsabilidades fiscales" y escribe correo y teléfono.',
          'Toca "Crear proveedor". Si ya lo tenías, te aparece "Ya tienes este proveedor" con el botón "Usar" (o "Activar y usar" si estaba desactivado).',
        ],
        tip: 'Con el documento y el régimen VendeYa calcula las retenciones y sabe si necesitas documento soporte. Si no declara renta, la retención es mayor (compras 3,5 % y servicios 6 %).',
      },
      {
        title: 'Consultar cuánto le debes',
        text: 'En "Proveedores" busca por NIT, cédula o nombre. La columna "Le debes" muestra el saldo de cada uno y un aviso rojo si hay valores vencidos. Toca el nombre para ver sus facturas por pagar, pagos, notas crédito e historial.',
      },
    ],
    faqs: [
      { q: '¿Los proveedores son los mismos "Terceros" de Contabilidad?', a: 'Sí. Un proveedor es un tercero con el rol "Proveedor", así que también lo ves en Contabilidad › Terceros.' },
      { q: '¿Quién puede crear proveedores?', a: 'El Propietario, el Administrador y el Contador. Los demás roles solo consultan.' },
    ],
    links: [
      { label: 'Proveedores', route: 'purchases-suppliers' },
      { label: 'Terceros (Contabilidad)', route: 'accounting-third-parties' },
    ],
  },
  {
    slug: 'documento-soporte-compra',
    module: 'Compras y gastos',
    title: 'Emitir un documento soporte (compras a quien no factura)',
    summary: 'Cuando le compras a alguien que no está obligado a facturar, tú generas el documento para poder llevar la compra como costo.',
    icon: FileCheck2,
    roles: [...ESCRIBEN],
    feature: 'eInvoicing',
    paths: ['/compras/documento-soporte'],
    keywords: ['documento soporte', 'no obligado a facturar', 'persona natural', 'dian', 'nota de ajuste', 'compra sin factura'],
    sections: [
      {
        title: 'Antes de empezar',
        text: 'Se transmite a la DIAN con tu facturación electrónica, así que tu plan debe incluirla y debes tener lista tu resolución de documento soporte. Si falta algo, la pantalla te muestra "Aún no puedes emitir documentos soporte" con lo que falta y un enlace para completarlo (Facturación › Resoluciones o la habilitación DIAN).',
      },
      {
        title: 'Paso a paso',
        steps: [
          'En Compras y gastos, grupo "Avanzado", entra a "Documento soporte" y toca "Nuevo documento soporte". Si vienes de una compra que lo sugiere, toca "Crear documento soporte" en el aviso amarillo y vendrá con los datos cargados.',
          'En "¿A quién le compraste?" elige "Proveedor registrado" o "Escribir los datos" (tipo de documento, número, nombre, residencia, y opcionalmente municipio DANE, dirección y correo).',
          'En "¿Qué compraste?" escribe descripción, cantidad, precio unitario en pesos enteros e "Impuesto" (lo normal es "Excluido de IVA"). Con "Agregar línea" sumas más.',
          'Elige la "Fecha de la compra" (no futura) y la "Forma de pago": Efectivo, Transferencia, Tarjeta o A crédito (si es a crédito, la "Fecha de pago" es obligatoria).',
          'Toca "Emitir documento soporte". Se envía a la DIAN.',
        ],
        example: 'le compras $300.000 de tomates a un campesino que no factura: creas el documento soporte con esa línea y la compra puede llevarse como costo.',
      },
      {
        title: 'Seguimiento y correcciones',
        text: 'En la lista ves el estado ante la DIAN de cada documento y puedes abrir su PDF o XML. Si fue rechazado, toca el ícono "Reintentar". En un documento aceptado, "Nota de ajuste" permite corregirlo: devolución parcial, anulación, rebaja o descuento, ajuste de precio u otros.',
      },
    ],
    faqs: [
      { q: '¿Cuándo lo necesito?', a: 'Cuando compras a una persona natural no responsable de IVA que no te da factura. Al registrar la compra, VendeYa te avisa con "Este proveedor no factura".' },
      { q: '¿Quién puede emitirlo?', a: 'Propietario, Administrador y Contador. Los demás roles pueden ver la lista.' },
    ],
    links: [
      { label: 'Documento soporte', route: 'purchases-support-docs' },
      { label: 'Nuevo documento soporte', route: 'support-doc-new' },
      { label: 'Resoluciones de facturación', route: 'einvoicing-resolutions' },
    ],
  },
  {
    slug: 'caja-menor-manejar',
    module: 'Compras y gastos',
    title: 'Manejar la caja menor (fondo, gastos, reembolso y arqueo)',
    summary: 'Un fondo de efectivo por sede: registra cada gasto con su recibo, repón el dinero y haz el arqueo.',
    icon: WalletCards,
    roles: ['OWNER', 'ADMIN', 'ACCOUNTANT', 'WAREHOUSE', 'CASHIER', 'SELLER'],
    feature: 'accounting',
    paths: ['/compras/caja-menor'],
    keywords: ['caja menor', 'fondo', 'arqueo', 'reembolso', 'gastos pequenos', 'recibos', 'efectivo', 'responsable'],
    sections: [
      {
        title: 'Crear el fondo',
        steps: [
          'En Compras y gastos entra a "Caja menor" y toca "Nuevo fondo" (solo Propietario, Administrador y Contador).',
          'Elige la "Sede", un "Nombre", el "Responsable" (quien maneja el efectivo) y el "Monto del fondo".',
          'Indica "¿De dónde sale el dinero del fondo?" y toca "Crear fondo".',
        ],
      },
      {
        title: 'Registrar un gasto',
        steps: [
          'Elige el fondo en las tarjetas. Verás su saldo y cuántos gastos están "por reembolsar".',
          'Toca "Registrar gasto" (lo puede hacer el responsable del fondo o quien administra).',
          'Escribe el "Valor (con IVA)", la "Categoría", la "Fecha" y, si quieres, descripción, IVA y la foto del recibo. Toca "Registrar gasto".',
        ],
        example: 'compras $12.000 de aseo con recibo: el saldo de la caja baja de $200.000 a $188.000 y el gasto queda "Por reembolsar".',
      },
      {
        title: 'Reembolsar y hacer el arqueo',
        steps: [
          'Para reponer el fondo toca "Reembolsar" (solo quien administra; se activa si hay gastos pendientes). Revisa el detalle por categoría, la fecha y de dónde sale el dinero, y confirma con "Reembolsar $…".',
          'Para el arqueo toca "Arqueo", escribe el "Dinero contado" y toca "Registrar arqueo". Te dice si cuadra. Un faltante se registra como gasto y un sobrante como ingreso.',
        ],
      },
    ],
    faqs: [
      { q: '¿Quién ve la caja menor?', a: 'El Cajero, el Vendedor y el Bodeguero ven solo Caja menor (y solo operan si son responsables de un fondo). El Propietario, el Administrador y el Contador ven todo el módulo.' },
      { q: '¿Qué pasa con los gastos al reembolsar?', a: 'Pasan a tu contabilidad por categoría y se repone el dinero del fondo desde la cuenta o el medio de pago que elijas.' },
    ],
    links: [
      { label: 'Caja menor', route: 'purchases-petty-cash' },
      { label: 'Compras y gastos', route: 'purchases' },
    ],
  },
  {
    slug: 'entradas-sin-factura-convertir',
    module: 'Compras y gastos',
    title: 'Convertir una entrada de mercancía en factura de compra',
    summary: 'Para la mercancía que registraste en Inventario antes de usar Compras: crea la factura sin mover el inventario.',
    icon: PackageOpen,
    roles: [...ESCRIBEN],
    feature: 'accounting',
    paths: ['/compras/entradas-sin-factura'],
    keywords: ['entradas sin factura', 'convertir entrada', 'inventario inicial', 'entrada de mercancia', 'provisional'],
    sections: [
      {
        title: 'Paso a paso',
        steps: [
          'En Compras y gastos, grupo "Avanzado", entra a "Entradas sin factura". Ahí salen las entradas de mercancía hechas en Inventario sin factura.',
          'Toca "Convertir" en la entrada que quieras.',
          'Elige o crea el "Proveedor" y escribe el "Número de la factura". Revisa la fecha de la factura y el vencimiento; el "CUFE" es opcional.',
          'Toca "Convertir". Verás "Entrada convertida en factura de compra".',
        ],
        text: 'El inventario no cambia: solo se crea la compra para saber cuánto le debes al proveedor y se corrige la contabilidad (se quita el registro provisional de la entrada). El costo se toma sin IVA.',
      },
    ],
    faqs: [
      { q: '¿Por qué mi lista dice "Todo convertido"?', a: 'Porque no hay entradas pendientes de factura. Es lo normal si siempre registras la mercancía desde Compras.' },
    ],
    links: [
      { label: 'Entradas sin factura', route: 'purchases-unlinked' },
      { label: 'Proveedores', route: 'purchases-suppliers' },
    ],
  },
  {
    slug: 'retenciones-y-categorias-compras',
    module: 'Compras y gastos',
    title: 'Ajustar retenciones y categorías de gasto',
    summary: 'Define la ReteICA que practicas y a qué cuenta contable va cada categoría de gasto.',
    icon: Settings2,
    roles: [...ESCRIBEN],
    feature: 'accounting',
    paths: ['/compras/configuracion'],
    keywords: ['retenciones', 'reteica', 'retefuente', 'reteiva', 'categorias de gasto', 'uvt', 'agente de retencion', 'configuracion tributaria'],
    sections: [
      {
        title: 'Qué puedes cambiar aquí',
        text: 'En Compras y gastos, grupo "Avanzado", entra a "Retenciones y categorías" (en modo contador se llama "Configuración tributaria"). Si eres agente de retención, agente de ReteIVA o responsable de IVA, eso se edita una sola vez en Configuración › Datos fiscales: aquí solo lo ves en la tarjeta "Retenciones que practicas e IVA".',
      },
      {
        title: 'Paso a paso',
        steps: [
          'En "ReteICA que practicas" escribe la tarifa de tu municipio en "ReteICA (por mil)". Pon 0 si no la practicas.',
          'Si es mayor que 0, escribe las bases mínimas en UVT para compras y para servicios (según tu municipio; 0 significa sin base).',
          'En "Categorías de gasto" elige, para cada categoría, la cuenta a la que llega. Ya vienen configuradas y solo se pueden cambiar si la contabilidad está activada.',
          'Toca "Guardar".',
        ],
        text: 'La tabla "Bases y tarifas" del año te muestra los conceptos de retención vigentes. Si aparece "Por validar con tu contador", pídele que los revise.',
      },
    ],
    faqs: [
      { q: '¿Tengo que tocar esto?', a: 'Normalmente no: todo viene con valores por defecto. Cambia las cuentas solo con la ayuda de tu contador.' },
      { q: 'No puedo guardar.', a: 'Los roles de solo consulta ven esta pantalla sin poder editar. Pídele el cambio al Propietario, al Administrador o al Contador.' },
    ],
    links: [
      { label: 'Retenciones y categorías', route: 'purchases-settings' },
      { label: 'Datos fiscales', route: 'settings-fiscal' },
    ],
  },

  // ───────────────────────── Contabilidad ─────────────────────────
  {
    slug: 'activar-contabilidad-saldos-iniciales',
    module: 'Contabilidad',
    title: 'Activar la contabilidad y registrar tus saldos iniciales',
    summary: 'Cuatro pasos y menos de 2 minutos; después, lo que tenías y debías el día que empiezas.',
    icon: Landmark,
    roles: [...ESCRIBEN],
    feature: 'accounting',
    keywords: ['activar contabilidad', 'configurar contabilidad', 'saldos iniciales', 'apertura', 'puc', 'marco contable', 'bancos', 'empezar'],
    sections: [
      {
        title: 'Activar la contabilidad',
        steps: [
          'Entra a Contabilidad › Inicio. Si aún no está activa verás "Activa tu contabilidad automática" (solo Propietario, Administrador y Contador pueden hacerlo).',
          'Paso 1: "¿Qué tipo de negocio tienes?". Paso 2: "¿Qué reglas contables te aplican?" (si no estás seguro, deja la recomendada). Si ya los llenaste en Datos fiscales, no te los vuelve a preguntar.',
          'Paso 3: "¿En qué bancos y billeteras recibes dinero?". Marca los tuyos o agrega otro; si solo recibes efectivo, no marques ninguno.',
          'Paso 4: "¿Desde qué fecha quieres llevar la contabilidad?". Lo normal es el primer día de este mes.',
          'Revisa "Así quedará tu contabilidad" y toca "Activar contabilidad". Se crean el plan de cuentas, las reglas automáticas y un centro de costo por sede.',
        ],
      },
      {
        title: 'Registrar los saldos iniciales',
        steps: [
          'Al terminar toca "Registrar mis saldos iniciales" (o "Omitir por ahora"; después lo haces desde "Movimiento manual" con el tipo "Saldos iniciales").',
          'Escribe la "Fecha" y revisa la "Descripción".',
          'En "Dinero en caja, bancos y billeteras" escribe cuánto había en cada lugar.',
          'En "Lo que te deben tus clientes" agrega una fila por cliente. En "Lo que debes a proveedores y otras deudas" agrega las deudas.',
          'El inventario inicial no va aquí: se registra desde Inventario con "Registrar inventario inicial".',
          'Revisa el resumen y toca "Guardar y contabilizar" (o "Guardar como borrador").',
        ],
        example: 'empiezas con $2.000.000 en caja, $5.000.000 en Bancolombia, un cliente que te debe $800.000 y le debes $1.500.000 a un proveedor. Escribes esos cuatro valores y VendeYa calcula tu patrimonio inicial.',
      },
    ],
    faqs: [
      { q: '¿Necesito saber de contabilidad?', a: 'No. Escribes lo que tenías y lo que debías; VendeYa lo ubica en débito y crédito por ti.' },
      { q: 'Ya registré mis saldos y me faltó algo.', a: 'La pantalla te avisa "Ya registraste saldos iniciales" y te deja agregar otro movimiento solo con lo que falta.' },
      { q: '¿Se pueden cambiar las respuestas después?', a: 'Sí, el negocio y el marco se editan en Configuración › Datos fiscales y las cuentas en Plan de cuentas y Reglas.' },
    ],
    links: [
      { label: 'Inicio de Contabilidad', route: 'accounting' },
      { label: 'Movimiento manual', route: 'accounting-voucher-new' },
      { label: 'Datos fiscales', route: 'settings-fiscal' },
    ],
  },
  {
    slug: 'ver-ganancia-del-mes',
    module: 'Contabilidad',
    title: 'Ver cuánto vendiste, gastaste y ganaste en el mes',
    summary: 'El resumen del mes en Contabilidad › Inicio, en palabras sencillas.',
    icon: TrendingUp,
    roles: [...VEN_COMPRAS],
    feature: 'accounting',
    keywords: ['ganancia', 'utilidad', 'estado de resultados', 'resumen del mes', 'cuanto gane', 'ventas', 'costo', 'gastos', 'cuanto tengo'],
    sections: [
      {
        title: 'Paso a paso',
        steps: [
          'Entra a Contabilidad › Inicio. Arriba dice "Resumen de" y el mes.',
          'Cambia el mes con el selector de arriba a la derecha.',
          'Revisa las tarjetas y la sección "Cómo te fue en…": lo que vendiste con IVA, el IVA para la DIAN, tus ventas sin IVA, el costo de lo vendido y el resultado.',
          'Más abajo ves "Otros ingresos y gastos", lo que gastaste y lo que debes a proveedores (con el botón "Pagar").',
          'Si ves avisos en "Pendientes por revisar", toca el botón de cada uno para resolverlo.',
        ],
        example: 'vendiste $1.000.000 sin IVA y la mercancía te costó $600.000: tu ganancia en ventas es $400.000. Si además pagaste $150.000 de arriendo y servicios, tu ganancia del mes queda en $250.000.',
      },
      {
        title: 'Descargar para tu contador',
        text: 'Abajo toca "Ver reportes" para los libros contables o "Descargar para mi contador" para el CSV de movimientos.',
      },
    ],
    faqs: [
      { q: '¿Hay un balance general o un estado de resultados formal?', a: 'No en esta pantalla. Para tu contador están el "Balance de prueba", el "Libro diario", el "Libro mayor" y el "Auxiliar por tercero" en Reportes, más el CSV de movimientos.' },
      { q: 'La ganancia no me cuadra.', a: 'Revisa primero "Pendientes": si hay operaciones sin contabilizar, el resumen aún no las incluye.' },
    ],
    links: [
      { label: 'Resumen del mes', route: 'accounting' },
      { label: 'Reportes contables', route: 'accounting-reports' },
      { label: 'Pendientes por contabilizar', route: 'accounting-pending' },
    ],
  },
  {
    slug: 'revisar-movimientos-contables',
    module: 'Contabilidad',
    title: 'Buscar y revisar los movimientos contables',
    summary: 'Cada venta, pago e inventario queda registrado solo. Así los encuentras y abres.',
    icon: BookOpenCheck,
    roles: [...VEN_COMPRAS],
    feature: 'accounting',
    paths: ['/contabilidad/movimientos'],
    keywords: ['movimientos contables', 'comprobantes', 'asientos', 'buscar movimiento', 'borrador', 'contabilizado', 'soporte', 'adjuntar'],
    sections: [
      {
        title: 'Buscar',
        steps: [
          'Entra a Contabilidad › "Movimientos contables" (con el modo contador se llama "Comprobantes").',
          'Usa las pastillas "Todos", "Borrador" y "Contabilizado" para filtrar por estado.',
          'Busca por "Número o detalle" y filtra por tipo, por origen ("Solo automáticos" o "Solo manuales") y por fechas "Desde" y "Hasta".',
          'Toca un movimiento para ver su detalle: las cuentas, los terceros, los centros de costo y los totales de débito y crédito.',
        ],
      },
      {
        title: 'Adjuntar soportes',
        text: 'En el detalle, la tarjeta "Soportes" guarda facturas, recibos o fotos que respaldan el movimiento (PDF o imagen, hasta 5 MB, máximo 10). Quien puede editar la contabilidad los agrega con "Adjuntar".',
      },
      {
        title: 'Qué se puede hacer con cada uno',
        text: 'Un "Borrador" se puede editar, eliminar o contabilizar. Un movimiento "Contabilizado" ya no se edita: solo se reversa (guía "Reversar un movimiento contable").',
      },
    ],
    faqs: [
      { q: '¿Por qué mi lista está vacía?', a: 'Los movimientos aparecen solos cuando vendes, recibes pagos o mueves inventario. Si tienes ventas anteriores, contabilízalas desde "Pendientes".' },
      { q: '¿Qué significa "Origen"?', a: 'De dónde viene: de un documento del sistema (venta, compra, pago…) o "Registro manual".' },
    ],
    links: [
      { label: 'Movimientos contables', route: 'accounting-vouchers' },
      { label: 'Pendientes por contabilizar', route: 'accounting-pending' },
    ],
  },
  {
    slug: 'movimiento-contable-manual',
    module: 'Contabilidad',
    title: 'Hacer un movimiento (comprobante) contable manual',
    summary: 'Para ajustes, correcciones o saldos que no vienen de una venta ni de una compra.',
    icon: FilePlus2,
    roles: [...ESCRIBEN],
    feature: 'accounting',
    paths: ['/contabilidad/movimientos/nuevo'],
    keywords: ['movimiento manual', 'comprobante manual', 'asiento', 'ajuste', 'nota contable', 'debito', 'credito', 'borrador', 'contabilizar', 'recibo de caja', 'comprobante de egreso'],
    sections: [
      {
        title: 'Paso a paso',
        steps: [
          'En Contabilidad toca "Movimiento manual" (en el grupo "Avanzado"; con el modo contador se llama "Comprobante manual").',
          'Elige el "Tipo": Ajuste, Saldos iniciales, Corrección o devolución, Te pagaron o Pagaste (con modo contador: Ajuste, Apertura, Nota de contabilidad, Recibo de caja o Comprobante de egreso).',
          'Escribe la "Fecha" (no puede ser futura) y la "Descripción" (mínimo 3 letras).',
          'En "Líneas" elige la cuenta de cada línea y escribe el valor en "Débito" (a dónde llega el valor) o en "Crédito" (de dónde sale). Cada línea lleva uno solo. Si la cuenta lo exige, el tercero o el centro de costo salen como obligatorios.',
          'Agrega las líneas que necesites con "Agregar línea" (siempre quedan al menos 2). Si falta un valor, "Cuadrar aquí" lo calcula.',
          'Abajo ves los totales de "Débitos" y "Créditos". Cuando dicen que cuadra, toca "Contabilizar". Si prefieres seguir después, toca "Guardar borrador".',
        ],
        example: 'pagaste $150.000 de arriendo en efectivo y no lo habías registrado: una línea en la cuenta de arriendo con $150.000 en Débito y una línea en Caja con $150.000 en Crédito. Los dos lados suman igual y puedes contabilizar.',
      },
      {
        title: 'Borrador, editar y eliminar',
        text: 'Un borrador todavía no afecta tu contabilidad: lo abres desde la lista y puedes "Editar", "Eliminar" o "Contabilizar". Contabilizar solo se activa cuando los débitos y los créditos son iguales y mayores que cero. Después de contabilizado ya no se edita.',
      },
      {
        title: 'Para el modo contador',
        text: 'Débito: aumenta activos y gastos. Crédito: aumenta pasivos, patrimonio e ingresos. En saldos iniciales lo que tienes va en Débito, lo que debes en Crédito, y la diferencia es el patrimonio.',
      },
    ],
    faqs: [
      { q: '¿Por qué no me deja contabilizar?', a: 'Porque los débitos y los créditos no suman lo mismo, falta una cuenta, o una cuenta exige tercero o centro de costo. La barra de abajo te lo dice.' },
      { q: '¿Puedo usar un mes ya cerrado?', a: 'No: los meses cerrados no admiten movimientos. El Propietario o el Contador deben reabrirlo primero (guía "Cerrar y reabrir un mes contable").' },
      { q: '¿Quién puede hacerlo?', a: 'El Propietario, el Administrador y el Contador. El rol de solo lectura no ve el botón.' },
    ],
    links: [
      { label: 'Movimiento manual', route: 'accounting-voucher-new' },
      { label: 'Movimientos contables', route: 'accounting-vouchers' },
      { label: 'Plan de cuentas', route: 'accounting-accounts' },
    ],
  },
  {
    slug: 'reversar-movimiento-contable',
    module: 'Contabilidad',
    title: 'Reversar un movimiento contable',
    summary: 'La contabilidad no se borra ni se edita: si algo quedó mal, se reversa y queda el rastro.',
    icon: Undo2,
    roles: [...ESCRIBEN],
    feature: 'accounting',
    keywords: ['reversar', 'reverso', 'anular movimiento', 'corregir contabilidad', 'comprobante contabilizado', 'error contable', 'inmutable'],
    sections: [
      {
        title: 'Paso a paso',
        steps: [
          'En Contabilidad › "Movimientos contables" abre el movimiento contabilizado que quedó mal.',
          'Toca "Reversar" (arriba a la derecha).',
          'Escribe el "Motivo" (por ejemplo, "la venta se registró dos veces") y toca "Reversar".',
        ],
        text: 'Se crea un movimiento nuevo con los mismos valores invertidos. El original no se borra: queda marcado como "Este movimiento fue reversado", con un enlace al reverso, y el reverso muestra "Este movimiento reversa otro". Si el movimiento correcto era otro, créalo después como movimiento manual.',
      },
      {
        title: 'Lo que debes saber',
        text: 'Solo se puede reversar un movimiento contabilizado que no haya sido reversado antes (el botón desaparece cuando ya tiene reverso). Los borradores no se reversan: se editan o se eliminan. Si el mes está cerrado, primero hay que reabrirlo.',
      },
    ],
    faqs: [
      { q: '¿Por qué no puedo editar un movimiento contabilizado?', a: 'Porque la contabilidad es inmutable: así siempre se puede ver qué pasó y quién lo hizo. Se corrige reversando.' },
      { q: '¿Y si el movimiento vino de una venta o una compra?', a: 'Lo mejor es corregir el documento de origen (anular la compra, por ejemplo): la contabilidad se reversa sola. Reversar directo solo si tu contador lo indica.' },
    ],
    links: [
      { label: 'Movimientos contables', route: 'accounting-vouchers' },
      { label: 'Periodos o cierres de mes', route: 'accounting-periods' },
    ],
  },
  {
    slug: 'pendientes-por-contabilizar',
    module: 'Contabilidad',
    title: 'Revisar y reintentar los pendientes por contabilizar',
    summary: 'Operaciones que no se pudieron registrar solas: corrige el motivo y dale "Reintentar".',
    icon: BookOpenCheck,
    roles: [...ESCRIBEN],
    feature: 'accounting',
    paths: ['/contabilidad/pendientes'],
    keywords: ['pendientes', 'reintentar', 'contabilizar', 'ventas anteriores', 'documentos anteriores', 'no se contabilizo', 'backfill'],
    sections: [
      {
        title: 'Resolver un pendiente',
        steps: [
          'Entra a Contabilidad › "Pendientes". Cada fila dice qué operación es y el motivo por el que no se registró.',
          'Toca "Ver documento" para abrir la venta, compra o pago de origen.',
          'Corrige lo que dice el motivo (normalmente falta una cuenta o una regla). Si hace falta, toca "Revisar reglas".',
          'Toca "Reintentar". Si queda bien, verás "Contabilizado"; si sigue trabado, "Sigue pendiente" con el motivo actualizado.',
          'Si hay varios, usa "Reintentar todos".',
        ],
        tip: 'Nada se pierde: los pendientes se quedan hasta que los resuelvas. Es seguro reintentar.',
      },
      {
        title: 'Contabilizar documentos anteriores',
        steps: [
          'Si empezaste a usar la contabilidad hace poco, baja a "Contabilizar documentos anteriores".',
          'Elige la fecha en "Contabilizar documentos anteriores desde…" y toca "Contabilizar".',
          'Se procesan en segundo plano; vuelve en unos minutos. Es seguro repetirlo: nada se duplica.',
        ],
        text: 'Necesitas haber configurado la contabilidad antes (desde Inicio).',
      },
    ],
    faqs: [
      { q: '¿Quién puede reintentar?', a: 'El Propietario, el Administrador y el Contador. El rol de solo lectura ve la lista.' },
      { q: 'Dice "Ya no requiere asiento".', a: 'Significa que esa operación no necesita registro contable; sale de la lista sola.' },
      { q: 'Veo "No tienes nada pendiente".', a: 'Perfecto: todo lo registrado hasta ahora se contabilizó sin problemas.' },
    ],
    links: [
      { label: 'Pendientes por contabilizar', route: 'accounting-pending' },
      { label: 'Reglas automáticas', route: 'accounting-rules' },
    ],
  },
  {
    slug: 'reportes-contables-descargar',
    module: 'Contabilidad',
    title: 'Ver y descargar los reportes contables (balance, libros)',
    summary: 'Balance de prueba, libro diario, libro mayor y auxiliar por tercero, en pantalla o en Excel.',
    icon: BarChart3,
    roles: [...VEN_COMPRAS],
    feature: 'accounting',
    paths: ['/contabilidad/reportes'],
    keywords: ['reportes', 'balance de prueba', 'libro diario', 'libro mayor', 'auxiliar por tercero', 'excel', 'csv', 'siigo', 'world office', 'alegra', 'helisa', 'contador'],
    sections: [
      {
        title: 'Ver un reporte',
        steps: [
          'Entra a Contabilidad › "Reportes". Elige la pestaña: "Balance de prueba", "Libro diario" (en modo contador; sin él dice "Libro diario (todo en orden)"), "Mayor por cuenta" ("Libro mayor"), "Auxiliar por tercero" o "Exportar".',
          'Balance de prueba: elige el "Mes" y, si quieres, un "Centro de costo".',
          'Los demás: elige "Desde" y "Hasta". El mayor pide además la "Cuenta" y el auxiliar pide el "Tercero".',
          'Revisa la tabla: al final están los totales de débito y crédito (y el saldo cuando aplica).',
        ],
      },
      {
        title: 'Descargar',
        steps: [
          'En cualquiera de las cuatro primeras pestañas toca "Descargar Excel" (arriba a la derecha).',
          'Para llevar tus movimientos a otro programa contable (Siigo, World Office, Alegra, Helisa…) entra a "Exportar" y toca "Descargar CSV del … al …".',
        ],
        text: 'El CSV trae: fecha, comprobante, cuenta, tercero, centro_costo, debito, credito y detalle, con valores en pesos enteros.',
      },
    ],
    faqs: [
      { q: '¿Hay balance general y estado de resultados?', a: 'No como reportes aparte. Para saber cuánto ganaste usa el resumen del mes en Contabilidad › Inicio; para el contador, el balance de prueba y los libros.' },
      { q: 'El reporte sale vacío.', a: 'Revisa el mes o las fechas; si no hubo movimientos dice "Sin movimientos". En el mayor y el auxiliar también debes elegir la cuenta o el tercero.' },
      { q: '¿Quién puede verlos?', a: 'Propietario, Administrador, Contador y el rol de solo lectura.' },
    ],
    links: [
      { label: 'Reportes contables', route: 'accounting-reports' },
      { label: 'Resumen del mes', route: 'accounting' },
    ],
  },
  {
    slug: 'terceros-contabilidad',
    module: 'Contabilidad',
    title: 'Crear y editar terceros (clientes, proveedores, empleados)',
    summary: 'Las personas y empresas con las que haces negocios. Los clientes con documento se crean solos.',
    icon: Users,
    roles: [...ESCRIBEN],
    feature: 'accounting',
    paths: ['/contabilidad/terceros'],
    keywords: ['terceros', 'cliente', 'proveedor', 'empleado', 'nit', 'cedula', 'dv', 'roles', 'responsabilidades fiscales', 'dane'],
    sections: [
      {
        title: 'Crear un tercero',
        steps: [
          'Entra a Contabilidad › "Terceros" y toca "Nuevo tercero".',
          'Elige el "Tipo de documento" y escribe el "Número" (el NIT va sin dígito de verificación: el "DV" se calcula).',
          'Escribe el "Nombre o razón social" y elige el "Tipo de persona".',
          'En "Roles" marca los que apliquen: Cliente, Proveedor, Empleado u Otro. Una misma persona puede tener varios.',
          'Opcional: correo, teléfono, régimen, municipio (código DANE de 5 dígitos, por ejemplo 11001 Bogotá) y responsabilidades fiscales.',
          'Toca "Guardar".',
        ],
      },
      {
        title: 'Editar o desactivar',
        text: 'Toca el lápiz de la fila. El tipo y el número de documento no se pueden cambiar. Con el interruptor "Activo" apagado, el tercero deja de aparecer en las búsquedas para nuevos movimientos.',
      },
      {
        title: 'Buscar',
        text: 'Busca por documento (sin puntos ni DV) o por parte del nombre, y filtra por rol.',
      },
    ],
    faqs: [
      { q: '¿Para qué sirve un tercero?', a: 'Para saber con quién fue cada movimiento: cuánto te debe un cliente o cuánto le debes a un proveedor. Algunas cuentas lo piden obligatorio.' },
      { q: '¿Tengo que crear mis clientes aquí?', a: 'No, los clientes con documento se crean solos. Los proveedores también puedes crearlos desde Compras y gastos.' },
    ],
    links: [
      { label: 'Terceros', route: 'accounting-third-parties' },
      { label: 'Proveedores', route: 'purchases-suppliers' },
    ],
  },
  {
    slug: 'centros-de-costo',
    module: 'Contabilidad',
    title: 'Crear centros de costo (sedes o áreas)',
    summary: 'Para saber cuánto vende y gasta cada sede o área de tu negocio.',
    icon: Network,
    roles: [...ESCRIBEN],
    feature: 'accounting',
    paths: ['/contabilidad/centros-de-costo'],
    keywords: ['centro de costo', 'sede', 'area', 'domicilios', 'administracion', 'gastos por sede'],
    sections: [
      {
        title: 'Crear un centro de costo',
        steps: [
          'Entra a Contabilidad › "Centros de costo" y toca "Nuevo centro".',
          'Escribe el "Nombre" (por ejemplo, Sede Norte) y un "Código" corto: hasta 12 letras o números, sin espacios (por ejemplo, NORTE).',
          'Elige la "Sede" o deja "Ninguna (área general)" si es un área como Domicilios o Administración.',
          'Toca "Guardar".',
        ],
        text: 'Al activar la contabilidad se crea uno por cada sede.',
      },
      {
        title: 'Editar o desactivar',
        text: 'Toca el lápiz. Solo puedes cambiar el nombre y el interruptor "Activo": el código y la sede no se pueden cambiar. Si lo desactivas, deja de aparecer para nuevos movimientos.',
      },
      {
        title: 'Para qué sirve después',
        text: 'Al hacer un movimiento manual puedes asignarlo a un centro de costo, y en Reportes › "Balance de prueba" puedes filtrar por centro de costo.',
      },
    ],
    faqs: [
      { q: '¿Es obligatorio usarlos?', a: 'No, salvo en las cuentas que tú marques con "Exige centro de costo".' },
      { q: '¿Por qué no me deja crear uno?', a: 'El nombre y el código no pueden repetirse con otro centro. Revisa el mensaje bajo cada campo.' },
    ],
    links: [
      { label: 'Centros de costo', route: 'accounting-cost-centers' },
      { label: 'Reportes contables', route: 'accounting-reports' },
    ],
  },
  {
    slug: 'plan-de-cuentas-crear-cuenta',
    module: 'Contabilidad',
    title: 'Crear o desactivar una cuenta en el plan de cuentas (PUC)',
    summary: 'Una "cajita" nueva para ordenar tu dinero, por ejemplo el Nequi del negocio.',
    icon: ListTree,
    roles: [...ESCRIBEN],
    feature: 'accounting',
    paths: ['/contabilidad/plan-de-cuentas'],
    keywords: ['plan de cuentas', 'puc', 'cuenta nueva', 'auxiliar', 'nequi', 'banco', 'renombrar cuenta', 'desactivar cuenta', 'exige tercero'],
    sections: [
      {
        title: 'Crear una cuenta',
        steps: [
          'Entra a Contabilidad › "Plan de cuentas" (grupo "Avanzado") y toca "Nueva cuenta".',
          'En "¿Dentro de qué cuenta va?" busca por nombre o código (por ejemplo, Bancos o gastos) o toca una sugerencia común.',
          'Revisa el "Código" que sugerimos (puedes cambiar los últimos dígitos) y escribe el "Nombre".',
          'Si lo necesitas, enciende "Exige tercero" o "Exige centro de costo": cada movimiento en esa cuenta tendrá que decir con quién o de qué sede es.',
          'Toca "Guardar".',
        ],
        tip: 'Activa el "Modo contador" para ver los códigos PUC y los nombres técnicos.',
      },
      {
        title: 'Otras acciones',
        text: 'En el menú de cada cuenta: "Crear auxiliar" (en una subcuenta activa), "Renombrar y opciones", "Desactivar" o "Activar" y "Eliminar". Eliminar solo aparece en cuentas que tú creaste y que no tienen movimientos; las demás se desactivan. Con "Ver desactivadas" las muestras.',
      },
      {
        title: 'Quién puede',
        text: 'Solo el Propietario, el Administrador y el Contador pueden crear o cambiar cuentas; los demás ven el plan sin editarlo. El plan viene listo con el PUC colombiano: normalmente no necesitas tocarlo.',
      },
    ],
    faqs: [
      { q: '¿Puedo borrar una cuenta que ya tiene movimientos?', a: 'No. Solo se desactiva, y deja de usarse para nuevos movimientos.' },
      { q: '¿Qué es una auxiliar?', a: 'Una cuenta de detalle dentro de otra, que es la que recibe los movimientos. Por ejemplo, "Bancolombia ahorros" dentro de Bancos.' },
    ],
    links: [
      { label: 'Plan de cuentas', route: 'accounting-accounts' },
      { label: 'Reglas automáticas', route: 'accounting-rules' },
    ],
  },
  {
    slug: 'cerrar-reabrir-mes-contable',
    module: 'Contabilidad',
    title: 'Cerrar y reabrir un mes contable',
    summary: 'Cierra cada mes cuando ya lo revisaste, para que nadie lo cambie por error.',
    icon: CalendarCheck,
    roles: [...ESCRIBEN],
    feature: 'accounting',
    paths: ['/contabilidad/periodos'],
    keywords: ['cerrar mes', 'cierre de mes', 'periodo contable', 'reabrir mes', 'periodos', 'declarar impuestos', 'bloquear'],
    sections: [
      {
        title: 'Cerrar un mes',
        steps: [
          'Antes de cerrar, revisa "Pendientes" y contabiliza o elimina los borradores: la lista de meses te avisa "en borrador (contabilízalos o elimínalos antes de cerrar)".',
          'Entra a Contabilidad › "Cierres de mes" (en modo contador, "Periodos contables"). Elige el año con las flechas.',
          'Toca "Cerrar mes" en el mes que quieras (el mes actual no se puede cerrar: se cierra cuando termine).',
          'Confirma en "¿Cerrar…?" con "Cerrar mes". Nadie podrá registrar ni cambiar movimientos con fechas de ese mes.',
        ],
        tip: 'Lo ideal es cerrar el mes después de declarar impuestos y de que tu contador lo revise.',
      },
      {
        title: 'Reabrir un mes',
        steps: [
          'En el mes cerrado toca "Reabrir" (solo lo ven el Propietario y el Contador).',
          'Escribe el "Motivo" (mínimo 5 caracteres) y toca "Reabrir".',
          'Haz la corrección y vuelve a cerrar el mes.',
        ],
        text: 'Queda registrado quién lo reabrió, cuándo y por qué. El Administrador puede cerrar meses pero no reabrirlos: debe pedírselo al Propietario o al Contador.',
      },
    ],
    faqs: [
      { q: '¿Qué pasa si intento registrar algo en un mes cerrado?', a: 'No se deja: hay que reabrir el mes primero.' },
      { q: '¿Se pierde algo al cerrar?', a: 'No, el cierre solo bloquea cambios. Puedes seguir viendo reportes del mes.' },
    ],
    links: [
      { label: 'Cierres de mes', route: 'accounting-periods' },
      { label: 'Pendientes por contabilizar', route: 'accounting-pending' },
    ],
  },
  {
    slug: 'reglas-de-contabilizacion',
    module: 'Contabilidad',
    title: 'Ajustar las reglas de contabilización',
    summary: 'A qué cuentas va cada operación del negocio. Vienen listas: cámbialas con ayuda de tu contador.',
    icon: Workflow,
    roles: [...ESCRIBEN],
    feature: 'accounting',
    paths: ['/contabilidad/reglas'],
    keywords: ['reglas', 'reglas automaticas', 'contabilizacion', 'comision', 'medios de pago', 'faltantes de caja', 'excepciones', 'reclasificar', 'cuentas por defecto'],
    sections: [
      {
        title: 'Medios de pago y comisiones',
        steps: [
          'Entra a Contabilidad › "Reglas automáticas" (en modo contador, "Reglas de contabilización"; está en "Avanzado").',
          'En "Medios de pago" elige, para cada medio, la cuenta donde entra el dinero y, si te cobran comisión, el porcentaje y/o el valor fijo.',
          'Mira la columna "En $100.000" para comprobar cuánto sería la comisión.',
          'Toca "Guardar medios de pago".',
        ],
        example: 'si la pasarela te cobra 2,9 % + $900 por venta, en $100.000 la comisión es $3.800 y se registra como gasto financiero.',
      },
      {
        title: 'Faltantes de caja',
        text: 'En "Faltantes de caja" elige qué pasa cuando al cerrar el turno del punto de venta falta dinero y toca "Guardar". Aplica a los cierres desde ese momento; los sobrantes siempre se registran como otro ingreso. Pregúntale a tu contador cuál opción usar.',
      },
      {
        title: 'Reglas por operación y excepciones',
        steps: [
          'En "Reglas por operación" cambia la cuenta de cada parte de una operación (ventas, compras, pagos…).',
          'Si una categoría de productos o un medio de pago debe usar otra cuenta, en "Excepciones" elige "Qué cambia", la categoría o el medio, y toca "Agregar"; luego elige la cuenta.',
          'Toca "Guardar reglas" (abajo; muestra cuántos cambios tienes sin guardar).',
        ],
      },
      {
        title: 'Reclasificar ajustes de inventario',
        text: 'Solo el Propietario y el Contador ven "Reclasificar ajustes de inventario": aplica las cuentas nuevas a los ajustes de un mes que siga abierto. Lo ya registrado no se edita: se reversa y se registra de nuevo.',
      },
    ],
    faqs: [
      { q: '¿Tengo que tocar esto?', a: 'Normalmente no. Si algo queda en "Pendientes" por falta de una regla, aquí la completas.' },
      { q: 'Solo puedo mirar.', a: 'Los roles de consulta ven las reglas pero no las cambian. Pide el cambio al Propietario, al Administrador o al Contador.' },
      { q: '¿Cambiar una regla modifica lo que ya está registrado?', a: 'No, aplica a lo que se registre de ahí en adelante.' },
    ],
    links: [
      { label: 'Reglas automáticas', route: 'accounting-rules' },
      { label: 'Pendientes por contabilizar', route: 'accounting-pending' },
      { label: 'Plan de cuentas', route: 'accounting-accounts' },
    ],
  },
  {
    slug: 'modo-contador-activar',
    module: 'Contabilidad',
    title: 'Activar el modo contador (códigos PUC y nombres técnicos)',
    summary: 'Cambia los nombres sencillos por los técnicos: comprobantes, libro mayor, códigos del PUC.',
    icon: ShieldCheck,
    roles: [...VEN_COMPRAS],
    feature: 'accounting',
    keywords: ['modo contador', 'puc', 'codigos', 'nombres tecnicos', 'comprobantes', 'libro mayor', 'contador'],
    sections: [
      {
        title: 'Paso a paso',
        steps: [
          'Entra a Contabilidad o a Compras y gastos.',
          'Arriba a la derecha enciende el interruptor "Modo contador". Al lado dice "Ves códigos PUC y nombres técnicos"; apagado dice "Ves nombres sencillos".',
        ],
        text: 'Es el mismo interruptor en Contabilidad y en Compras y gastos, y se recuerda por usuario.',
      },
      {
        title: 'Qué cambia',
        text: 'Los "Movimientos contables" pasan a llamarse "Comprobantes", los "Cierres de mes" a "Periodos contables" y las "Reglas automáticas" a "Reglas de contabilización". También ves los códigos de las cuentas, el nivel y la naturaleza en el plan de cuentas, y las cuentas PUC en las compras y gastos.',
      },
    ],
    faqs: [
      { q: '¿Puede un tendero dejarlo apagado?', a: 'Sí, y es lo recomendado: todo funciona igual y los nombres son más sencillos.' },
      { q: '¿Cambia mi contabilidad?', a: 'No. Solo cambia cómo se muestran los nombres.' },
    ],
    links: [
      { label: 'Contabilidad', route: 'accounting' },
      { label: 'Plan de cuentas', route: 'accounting-accounts' },
    ],
  },
];
