import {
  AlertTriangle,
  ArrowLeftRight,
  BarChart3,
  Calculator,
  ClipboardCheck,
  CreditCard,
  FileDown,
  History,
  Lock,
  Monitor,
  PackageOpen,
  PackagePlus,
  Percent,
  Settings,
  ShoppingCart,
  Trash,
  Truck,
  Vault,
  Boxes,
  WifiOff,
} from 'lucide-vue-next';
import type { Guide } from '../search';

/** Guías paso a paso de Inventario y Punto de venta. Todo lo que dicen sale de las pantallas del panel y de la app de caja (/ops/pos). */
export const INVENTARIO_GUIDES: Guide[] = [
  // ───────────────────────── Inventario ─────────────────────────
  {
    slug: 'inventario-ver-existencias',
    module: 'Inventario',
    title: 'Ver cuánto stock tienes en cada sede',
    summary: 'Consulta las existencias por sede, busca un producto y cambia su stock mínimo.',
    icon: Boxes,
    roles: ['OWNER', 'ADMIN', 'WAREHOUSE', 'SELLER', 'READONLY'],
    keywords: ['existencias', 'stock', 'cuanto tengo', 'disponible', 'reservado', 'minimo', 'bodega', 'sede', 'valor inventario'],
    sections: [
      {
        title: 'Mirar las existencias',
        steps: [
          'En el menú entra a Inventario. Abre en la pestaña "Existencias".',
          'Escribe el nombre, el SKU o el código del producto en "Buscar producto, SKU o código".',
          'Si tienes varias sedes, elige una en el selector "Sede". Por defecto ves "Todas las sedes".',
          'Activa "Solo bajo mínimo" para ver únicamente lo que se está acabando.',
        ],
        text: 'La tabla muestra "En bodega", "Reservado" y "Disponible". Disponible es lo que tienes en bodega menos lo reservado por pedidos que aún no están confirmados. El número de "Disponible" sale en rojo si es cero, en amarillo si está bajo el mínimo y en verde si está bien.',
        example: 'Tienes 20 gaseosas en bodega y 5 reservadas por pedidos sin confirmar: el disponible es 15.',
      },
      {
        title: 'Cambiar el stock mínimo de un producto',
        steps: [
          'En la columna "Mínimo" escribe el nuevo número (en pantallas pequeñas esta columna se oculta; usa un computador).',
          'Presiona Enter o toca fuera de la casilla. Verás el aviso "Stock mínimo actualizado".',
        ],
        tip: 'Solo Propietario, Administrador y Bodeguero pueden cambiarlo. Vendedor y Solo lectura únicamente consultan.',
      },
    ],
    faqs: [
      { q: '¿Qué significa "Reservado"?', a: 'Es la mercancía apartada por pedidos que todavía no se han confirmado. No sale de la bodega, pero no se te muestra como disponible.' },
      { q: '¿Qué es "Valor de esta página"?', a: 'Es la suma del valor del inventario de los productos que ves en la página actual, no de todo el inventario.' },
    ],
    links: [
      { label: 'Ir a Existencias', route: 'inventory' },
      { label: 'Alertas de stock bajo', route: 'inventory-alerts' },
    ],
  },
  {
    slug: 'inventario-inicial',
    module: 'Inventario',
    title: 'Registrar tu inventario inicial',
    summary: 'Carga la mercancía que ya tenías cuando empezaste a usar VendeYa, sin que cuente como compra.',
    icon: PackageOpen,
    roles: ['OWNER', 'ADMIN', 'WAREHOUSE'],
    keywords: ['inventario inicial', 'saldo inicial', 'empezar', 'cargar stock', 'mercancia que ya tengo', 'primer stock', 'cantidades iniciales'],
    sections: [
      {
        title: 'Por qué no es una entrada',
        text: 'Lo que ya tenías al empezar no es una compra nueva. Si lo registras como "Inventario inicial", no queda como deuda con un proveedor ni como ganancia en tu contabilidad: queda como el saldo con el que empiezas.',
      },
      {
        title: 'Cargarlo producto por producto',
        steps: [
          'Entra a Inventario › Ajustes y toca "Nuevo ajuste".',
          'Elige el tipo "Inventario inicial".',
          'Busca el producto y elige la sede (si tienes más de una).',
          'Escribe la "Cantidad (unidades)" que tienes hoy contada en la bodega.',
          'En "Costo por unidad" escribe lo que te costó cada una. Es opcional: si lo dejas vacío usamos el costo del producto.',
          'El "Motivo" ya viene escrito ("Inventario inicial"). Toca el botón de abajo ("Sumar … unidad(es)") para guardarlo.',
        ],
        example: 'Tienes 40 paquetes de arroz que te costaron $4.200 cada uno: cantidad 40 y costo por unidad $4.200. Tu inventario queda en $168.000.',
        tip: 'Repite el ajuste por cada producto y por cada sede. Si vas a cargar muchos productos, hazlo sede por sede para no confundirte.',
      },
    ],
    faqs: [
      { q: '¿Puedo usar una entrada para cargar lo que ya tenía?', a: 'Se puede, pero no es lo recomendado: las entradas son para compras nuevas a proveedores. En Entradas verás un aviso que te lleva directo a "Inventario inicial".' },
      { q: '¿Mi inventario inicial pide aprobación?', a: 'Si en Configuración › Ajustes pusiste un límite en "Aprobación de ajustes" y tu ajuste lo supera, queda "Por aprobar" hasta que un administrador lo apruebe.' },
    ],
    links: [
      { label: 'Ir a Ajustes', route: 'inventory-adjustments', query: { tipo: 'inicial' } },
      { label: 'Ver existencias', route: 'inventory' },
    ],
  },
  {
    slug: 'inventario-registrar-entrada',
    module: 'Inventario',
    title: 'Registrar una entrada de mercancía',
    summary: 'Anota lo que le compraste a un proveedor para sumar stock y actualizar el costo.',
    icon: PackagePlus,
    roles: ['OWNER', 'ADMIN', 'WAREHOUSE'],
    paths: ['/inventario/entradas'],
    keywords: ['entrada', 'compra', 'mercancia llega', 'recibir mercancia', 'proveedor', 'factura de compra', 'remision', 'lote', 'vencimiento', 'costo promedio'],
    sections: [
      {
        title: 'Registrar la entrada',
        steps: [
          'Ve a Inventario › Entradas y toca "Nueva entrada".',
          'En "Sede que recibe" elige dónde llegó la mercancía.',
          'Elige el "Proveedor" (o déjalo en "Sin proveedor"). Escribe el número de la "Factura o remisión" si lo tienes.',
          'En "Productos" busca o escanea cada producto que llegó. Si lo agregas dos veces, se suma la cantidad.',
          'En cada línea escribe la "Cantidad" y el "Costo unitario". Si manejas lotes, llena "Lote" y "Vence".',
          'Revisa el "Total" abajo y toca "Registrar entrada".',
        ],
        example: 'Llegan 24 gaseosas a $2.500 cada una: cantidad 24, costo unitario $2.500. El total es $60.000 y el stock sube 24 unidades.',
        tip: 'Cada línea necesita cantidad (1 o más) y costo unitario. Si falta alguno, te avisamos antes de guardar.',
      },
      {
        title: 'Ver una entrada anterior',
        text: 'En la lista de Entradas toca la fila para ver sus productos, cantidades, costos, lotes y vencimientos.',
      },
    ],
    faqs: [
      { q: '¿Qué pasa con el costo del producto?', a: 'Al registrar la entrada se actualizan el stock y el costo promedio del producto.' },
      { q: 'Me equivoqué en una entrada, ¿la puedo borrar?', a: 'La pantalla no tiene opción de editar ni borrar entradas. Para corregir cantidades haz un ajuste (Inventario › Ajustes) y queda registrado en el kardex.' },
      { q: '¿Quién puede registrar entradas?', a: 'Propietario, Administrador y Bodeguero. El botón "Nueva entrada" no aparece para otros roles.' },
    ],
    links: [
      { label: 'Ir a Entradas', route: 'inventory-entries' },
      { label: 'Proveedores', route: 'inventory-suppliers' },
    ],
  },
  {
    slug: 'inventario-ajuste-merma',
    module: 'Inventario',
    title: 'Hacer un ajuste por daño, pérdida o sobrante',
    summary: 'Resta lo que se dañó o se perdió, o suma lo que sobró, con su motivo.',
    icon: Trash,
    roles: ['OWNER', 'ADMIN', 'WAREHOUSE'],
    paths: ['/inventario/ajustes'],
    keywords: ['ajuste', 'merma', 'dano', 'perdida', 'robo', 'vencido', 'averia', 'sobrante', 'faltante', 'restar', 'sumar', 'corregir stock'],
    sections: [
      {
        title: 'Hacer el ajuste',
        steps: [
          'Entra a Inventario › Ajustes y toca "Nuevo ajuste". También puedes ir a Existencias y tocar el icono de ajustar en la fila del producto: así ya viene elegido el producto y la sede.',
          'Elige el tipo: "Sumar" (sobró mercancía), "Restar" (faltó) o "Merma" (se dañó, se venció o se perdió).',
          'Busca el producto y la sede (si no venían elegidos).',
          'Escribe la "Cantidad (unidades)".',
          'Escribe el "Motivo" (mínimo 3 letras). Por ejemplo: producto vencido, avería, conteo físico.',
          'Toca el botón de abajo, que dice por ejemplo "Restar 3 unidad(es)".',
        ],
        example: 'Se rompieron 3 botellas de aceite: tipo "Merma", cantidad 3, motivo "Se cayeron al descargar". El stock baja 3.',
        tip: 'Todo queda en el kardex y en la auditoría. Si la cantidad la contaste tú, el motivo sirve para acordarte después por qué cambió.',
      },
      {
        title: 'Ajustes que esperan aprobación',
        text: 'En Configuración › Ajustes puedes poner un límite en "Aprobación de ajustes" (en unidades; 0 significa sin aprobación). Los ajustes mayores a ese número no se aplican de una vez: salen como "Ajuste enviado para aprobación" y quedan en la pestaña "Por aprobar".',
        steps: [
          'Un Propietario o Administrador entra a Inventario › Ajustes, pestaña "Por aprobar".',
          'Revisa el ajuste y toca "Aprobar" (se aplica al stock) o "Rechazar" (no cambia nada; te pide confirmar).',
          'La pestaña "Historial" muestra todos los ajustes con su estado.',
        ],
      },
    ],
    faqs: [
      { q: '¿Por qué mi ajuste no cambió el stock?', a: 'Seguramente superó el límite de aprobación y está en "Por aprobar". Cuando un administrador lo apruebe se aplicará.' },
      { q: '¿Quién puede aprobar o rechazar?', a: 'Solo Propietario y Administrador. El Bodeguero puede crear ajustes pero no aprobarlos.' },
      { q: '¿Cuál es la diferencia entre "Restar" y "Merma"?', a: 'Los dos bajan el stock. "Merma" deja claro en el historial que fue por daño o pérdida.' },
    ],
    links: [
      { label: 'Ir a Ajustes', route: 'inventory-adjustments' },
      { label: 'Ajustes del negocio (aprobación)', route: 'settings-preferences' },
    ],
  },
  {
    slug: 'inventario-kardex',
    module: 'Inventario',
    title: 'Ver el kardex de un producto',
    summary: 'Revisa todos los movimientos de un producto: entradas, ventas, ajustes y traslados, con su saldo.',
    icon: History,
    roles: ['OWNER', 'ADMIN', 'WAREHOUSE', 'SELLER', 'READONLY'],
    paths: ['/inventario/kardex'],
    keywords: ['kardex', 'movimientos', 'historial', 'trazabilidad', 'saldo', 'por que bajo el stock', 'auditoria de inventario'],
    sections: [
      {
        title: 'Buscar los movimientos',
        steps: [
          'Entra a Inventario › Kardex.',
          'En "Filtrar por producto…" busca el producto. Para quitar el filtro toca la X.',
          'Si quieres, filtra por "Tipo de movimiento", por "Sede" y por fechas "Desde" y "Hasta".',
          'Lee la tabla: fecha, producto, movimiento, cantidad (verde suma, rojo resta), saldo y costo unitario.',
        ],
        text: 'La columna "Saldo" es lo que quedaba en esa sede después de cada movimiento. El detalle muestra la nota, el lote o el origen del movimiento.',
        tip: 'Es la mejor forma de responder "¿por qué mi stock bajó?": mira qué venta, ajuste o traslado lo movió.',
      },
    ],
    faqs: [
      { q: '¿Puedo editar o borrar un movimiento del kardex?', a: 'No. Es un historial que no se modifica. Si algo quedó mal, haz un ajuste y se registra como un movimiento nuevo.' },
      { q: '¿Los vendedores pueden verlo?', a: 'Sí, pueden consultarlo. Solo Propietario, Administrador y Bodeguero mueven inventario.' },
    ],
    links: [
      { label: 'Ir al Kardex', route: 'inventory-movements' },
      { label: 'Ver existencias', route: 'inventory' },
    ],
  },
  {
    slug: 'inventario-alertas-stock-bajo',
    module: 'Inventario',
    title: 'Configurar y usar las alertas de stock bajo',
    summary: 'Define cuándo avisarte, mira qué pedir y revisa los lotes que se vencen.',
    icon: AlertTriangle,
    roles: ['OWNER', 'ADMIN', 'WAREHOUSE', 'SELLER', 'READONLY'],
    paths: ['/inventario/alertas'],
    keywords: ['alerta', 'stock bajo', 'agotado', 'minimo', 'reposicion', 'pedir', 'vencimiento', 'lotes por vencer', 'sugerencia de pedido'],
    sections: [
      {
        title: 'Elegir cuándo te avisamos',
        steps: [
          'Para todos los productos: ve a Configuración › Ajustes y cambia "Alerta de stock bajo" (en unidades). Avisamos cuando un producto llegue a esa cantidad.',
          'Para un producto en particular: en su ficha, en "Alerta de stock bajo (propia)" escribe su número. Vacío significa que usa el valor general.',
          'También puedes cambiar el mínimo directo en Inventario › Existencias, en la columna "Mínimo".',
        ],
        example: 'Si pones 5 en la alerta general, a todo producto que baje a 5 unidades o menos le sale la alerta.',
      },
      {
        title: 'Leer las alertas',
        steps: [
          'Entra a Inventario › Alertas.',
          'En "Stock bajo y agotados" ves el disponible, el mínimo y cuántas unidades vendiste en 30 días.',
          'La columna "Pedir" te sugiere cuántas unidades comprar según tus ventas de los últimos 30 días.',
          'Toca "Registrar compra" cuando te llegue el pedido para ir a Entradas.',
        ],
      },
      {
        title: 'Lotes por vencer',
        text: 'En "Lotes por vencer" elige la ventana (próximos 15, 30, 60 o 90 días). Cada lote muestra su fecha o "Vencido". Solo aparecen los lotes si registraste lote y fecha de vencimiento al hacer la entrada.',
      },
    ],
    faqs: [
      { q: 'No me sale ningún lote por vencer, ¿por qué?', a: 'Los lotes salen únicamente si, al registrar la entrada, llenaste "Lote" y "Vence".' },
      { q: '¿La sugerencia de pedido es exacta?', a: 'Es una ayuda calculada con tus ventas de los últimos 30 días. Tú decides cuánto comprar de verdad.' },
    ],
    links: [
      { label: 'Ir a Alertas', route: 'inventory-alerts' },
      { label: 'Ajustes del negocio', route: 'settings-preferences' },
      { label: 'Registrar entrada', route: 'inventory-entries' },
    ],
  },
  {
    slug: 'inventario-trasladar-sedes',
    module: 'Inventario',
    title: 'Trasladar productos entre sedes',
    summary: 'Mueve mercancía de una sede a otra, recíbela y cancela si hace falta.',
    icon: ArrowLeftRight,
    roles: ['OWNER', 'ADMIN', 'WAREHOUSE'],
    feature: 'transfers',
    paths: ['/inventario/traslados'],
    keywords: ['traslado', 'trasladar', 'mover mercancia', 'entre sedes', 'bodega', 'en transito', 'recibir traslado', 'cancelar traslado'],
    sections: [
      {
        title: 'Antes de empezar',
        text: 'Los traslados están disponibles desde el plan Pro (si tu plan no lo incluye verás un candado). Necesitas al menos dos sedes: las creas en Configuración › Sedes.',
      },
      {
        title: 'Crear el traslado',
        steps: [
          'Entra a Inventario › Traslados y toca "Nuevo traslado".',
          'En "Desde" elige la sede que envía y en "Hacia" la que recibe. Deben ser distintas.',
          'Busca los productos en "Productos" y escribe la cantidad de cada uno.',
          'Si quieres, agrega "Notas".',
          'Toca "Crear traslado".',
        ],
        text: 'Al crearlo, la mercancía sale de la sede de origen y queda "En tránsito" hasta que la reciban.',
        example: 'Pasas 12 cajas de jabón de la bodega principal a la tienda del centro: la bodega baja 12 y la tienda sube 12 cuando la reciban.',
      },
      {
        title: 'Recibir o cancelar',
        steps: [
          'En la pestaña "En tránsito" busca el traslado.',
          'Cuando llegue la mercancía a la sede destino toca "Recibir" y confirma. Se suma al stock de esa sede.',
          'Si no se va a enviar, toca "Cancelar" y confirma con "Cancelar traslado": la mercancía regresa a la sede de origen.',
          'Las pestañas "Recibidos", "Cancelados" y "Todos" guardan el historial. Toca un traslado para ver sus productos.',
        ],
      },
    ],
    faqs: [
      { q: '¿Por qué no puedo crear un traslado?', a: 'Puede ser que tengas una sola sede (necesitas al menos dos), que tu plan no lo incluya o que tu rol no sea Propietario, Administrador o Bodeguero.' },
      { q: '¿Quién recibe el traslado?', a: 'Alguien con permiso de inventario toca "Recibir" cuando llega la mercancía a la sede destino.' },
    ],
    links: [
      { label: 'Ir a Traslados', route: 'inventory-transfers' },
      { label: 'Mis sedes', route: 'settings-locations' },
    ],
  },
  {
    slug: 'inventario-conteo-fisico',
    module: 'Inventario',
    title: 'Hacer un conteo físico',
    summary: 'Cuenta lo que hay en la bodega, compara con el sistema y ajusta las diferencias.',
    icon: ClipboardCheck,
    roles: ['OWNER', 'ADMIN', 'WAREHOUSE'],
    feature: 'stockCounts',
    paths: ['/inventario/conteos'],
    keywords: ['conteo', 'inventario fisico', 'contar', 'diferencias', 'faltantes', 'sobrantes', 'cuadrar inventario', 'toma fisica'],
    sections: [
      {
        title: 'Antes de empezar',
        text: 'Los conteos están disponibles desde el plan Pro. Un conteo incluye todos los productos con stock registrado en la sede que elijas.',
      },
      {
        title: 'Iniciar y llenar el conteo',
        steps: [
          'Entra a Inventario › Conteos y toca "Nuevo conteo" (o "Iniciar conteo" si aún no tienes ninguno).',
          'Elige la "Sede" y, si quieres, escribe una nota como "conteo mensual". Toca "Iniciar conteo".',
          'En la lista escribe en la columna "Contado" lo que realmente ves en la bodega. La columna "Sistema" muestra lo que dice VendeYa y "Diferencia" se calcula sola.',
          'Usa el cuadro "Filtrar por nombre, SKU o código" para encontrar productos.',
          'Toca "Guardar avance" para seguir después. Arriba ves cuántos llevas en "Contados".',
        ],
        tip: 'Mientras cuentas, trata de no vender ni mover mercancía de esa sede, para que el número del sistema no cambie.',
      },
      {
        title: 'Cerrar el conteo',
        steps: [
          'Cuando termines toca "Cerrar conteo".',
          'Lee el aviso: los productos sin contar se ignoran. Toca "Cerrar y ajustar".',
          'Generamos ajustes por las diferencias. Los que superen el límite de aprobación quedan "Por aprobar".',
          'Revisa los ajustes creados en Inventario › Ajustes.',
        ],
        example: 'El sistema dice 10 cajas y tú cuentas 8: diferencia de -2. Al cerrar se crea un ajuste que resta 2.',
      },
    ],
    faqs: [
      { q: '¿Puedo dejar el conteo a medias?', a: 'Sí. Toca "Guardar avance" y vuelve después desde la lista de Conteos; los que están en curso aparecen como "Abierto".' },
      { q: '¿Qué pasa con los productos que no conté?', a: 'Se ignoran: no se ajustan.' },
    ],
    links: [
      { label: 'Ir a Conteos', route: 'inventory-counts' },
      { label: 'Ver los ajustes', route: 'inventory-adjustments' },
    ],
  },
  {
    slug: 'inventario-crear-proveedor',
    module: 'Inventario',
    title: 'Crear y editar un proveedor',
    summary: 'Registra a quién le compras, con NIT, teléfono y correo.',
    icon: Truck,
    roles: ['OWNER', 'ADMIN', 'WAREHOUSE'],
    paths: ['/inventario/proveedores'],
    keywords: ['proveedor', 'proveedores', 'nit', 'a quien le compro', 'crear proveedor', 'editar proveedor', 'eliminar proveedor'],
    sections: [
      {
        title: 'Crear un proveedor',
        steps: [
          'Entra a Inventario › Proveedores y toca "Nuevo proveedor".',
          'Escribe el "Nombre" (obligatorio). El "NIT", el "Teléfono" y el "Correo" son opcionales pero útiles.',
          'Toca "Guardar".',
        ],
        tip: 'Si un proveedor sale con la etiqueta "Falta NIT", agrégalo: lo necesitas para facturas de compra y retenciones.',
      },
      {
        title: 'Editar o eliminar',
        steps: [
          'Usa el lápiz de la fila para editar los datos.',
          'El bote de basura elimina el proveedor (solo Propietario y Administrador). Te pide confirmar; las entradas anteriores conservan la referencia.',
        ],
      },
      {
        title: 'Es la misma lista de Compras y gastos',
        text: 'Lo que crees o cambies aquí también aparece en Compras y gastos › Proveedores, y al revés. Allá completas los datos para la contabilidad (régimen y retenciones).',
      },
    ],
    faqs: [
      { q: '¿Para qué sirve el proveedor?', a: 'Para saber a quién le compraste cada mercancía: lo eliges al registrar una entrada.' },
      { q: '¿Quién puede crear proveedores?', a: 'Propietario, Administrador y Bodeguero. Eliminarlos solo Propietario y Administrador.' },
    ],
    links: [
      { label: 'Ir a Proveedores', route: 'inventory-suppliers' },
      { label: 'Registrar entrada', route: 'inventory-entries' },
    ],
  },

  // ───────────────────────── Punto de venta ─────────────────────────
  {
    slug: 'pos-preparar-caja',
    module: 'Punto de venta',
    title: 'Crear cajas y preparar a tus cajeros',
    summary: 'Crea una caja por sede, desactívala, invita cajeros y deja listo el PIN de supervisor.',
    icon: Monitor,
    roles: ['OWNER', 'ADMIN'],
    feature: 'pos',
    paths: ['/punto-de-venta/cajas'],
    keywords: ['crear caja', 'cajas', 'cajero', 'nueva caja', 'desactivar caja', 'renombrar caja', 'asignar cajero', 'sede', 'configurar pos'],
    sections: [
      {
        title: 'Antes de empezar',
        text: 'El punto de venta está en los planes Pro y Distribuidor. Solo el Propietario y el Administrador crean y administran cajas. La portada del módulo trae una lista "Antes de empezar" que te muestra qué te falta.',
      },
      {
        title: 'Crear una caja',
        steps: [
          'Entra a Punto de venta › Cajas y toca "Nueva caja".',
          'Escribe el "Nombre": por ejemplo Caja 1, Caja rápida o Mostrador 2.',
          'Elige la "Sede". Después de crearla ya no se puede cambiar.',
          'Toca "Crear caja". Los cajeros de esa sede ya pueden elegirla al abrir turno.',
        ],
        tip: 'Cada sede donde vendes en mostrador necesita al menos una caja activa. Cada caja tiene un solo turno abierto a la vez.',
      },
      {
        title: 'Renombrar o desactivar',
        steps: [
          'Usa el lápiz para renombrar la caja.',
          'Usa el interruptor "activa" para desactivarla: los cajeros ya no podrán abrir turnos en ella y el historial se conserva.',
          'Si la caja tiene un turno abierto no se puede desactivar: ciérralo primero desde el punto de venta.',
        ],
      },
      {
        title: 'Cajeros',
        steps: [
          'Ve a Configuración › Equipo e invita a tus cajeros con el rol "Cajero".',
          'Asígnales la sede de su caja.',
        ],
        text: 'El cajero no ve costos ni otras áreas del panel; trabaja en la app de caja.',
      },
    ],
    faqs: [
      { q: '¿Puedo tener varias cajas en una sede?', a: 'Sí. Crea una por cada punto de cobro y cada una lleva su propio turno y arqueo.' },
      { q: '¿Por qué no me aparece el módulo?', a: 'Tu plan debe incluir el punto de venta (Pro o Distribuidor) y tu rol debe tener acceso. Si ves un candado, pide al dueño que mejore el plan.' },
    ],
    links: [
      { label: 'Ir a Cajas', route: 'pos-registers' },
      { label: 'Equipo', route: 'settings-team' },
      { label: 'Mis sedes', route: 'settings-locations' },
    ],
  },
  {
    slug: 'pos-configuracion',
    module: 'Punto de venta',
    title: 'Definir el PIN de supervisor y las reglas de la caja',
    summary: 'Tu PIN, el descuento máximo, la diferencia permitida al cerrar, el documento por defecto y vender sin stock.',
    icon: Settings,
    roles: ['OWNER', 'ADMIN'],
    feature: 'pos',
    paths: ['/punto-de-venta/configuracion'],
    keywords: ['pin', 'supervisor', 'descuento maximo', 'diferencia maxima', 'vender sin stock', 'tirilla', 'pie de tirilla', 'documento por defecto', 'configuracion pos'],
    sections: [
      {
        title: 'Tu PIN de supervisor',
        steps: [
          'Entra a Punto de venta › Configuración del POS.',
          'En "Mi PIN de supervisor" escribe el "Nuevo PIN" (entre 4 y 6 dígitos) y confírmalo en "Confirma el PIN".',
          'Toca "Guardar PIN".',
        ],
        text: 'El PIN es personal: cada propietario o administrador define el suyo. La caja lo pide para autorizar descuentos altos, anular ventas y cerrar caja con una diferencia grande.',
        tip: 'Evita claves fáciles como 1234 o 1111 y no se lo des a los cajeros.',
      },
      {
        title: 'Reglas de la caja',
        steps: [
          '"Descuento máximo sin supervisor": porcentaje por encima del cual la caja pide el PIN.',
          '"Diferencia máxima al cerrar caja sin supervisor": en pesos. Si al cerrar falta o sobra más que esto en efectivo, la caja pide PIN y motivo. Con 0 lo pide siempre que haya diferencia.',
          '"Documento por defecto": "Documento equivalente POS electrónico" o "Solo tirilla (sin documento DIAN)". El cajero puede cambiarlo en cada venta.',
          '"Mensaje al pie de la tirilla" (opcional, máximo 300 letras).',
          '"Permitir vender sin stock": déjalo apagado para que la caja no venda lo que no tienes.',
          'Toca "Guardar". La caja toma los cambios la próxima vez que se sincronice.',
        ],
        example: 'Con descuento máximo 10 % y una venta de $50.000, un descuento de $6.000 (12 %) necesita el PIN del supervisor; uno de $4.000 (8 %) no.',
      },
    ],
    faqs: [
      { q: '¿Qué pasa si enciendo "Permitir vender sin stock"?', a: 'Se podrá vender aunque no haya existencias y el inventario puede quedar descuadrado. Revisa las alertas de sobreventa en el reporte del turno.' },
      { q: '¿Qué valores usa la caja si no configuro nada?', a: 'Valores por defecto: descuento máximo de 10 % y diferencia máxima de $50.000 al cerrar.' },
      { q: '¿Quién puede entrar a esta pantalla?', a: 'Solo Propietario y Administrador.' },
    ],
    links: [
      { label: 'Configuración del POS', route: 'pos-settings' },
      { label: 'Cajas', route: 'pos-registers' },
    ],
  },
  {
    slug: 'pos-abrir-caja',
    module: 'Punto de venta',
    title: 'Abrir la caja al empezar el día',
    summary: 'Entra a la app de caja, elige tu caja y escribe la base inicial para empezar el turno.',
    icon: Vault,
    roles: ['OWNER', 'ADMIN', 'SELLER', 'CASHIER'],
    feature: 'pos',
    keywords: ['abrir caja', 'apertura', 'base inicial', 'empezar turno', 'denominaciones', 'billetes y monedas', 'iniciar dia'],
    sections: [
      {
        title: 'Abrir el turno',
        steps: [
          'En el panel entra a Punto de venta y toca "Abrir punto de venta". La caja se abre en otra pestaña; puede pedirte tu correo y contraseña.',
          'En la pantalla "Abrir caja" elige tu caja en la lista (si dice "En uso por otro cajero" está ocupada).',
          'En "Base inicial en efectivo" escribe cuánta plata dejas en la caja para dar cambio. O marca "Contar por denominaciones" y cuenta billetes y monedas.',
          'Toca el botón "Abrir caja con …" (con el valor de tu base).',
        ],
        example: 'Empiezas con $100.000 en billetes y monedas pequeñas para dar cambio: esa es tu base.',
        tip: 'Úsala en el computador o tableta del mostrador. Desde el navegador puedes guardarla como app.',
      },
      {
        title: 'Si no te deja abrir',
        text: 'Revisa que tu plan incluya el punto de venta (Pro o Distribuidor), que tu administrador haya creado una caja en tu sede y que tu rol sea Cajero, Vendedor, Administrador o Propietario.',
      },
    ],
    faqs: [
      { q: '¿Qué es la base?', a: 'La plata en efectivo con la que empiezas el turno. Se suma al efectivo esperado cuando cierres la caja.' },
      { q: '¿Si cierro el navegador pierdo el turno?', a: 'No. El turno sigue abierto en el servidor y se retoma cuando vuelves a entrar.' },
    ],
    links: [
      { label: 'Ir al Punto de venta', route: 'pos' },
      { label: 'Cajas', route: 'pos-registers' },
    ],
  },
  {
    slug: 'pos-hacer-venta',
    module: 'Punto de venta',
    title: 'Hacer una venta en el POS',
    summary: 'Busca o escanea productos, agrega cliente y cobra en efectivo con su cambio.',
    icon: ShoppingCart,
    roles: ['OWNER', 'ADMIN', 'SELLER', 'CASHIER'],
    feature: 'pos',
    keywords: ['vender', 'venta', 'cobrar', 'escanear', 'codigo de barras', 'buscar producto', 'carrito', 'cliente', 'efectivo', 'cambio', 'tirilla', 'mostrador'],
    sections: [
      {
        title: 'Armar la cuenta',
        steps: [
          'En la app de caja abre la pestaña "Vender".',
          'Escribe el nombre o el código en "Buscar o escanear código (F2)", o escanea el código de barras con el lector. También puedes tocar el producto en el catálogo.',
          'En el carrito usa los botones de restar y sumar para cambiar la cantidad, o quita la línea con el icono de quitar.',
          'Si hace falta, agrega bolsas plásticas en "Bolsas plásticas".',
        ],
        tip: 'Si un producto sale "Agotado", la caja no lo vende, a menos que el administrador active "Permitir vender sin stock".',
      },
      {
        title: 'Elegir el cliente y el documento',
        steps: [
          'Por defecto la venta es a "Consumidor final". Toca esa casilla para elegir un cliente o crear uno nuevo. Para quitarlo toca la X.',
          'En "Documento" elige la tirilla o una factura electrónica. La factura exige un cliente con cédula o NIT y conexión a internet.',
        ],
      },
      {
        title: 'Cobrar en efectivo',
        steps: [
          'Toca "Cobrar" (o presiona F9). Se abre la ventana "Cobrar" con el Total, lo que Falta y el Cambio.',
          'Deja elegido "Efectivo". Toca "Exacto" o un billete rápido, o escribe lo que te dan en "Recibido en efectivo".',
          'Revisa el "Cambio" y toca "Confirmar …".',
        ],
        example: 'La cuenta da $37.500 y el cliente te da $50.000: el cambio que debes devolver es $12.500.',
      },
      {
        title: 'Ver y anular ventas',
        text: 'En la pestaña "Ventas" (o con F4 desde "Vender") ves las ventas del turno y puedes ver la tirilla. Para "Anular venta" necesitas conexión, escribir un "Motivo" y el PIN del supervisor.',
      },
    ],
    faqs: [
      { q: '¿Qué hago si el lector de código no lee un producto?', a: 'Escribe el nombre o el código a mano en el buscador (F2).' },
      { q: '¿Qué teclas rápidas hay?', a: 'F2 para buscar o escanear, F4 para ver las ventas del turno y F9 para cobrar.' },
      { q: '¿Puedo cambiar la cantidad después de agregar el producto?', a: 'Sí, en el carrito antes de cobrar. Una vez cobrada la venta, para corregirla hay que anularla.' },
    ],
    links: [
      { label: 'Ir al Punto de venta', route: 'pos' },
      { label: 'Configuración del POS', route: 'pos-settings' },
    ],
  },
  {
    slug: 'pos-descuentos',
    module: 'Punto de venta',
    title: 'Dar un descuento en el POS',
    summary: 'Aplica un descuento a una línea o a toda la venta, y cuándo se pide el PIN del supervisor.',
    icon: Percent,
    roles: ['OWNER', 'ADMIN', 'SELLER', 'CASHIER'],
    feature: 'pos',
    keywords: ['descuento', 'rebaja', 'promocion', 'supervisor', 'pin', 'descuento global', 'descuento de linea'],
    sections: [
      {
        title: 'Aplicar el descuento',
        steps: [
          'Con los productos ya en el carrito, busca el campo "Descuento de la línea" del producto, o el de "Descuento global ($)" para toda la cuenta.',
          'Escribe el valor en pesos.',
          'Mira el resumen: "Subtotal", "Descuentos de línea", "Descuento global" y "Total".',
        ],
        example: 'Cuenta de $50.000 con descuento global de $4.000: el total a cobrar queda en $46.000.',
      },
      {
        title: 'Cuándo pide supervisor',
        text: 'Si el descuento pasa el porcentaje máximo definido en Punto de venta › Configuración del POS ("Descuento máximo sin supervisor", 10 % por defecto), la caja pide el PIN de un supervisor. Cuando lo aprueba, el carrito muestra "Descuento aprobado por supervisor".',
      },
    ],
    faqs: [
      { q: '¿Quién es el supervisor?', a: 'Un Propietario o Administrador que haya definido su PIN en Configuración del POS.' },
      { q: '¿Cómo cambio el límite de descuento?', a: 'En Punto de venta › Configuración del POS, en "Descuento máximo sin supervisor".' },
    ],
    links: [
      { label: 'Configuración del POS', route: 'pos-settings' },
      { label: 'Ir al Punto de venta', route: 'pos' },
    ],
  },
  {
    slug: 'pos-pago-mixto',
    module: 'Punto de venta',
    title: 'Cobrar con dos medios de pago',
    summary: 'Divide una cuenta entre efectivo, datáfono, Nequi, Bre-B o transferencia.',
    icon: CreditCard,
    roles: ['OWNER', 'ADMIN', 'SELLER', 'CASHIER'],
    feature: 'pos',
    keywords: ['pago mixto', 'dos medios de pago', 'efectivo y tarjeta', 'nequi', 'bre-b', 'datafono', 'transferencia', 'pago parcial', 'voucher', 'referencia'],
    sections: [
      {
        title: 'Pagar una parte con cada medio',
        steps: [
          'Toca "Cobrar" (F9).',
          'Elige el primer medio: "Efectivo", "Datáfono", "Nequi", "Bre-B" o "Transferencia".',
          'Escribe el "Monto" que paga con ese medio (con tarjeta puedes anotar la "Referencia del voucher"; con los otros la referencia es opcional).',
          'Toca "Agregar pago parcial (mixto)". Aparece en "Pagos agregados" y la casilla "Falta" baja.',
          'Elige el segundo medio y escribe lo que falta. Si es efectivo, escribe lo recibido y revisa el "Cambio".',
          'Cuando "Falta" quede en $0 toca "Confirmar …".',
        ],
        example: 'La cuenta es $80.000. El cliente paga $30.000 por Nequi y el resto en efectivo: agregas $30.000 en Nequi y luego cobras $50.000 en efectivo.',
        tip: 'Si te equivocas, quita el pago agregado con el icono del bote de basura.',
      },
    ],
    faqs: [
      { q: '¿Datáfono o Nequi se conectan solos a VendeYa?', a: 'No. Tú cobras en tu datáfono o en tu app como siempre y en la caja registras con qué medio te pagaron.' },
      { q: '¿Para qué sirve la referencia?', a: 'Para guardar el número del voucher o del comprobante y poder cuadrar después.' },
    ],
    links: [
      { label: 'Ir al Punto de venta', route: 'pos' },
      { label: 'Turnos y arqueos', route: 'pos-sessions' },
    ],
  },
  {
    slug: 'pos-movimientos-de-caja',
    module: 'Punto de venta',
    title: 'Registrar ingresos, egresos y retiros de la caja',
    summary: 'Anota la plata que entra o sale de la caja durante el día para que el arqueo cuadre.',
    icon: Calculator,
    roles: ['OWNER', 'ADMIN', 'SELLER', 'CASHIER'],
    feature: 'pos',
    keywords: ['ingreso', 'egreso', 'retiro', 'caja fuerte', 'gasto de caja', 'movimiento de caja', 'sacar plata de la caja', 'domicilio'],
    sections: [
      {
        title: 'Registrar un movimiento',
        steps: [
          'En la app de caja abre la pestaña "Caja". Abajo de los totales está "Movimientos de caja".',
          'En "Tipo de movimiento" elige "Ingreso", "Egreso" o "Retiro a caja fuerte".',
          'Escribe el "Monto" y el "Motivo" (mínimo 3 letras), por ejemplo "Pago domiciliario".',
          'Toca el botón "Registrar …".',
        ],
        example: 'Sacas $20.000 de la caja para pagar el hielo: Egreso de $20.000 con motivo "Compra de hielo". El efectivo esperado baja $20.000.',
        tip: 'Si no los anotas, al cierre te saldrá un faltante o sobrante que en realidad no lo es.',
      },
    ],
    faqs: [
      { q: '¿Cuál es la diferencia entre egreso y retiro a caja fuerte?', a: 'Egreso es plata que sale para pagar algo. Retiro a caja fuerte es plata que sacas de la caja para guardarla. Los dos restan del efectivo esperado.' },
      { q: '¿Puedo borrar un movimiento?', a: 'La pantalla no ofrece borrarlo. Si te equivocas, registra el movimiento contrario con un motivo claro.' },
    ],
    links: [
      { label: 'Turnos y arqueos', route: 'pos-sessions' },
      { label: 'Ir al Punto de venta', route: 'pos' },
    ],
  },
  {
    slug: 'pos-cerrar-caja-arqueo',
    module: 'Punto de venta',
    title: 'Cerrar la caja y hacer el arqueo',
    summary: 'Cuenta el efectivo, compara con lo esperado y cierra el turno con su informe Z.',
    icon: Lock,
    roles: ['OWNER', 'ADMIN', 'SELLER', 'CASHIER'],
    feature: 'pos',
    keywords: ['cerrar caja', 'arqueo', 'cierre', 'faltante', 'sobrante', 'cuadrar caja', 'contar billetes', 'informe z', 'cierre de turno'],
    sections: [
      {
        title: 'Cerrar el turno',
        steps: [
          'En la app de caja abre la pestaña "Caja" y baja a "Cerrar caja (arqueo)".',
          'Cuenta los billetes y monedas en el contador de denominaciones.',
          'En "Otros medios contados (vouchers, comprobantes)" escribe lo que sumaste de datáfono, Nequi, Bre-B y transferencias.',
          'Si quieres, escribe una "Notas".',
          'Mira la tabla "Esperado", "Contado" y "Diferencia". Si hay diferencia puedes tocar "Volver a contar".',
          'Toca "Cerrar caja".',
        ],
        example: 'Base $100.000 + ventas en efectivo $350.000 − egreso de $20.000 = esperado $430.000. Si cuentas $425.000 hay un faltante de $5.000.',
      },
      {
        title: 'Si la diferencia es grande',
        text: 'Si el faltante o sobrante en efectivo supera el límite de "Diferencia máxima al cerrar caja sin supervisor" (por defecto $50.000), debes escribir el motivo y tocar "Pedir aprobación del supervisor" para que un Propietario o Administrador ponga su PIN. Esto requiere conexión.',
      },
      {
        title: 'Con ventas pendientes o sin internet',
        text: 'Si hay operaciones sin sincronizar, la caja intenta enviarlas antes de cerrar. Puedes marcar "Cerrar de todas formas con operaciones pendientes", pero el servidor recalculará el esperado cuando lleguen y la diferencia puede cambiar. Sin conexión el cierre se guarda y se envía al reconectar; el informe Z estará disponible después.',
      },
      {
        title: 'Después de cerrar',
        text: 'Verás "Caja cerrada" con el resumen por medio de pago. Toca "Ver informe Z" para abrir el PDF, o "Abrir otra caja" para empezar otro turno.',
      },
    ],
    faqs: [
      { q: '¿Dónde veo cerrados los turnos de antes?', a: 'En Punto de venta › Turnos y arqueos. Allí también puedes descargar el informe Z.' },
      { q: '¿Qué pasa si cierro con $0 en la caja?', a: 'La caja te pide confirmar que realmente quedó en cero antes de cerrar.' },
    ],
    links: [
      { label: 'Turnos y arqueos', route: 'pos-sessions' },
      { label: 'Configuración del POS', route: 'pos-settings' },
    ],
  },
  {
    slug: 'pos-sin-internet',
    module: 'Punto de venta',
    title: 'Vender cuando se cae el internet',
    summary: 'Cómo sigue vendiendo la caja sin conexión y qué revisar antes de cerrar sesión.',
    icon: WifiOff,
    roles: ['OWNER', 'ADMIN', 'SELLER', 'CASHIER'],
    feature: 'pos',
    keywords: ['sin internet', 'offline', 'sin conexion', 'sincronizar', 'pendientes', 'se cayo el internet', 'cerrar sesion'],
    sections: [
      {
        title: 'Qué pasa cuando se cae la conexión',
        text: 'La caja sigue vendiendo con el catálogo y los precios guardados en el equipo. Las ventas se guardan en el computador y se envían solas cuando vuelve internet, sin duplicarse. La tirilla sale con un número provisional.',
      },
      {
        title: 'Qué sí necesita conexión',
        steps: [
          'Anular una venta.',
          'Pedir la aprobación del supervisor con su PIN.',
          'Emitir una factura electrónica.',
        ],
      },
      {
        title: 'Antes de cerrar sesión',
        steps: [
          'Mira el indicador de estado de la caja: te dice si hay ventas pendientes por enviar.',
          'Espera a que se sincronicen. Si cierras sesión con pendientes, la caja te avisa que se BORRARÁN de este equipo.',
          'Solo si ya no hay otra opción marca que lo entiendes y toca "Cerrar sesión".',
        ],
        tip: 'Cerrar la sesión no cierra el turno: la caja sigue abierta en el servidor y se retoma al volver a ingresar.',
      },
    ],
    faqs: [
      { q: '¿Puedo cerrar la caja sin internet?', a: 'Sí. El cierre se guarda y se envía cuando vuelva la conexión; el informe Z estará disponible después.' },
      { q: '¿Con qué precios vende sin internet?', a: 'Con el catálogo y los precios que la caja tiene guardados en el equipo.' },
    ],
    links: [
      { label: 'Ir al Punto de venta', route: 'pos' },
      { label: 'Turnos y arqueos', route: 'pos-sessions' },
    ],
  },
  {
    slug: 'pos-turnos-y-arqueos',
    module: 'Punto de venta',
    title: 'Revisar los turnos y arqueos de cada cajero',
    summary: 'Consulta cada apertura y cierre con lo esperado, lo contado y la diferencia, y descarga el informe Z.',
    icon: FileDown,
    roles: ['OWNER', 'ADMIN', 'ACCOUNTANT', 'READONLY'],
    feature: 'pos',
    paths: ['/punto-de-venta/turnos'],
    keywords: ['turnos', 'arqueos', 'diferencia de caja', 'faltante', 'sobrante', 'informe z', 'cierre de caja', 'revisar cajero'],
    sections: [
      {
        title: 'Buscar un turno',
        steps: [
          'Entra a Punto de venta › Turnos y arqueos.',
          'Ajusta las fechas "Desde" y "Hasta" (por defecto, los últimos 7 días).',
          'Filtra por "Caja" o por "Cajero" si lo necesitas.',
          'Toca un turno para abrir su detalle.',
        ],
      },
      {
        title: 'Leer el detalle',
        text: 'El detalle muestra caja, cajero, apertura, cierre, ventas, base y la "Diferencia en efectivo" (Faltante, Sobrante o Cuadra). Más abajo ves cómo se calculó el "Efectivo esperado": base de apertura + ventas en efectivo − devoluciones + ingresos − egresos − retiros a caja fuerte. También hay una tabla por medio de pago con Esperado, Contado y Diferencia, y las notas del cierre.',
        steps: [
          'Si el turno sigue abierto, el arqueo aparece cuando el cajero lo cierre.',
          'En un turno cerrado toca "Informe Z (PDF)" para descargarlo o imprimirlo.',
        ],
        tip: 'Si ves el aviso de ventas pendientes de sincronizar, las cifras pueden cambiar cuando lleguen.',
      },
    ],
    faqs: [
      { q: '¿Quién puede ver los turnos?', a: 'Propietario, Administrador, Contador y Solo lectura.' },
      { q: '¿Puedo corregir un arqueo cerrado?', a: 'Desde esta pantalla no: solo se consulta. Las diferencias quedan registradas para que las revises con tu cajero.' },
    ],
    links: [
      { label: 'Turnos y arqueos', route: 'pos-sessions' },
      { label: 'Reportes del POS', route: 'pos-reports' },
    ],
  },
  {
    slug: 'pos-reportes',
    module: 'Punto de venta',
    title: 'Ver los reportes del punto de venta',
    summary: 'Ventas de mostrador por caja, cajero, medio de pago y hora, y exportarlas a Excel.',
    icon: BarChart3,
    roles: ['OWNER', 'ADMIN', 'ACCOUNTANT', 'READONLY'],
    feature: 'pos',
    paths: ['/punto-de-venta/reportes'],
    keywords: ['reporte', 'ventas por cajero', 'ventas por hora', 'tiquete promedio', 'por caja', 'medio de pago', 'exportar excel', 'cuanto vendi'],
    sections: [
      {
        title: 'Ver un periodo',
        steps: [
          'Entra a Punto de venta › Reportes.',
          'Toca "Hoy", "7 días" o "Este mes", o escribe las fechas "Desde" y "Hasta".',
          'Mira los números de arriba: "Ventas", "Tiquetes", "Tiquete promedio" y "Diferencias de caja".',
          'Abajo están "Ventas por hora del día", "Por medio de pago", "Por caja" y "Por cajero".',
        ],
        example: 'Si vendiste $600.000 en 20 tiquetes, el tiquete promedio es $30.000.',
      },
      {
        title: 'Llevarlo a Excel',
        steps: ['Toca "Exportar a Excel". Se descarga un archivo con el periodo que elegiste.'],
        tip: 'La hora con más ventas te ayuda a decidir cuándo poner más cajeros o abastecer.',
      },
    ],
    faqs: [
      { q: '¿Qué es un tiquete?', a: 'Cada venta cobrada en el mostrador.' },
      { q: '¿Estas ventas incluyen pedidos de la tienda en línea?', a: 'No. Este reporte es solo de las ventas hechas en el punto de venta.' },
    ],
    links: [
      { label: 'Reportes del POS', route: 'pos-reports' },
      { label: 'Turnos y arqueos', route: 'pos-sessions' },
    ],
  },
];
