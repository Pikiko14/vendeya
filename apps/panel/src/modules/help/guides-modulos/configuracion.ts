import {
  BarChart3,
  Building2,
  CalendarOff,
  Camera,
  Coins,
  CreditCard,
  Download,
  FileText,
  Filter,
  Gauge,
  GitCompareArrows,
  Gem,
  History,
  KeyRound,
  Landmark,
  MapPin,
  MapPinned,
  Megaphone,
  MessageSquareText,
  PackageX,
  Pencil,
  Radar,
  ReceiptText,
  Send,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Store,
  Truck,
  UserCog,
  UserMinus,
  UserPlus,
  Wallet,
  Warehouse,
} from 'lucide-vue-next';
import type { Guide } from '../search';

/**
 * Guías por acción de "Configuración y cuenta", "IA y reportes" y "Plataforma". Todo lo que dicen sale de las
 * pantallas de settings, billing, ai, reports y platform: si cambias una pantalla, actualiza su guía.
 */
export const CONFIGURACION_GUIDES: Guide[] = [
  // ───────────────────────── Configuración y cuenta: negocio y datos fiscales ─────────────────────────
  {
    slug: 'editar-datos-del-negocio',
    module: 'Configuración y cuenta',
    title: 'Cambiar los datos de tu negocio y la dirección de tu catálogo',
    summary: 'Corrige el nombre, el contacto, el WhatsApp y el enlace con el que tus clientes encuentran tu catálogo.',
    icon: Building2,
    roles: ['OWNER', 'ADMIN'],
    paths: ['/configuracion/negocio'],
    keywords: ['negocio', 'nombre del negocio', 'telefono', 'correo', 'whatsapp', 'ciudad', 'enlace', 'direccion del catalogo', 'slug', 'tipo de negocio', 'cedula', 'nit'],
    sections: [
      {
        title: 'Editar los datos',
        steps: [
          'Entra a Configuración › Negocio.',
          'Cambia lo que necesites: "Nombre del negocio", "Tipo de documento" (NIT o Cédula de ciudadanía), "Número de documento", "Tipo de negocio", "Ciudad", "Teléfono", "WhatsApp del negocio" y "Correo de contacto".',
          'Toca "Guardar cambios". Si te arrepientes antes de guardar, toca "Descartar".',
        ],
        tip: 'Estos datos salen en tu catálogo, recibos y mensajes. El número de "WhatsApp del negocio" es el del botón de WhatsApp del catálogo.',
      },
      {
        title: 'Cambiar la dirección de tu catálogo',
        text: 'El campo "Dirección de tu catálogo" es la parte final del enlace que compartes con tus clientes. Usa de 3 a 40 caracteres: minúsculas, números y guiones.',
        steps: [
          'En "Dirección de tu catálogo" escribe el nombre nuevo, por ejemplo "tienda-de-maria".',
          'Al salir del campo lo arreglamos solos (minúsculas y sin espacios).',
          'Toca "Guardar cambios" y comparte el enlace nuevo.',
        ],
        tip: 'Ojo: si la cambias, los enlaces anteriores dejan de funcionar. Avísales a tus clientes y actualiza tus redes.',
      },
    ],
    faqs: [
      { q: '¿Aquí pongo los datos para facturar a la DIAN?', a: 'No. Eso va en Configuración › Datos fiscales; ahí está el asistente. Esta pantalla es la información general del negocio.' },
      { q: 'Me dice "Solo dígitos, puntos y guion (5 a 20)"', a: 'Escribe el número de documento sin letras ni espacios. Se permiten puntos y un guion, por ejemplo 900.123.456-7.' },
    ],
    links: [
      { label: 'Ir a Negocio', route: 'settings-business' },
      { label: 'Datos fiscales', route: 'settings-fiscal' },
    ],
  },
  {
    slug: 'completar-datos-fiscales-asistente',
    module: 'Configuración y cuenta',
    title: 'Completar tus datos fiscales con el asistente',
    summary: 'Cuatro pasos cortos para llenar una sola vez tu NIT, régimen, correo de facturación y contabilidad. Los usan facturación, contabilidad, impuestos y el POS.',
    icon: Landmark,
    roles: ['OWNER', 'ADMIN', 'ACCOUNTANT'],
    paths: ['/configuracion/fiscal'],
    keywords: ['datos fiscales', 'asistente', 'nit', 'rut', 'dian', 'regimen', 'simple', 'iva', 'responsabilidades', 'razon social', 'dv', 'digito de verificacion', 'marco contable', 'persona natural', 'persona juridica'],
    sections: [
      {
        title: 'Antes de empezar',
        text: 'Ten a la mano tu RUT. Cópialo tal como aparece: la DIAN rechaza facturas con datos distintos. Si tu rol solo permite ver, la pantalla te lo avisa y no podrás cambiar nada.',
      },
      {
        title: 'Abrir el asistente',
        steps: [
          'Entra a Configuración › Datos fiscales.',
          'Toca "Usar el asistente" (arriba a la derecha). Si es la primera vez, también verás el aviso "¿Primera vez aquí?" con "Empezar el asistente".',
        ],
      },
      {
        title: 'Los 4 pasos',
        steps: [
          '"Quién eres": elige Persona natural o Persona jurídica (empresa), el tipo de documento, el NIT (sin dígito de verificación: lo calculamos solos), el nombre completo o razón social y, si quieres, el nombre comercial.',
          '"Cómo tributas": elige Régimen ordinario o Régimen SIMPLE (si es SIMPLE, escoge el "Grupo de actividad del SIMPLE"), contesta si cobras IVA, marca las responsabilidades de tu RUT (casilla 53) y si practicas retención en la fuente.',
          '"Dónde facturas": correo de facturación, teléfono, dirección como en el RUT y municipio principal.',
          '"Tu contabilidad": tipo de negocio y marco contable. Abajo ves el resumen "Así quedarán tus datos".',
          'Toca "Siguiente" en cada paso y, al final, "Guardar y terminar". Con "Atrás" puedes corregir; con "Ahora no" sales sin guardar.',
        ],
        tip: 'Si no estás seguro de si eres responsable de IVA, escoge "No estoy seguro (lo reviso con mi contador)": se asume que sí hasta que lo confirmes.',
      },
      {
        title: 'Después, sin el asistente',
        text: 'En la misma pantalla puedes cambiar cualquier dato y tocar "Guardar datos fiscales". Arriba, "Lo que falta" te dice qué datos faltan. El interruptor "Modo contador" muestra nombres técnicos para quien lleva tu contabilidad.',
      },
    ],
    faqs: [
      { q: '¿Tengo que repetir estos datos en facturación o contabilidad?', a: 'No. Se escriben una sola vez aquí y los demás módulos los leen de este lugar.' },
      { q: 'No sé mi régimen ni mis responsabilidades', a: 'Míralos en tu RUT o pregúntale a tu contador. El régimen ordinario es el más común; el SIMPLE paga un anticipo cada dos meses.' },
      { q: '¿Y si el municipio no aparece?', a: 'Escribe el nombre en el buscador "Municipio principal" y elígelo de la lista; si te sugerimos uno, puedes usarlo.' },
    ],
    links: [
      { label: 'Ir a Datos fiscales', route: 'settings-fiscal' },
      { label: 'Revisar tus sedes', route: 'settings-locations' },
    ],
  },
  {
    slug: 'confirmar-periodicidad-iva',
    module: 'Configuración y cuenta',
    title: 'Confirmar cada cuánto declaras IVA y revisar diferencias',
    summary: 'Elige la periodicidad de tu IVA con la sugerencia de VendeYa y marca como revisados los datos que antes no coincidían.',
    icon: GitCompareArrows,
    roles: ['OWNER', 'ADMIN', 'ACCOUNTANT'],
    keywords: ['iva', 'periodicidad', 'bimestral', 'cuatrimestral', 'declarar iva', 'formulario 300', 'diferencias', 'conflictos', 'revisado', 'contador'],
    sections: [
      {
        title: 'Confirmar la periodicidad',
        text: 'Esta tarjeta aparece al final de Datos fiscales solo si eres responsable de IVA. Si no lo eres, verás "No declaras IVA" y no tienes que hacer nada.',
        steps: [
          'Entra a Configuración › Datos fiscales y baja hasta "¿Cada cuánto declaras IVA?".',
          'Lee "Te sugerimos": muestra la periodicidad, el motivo y los ingresos del año anterior frente al tope.',
          'Elige una opción. La sugerida lleva la etiqueta "Sugerida".',
          'Si tu contabilidad en VendeYa no tiene todo el año anterior, escribe los "Ingresos brutos" de ese año.',
          'Si elegiste una distinta a la sugerida, escribe el "Motivo" (es obligatorio).',
          'Marca "Lo revisé con mi contador (o soy el contador)" y toca "Confirmar periodicidad".',
        ],
        tip: 'Mientras no la confirmes verás la etiqueta "Sin confirmar". Después dirá "Confirmada" con la fecha.',
      },
      {
        title: 'Revisar diferencias entre módulos',
        text: 'Antes, cada módulo guardaba su propia copia de los datos. Si alguno no coincidía, dejamos el valor más reciente y te avisamos con "Hay N diferencia(s) por revisar".',
        steps: [
          'Toca "Revisar" en ese aviso, o baja a "Revisión de diferencias".',
          'En cada una ves lo que quedó y de dónde viene, y los otros valores.',
          'Si lo que quedó es correcto, toca "Marcar revisado" (o "Marcar todas revisadas" si hay varias).',
          'Si no es correcto, corrígelo arriba, guarda y luego márcalo como revisado.',
        ],
      },
    ],
    faqs: [
      { q: '¿Por qué me sugieren esa periodicidad?', a: 'Se compara lo que facturaste el año anterior con el tope en UVT. La tarjeta te muestra las cifras que usó.' },
      { q: '¿Puedo cambiarla después?', a: 'Sí. En la misma tarjeta aparece "Cambiar la periodicidad" y se vuelve a confirmar.' },
    ],
    links: [{ label: 'Ir a Datos fiscales', route: 'settings-fiscal' }],
  },
  {
    slug: 'datos-fiscales-de-una-sede',
    module: 'Configuración y cuenta',
    title: 'Completar el municipio, la actividad (CIIU) y el ICA de una sede',
    summary: 'Cada sede tiene su municipio, su actividad y su tarifa de ICA; con eso calculamos el impuesto municipal.',
    icon: MapPin,
    roles: ['OWNER', 'ADMIN', 'ACCOUNTANT'],
    keywords: ['ica', 'ciiu', 'actividad economica', 'municipio', 'sede', 'avisos y tableros', 'sobretasa bomberil', 'impuesto al consumo', 'tarifa', 'sede principal', 'faltan sus datos fiscales'],
    sections: [
      {
        title: 'Abrir la sección fiscal de la sede',
        steps: [
          'Entra a Configuración › Sedes. Las sedes con datos incompletos muestran "Faltan sus datos fiscales" o "Falta la actividad CIIU".',
          'Abre la sede y entra a la pestaña "Datos fiscales".',
        ],
      },
      {
        title: 'Llenar la sede',
        steps: [
          '"Municipio de la sede": búscalo y elígelo de la lista.',
          '"Actividad principal (CIIU)": busca por código o por una palabra (por ejemplo "tienda") y elige la tuya. Puedes agregar hasta 10 "Actividades secundarias" de tu RUT.',
          '"Declaro ICA en este municipio": déjalo prendido salvo que tu contador diga lo contrario.',
          'Mira la "Tarifa del ICA" sugerida. Si tu contador te dio otra, prende "Usar otra tarifa", escribe la tarifa propia y de dónde sale.',
          'Prende "Tiene aviso a la calle" o "Vende con impuesto al consumo (restaurante o bar)" si aplica, y "Sede principal" si es la principal (solo una puede serlo).',
          'Toca "Guardar datos fiscales".',
        ],
        tip: 'Si ves "Por validar con tu contador", la tarifa es una sugerencia: confírmala con quien lleva tu contabilidad.',
      },
    ],
    faqs: [
      { q: 'Mi sede es solo bodega, ¿debo llenar esto?', a: 'Las bodegas aparecen como "Sin datos fiscales"; los avisos de faltantes son para las sedes tipo tienda.' },
      { q: 'No puedo editar', a: 'Si el aviso dice "Tu rol puede ver los datos fiscales de la sede, pero no cambiarlos", pídele a un administrador o al contador que lo haga.' },
    ],
    links: [
      { label: 'Ir a Sedes', route: 'settings-locations' },
      { label: 'Datos fiscales del negocio', route: 'settings-fiscal' },
    ],
  },

  // ───────────────────────── Sedes ─────────────────────────
  {
    slug: 'crear-sede-y-horario',
    module: 'Configuración y cuenta',
    title: 'Crear una nueva sede y su horario',
    summary: 'Agrega una tienda o bodega, ponle dirección y mapa, y define a qué horas atiende.',
    icon: Store,
    roles: ['OWNER', 'ADMIN'],
    keywords: ['sede', 'nueva sede', 'bodega', 'tienda', 'horario', 'franja', 'abre en festivos', 'mapa', 'ubicacion', 'limite de sedes', 'sedes'],
    sections: [
      {
        title: 'Crear la sede',
        steps: [
          'Entra a Configuración › Sedes y toca "Nueva sede". Si tu plan ya llegó al máximo, el botón muestra un candado y te ofrece mejorar el plan.',
          'Escribe el "Nombre de la sede" y elige el "Tipo" (Tienda o Bodega).',
          'Completa "Dirección", "Barrio", "Ciudad" y "Teléfono".',
          'En "Ubicación en el mapa" marca el punto exacto: se usa para las zonas de entrega por radio y para mostrar la sede más cercana.',
          'Deja prendido o apaga: "Vende al público" (aparece en el catálogo y recibe pedidos), "Abre en festivos" y "Sede activa".',
          'Toca "Crear sede". Te llevamos directo a la pestaña de horario.',
        ],
      },
      {
        title: 'Poner el horario',
        steps: [
          'En la pestaña "Horario y festivos", prende cada día en que atiendes. Los días apagados dicen "Cerrado".',
          'Escribe la hora de apertura y de cierre. Con "+ Franja" agregas otra (por ejemplo, cerrar al almuerzo): hasta 3 por día.',
          'Con "Copiar horario del lunes a lunes–sábado" repites el horario del lunes en toda la semana.',
          'Toca "Guardar horario".',
        ],
        tip: 'Las horas son de Colombia. Si una sede no tiene horario aparece como cerrada. La hora de cierre debe ser posterior a la de apertura.',
        example: 'Lunes a sábado: de 8:00 a 12:00 y de 14:00 a 18:00 (dos franjas). Domingo: apagado.',
      },
    ],
    faqs: [
      { q: '¿Cuántas sedes puedo crear?', a: 'Depende de tu plan. En Configuración › Sedes ves "N de M" arriba, y en Configuración › Plan el detalle.' },
      { q: '¿Para qué sirve la pestaña "Datos fiscales" de la sede?', a: 'Para el municipio, la actividad y el ICA. Se activa cuando la sede ya está creada.' },
    ],
    links: [
      { label: 'Ir a Sedes', route: 'settings-locations' },
      { label: 'Crear sede', route: 'settings-location-new' },
      { label: 'Mi plan', route: 'settings-plan' },
    ],
  },
  {
    slug: 'cierre-temporal-festivos-sede',
    module: 'Configuración y cuenta',
    title: 'Programar un cierre temporal de una sede y ver los festivos',
    summary: 'Cierra una sede por vacaciones, inventario o remodelación sin cambiar su horario normal.',
    icon: CalendarOff,
    roles: ['OWNER', 'ADMIN'],
    keywords: ['cierre', 'vacaciones', 'festivos', 'inventario anual', 'remodelacion', 'cerrar sede', 'cierres temporales', 'dias festivos'],
    sections: [
      {
        title: 'Programar un cierre',
        steps: [
          'Entra a Configuración › Sedes y abre la sede.',
          'Ve a la pestaña "Cierres temporales".',
          'En "Programar un cierre" elige "Desde" y "Hasta" (fecha y hora) y, si quieres, un "Motivo" (por ejemplo, inventario anual).',
          'Toca "Programar cierre". La sede no recibe pedidos en ese rango.',
        ],
        tip: 'El fin debe ser posterior al inicio. Las fechas son en hora de Colombia.',
      },
      {
        title: 'Quitar un cierre',
        text: 'En "Cierres vigentes y próximos" toca el ícono de papelera del cierre y confirma "Quitar".',
      },
      {
        title: 'Ver los festivos de Colombia',
        text: 'En la pestaña "Horario y festivos", abajo, ves los festivos del año (puedes cambiar al año siguiente). Si la sede tiene apagado "Abre en festivos", esos días cierra; para cambiarlo, ve a "Datos y ubicación".',
      },
    ],
    faqs: [
      { q: '¿El cierre cambia mi horario de la semana?', a: 'No. El horario se queda igual; el cierre solo aplica en el rango que programaste.' },
      { q: '¿Cómo sé si la sede está abierta ahora?', a: 'Arriba, en la sede, ves la etiqueta "Abierta ahora" o "Cerrada" con el motivo.' },
    ],
    links: [{ label: 'Ir a Sedes', route: 'settings-locations' }],
  },
  {
    slug: 'editar-o-eliminar-sede',
    module: 'Configuración y cuenta',
    title: 'Editar o eliminar una sede',
    summary: 'Cambia la dirección, el mapa o si vende al público, o elimina una sede que ya no usas.',
    icon: Pencil,
    roles: ['OWNER', 'ADMIN'],
    keywords: ['editar sede', 'eliminar sede', 'borrar sede', 'desactivar sede', 'cambiar direccion', 'sede inactiva', 'vende al publico'],
    sections: [
      {
        title: 'Editar',
        steps: [
          'Configuración › Sedes y toca la sede.',
          'En "Datos y ubicación" cambia lo que necesites.',
          'Toca "Guardar cambios".',
        ],
        tip: 'Para dejarla de usar sin borrarla, apaga "Sede activa": las sedes inactivas no operan y salen con la etiqueta "Inactiva".',
      },
      {
        title: 'Eliminar',
        steps: [
          'Abre la sede y toca "Eliminar" (arriba a la derecha).',
          'Confirma con "Eliminar sede". Dejará de operar y de aparecer en el catálogo.',
        ],
        tip: 'La sede debe estar sin inventario: si tiene productos en stock, primero tienes que trasladarlos o ajustarlos.',
      },
    ],
    faqs: [
      { q: 'No me deja eliminar la sede', a: 'Casi siempre es porque todavía tiene inventario. Vacíala (traslados o ajustes) y vuelve a intentar.' },
    ],
    links: [{ label: 'Ir a Sedes', route: 'settings-locations' }],
  },

  // ───────────────────────── Zonas de entrega ─────────────────────────
  {
    slug: 'zonas-de-entrega-por-barrio',
    module: 'Configuración y cuenta',
    title: 'Crear zonas de entrega por barrio',
    summary: 'Escribe la lista de barrios donde haces domicilios, con su costo, pedido mínimo y tiempo.',
    icon: MapPinned,
    roles: ['OWNER', 'ADMIN'],
    paths: ['/configuracion/zonas'],
    keywords: ['zona de entrega', 'domicilio', 'barrios', 'costo del domicilio', 'pedido minimo', 'tiempo estimado', 'envios', 'cobertura'],
    sections: [
      {
        title: 'Paso a paso',
        steps: [
          'Entra a Configuración › Zonas de entrega y toca "Nueva zona" (o "Crear zona de entrega" si es la primera).',
          'Escribe el "Nombre" (por ejemplo, "Norte de Bogotá") y elige "Despacha desde": una sede o "Todas las sedes".',
          'En "Tipo de cobertura" deja seleccionado "Por barrios".',
          'En "Barrios" escribe uno y presiona Enter; repite con cada barrio. También puedes pegar una lista separada por comas.',
          'Pon el "Costo del domicilio" (0 = gratis), el "Pedido mínimo" (0 = sin mínimo) y el "Tiempo estimado" en minutos (de 5 en adelante).',
          'Deja prendido "Zona activa" y toca "Crear zona".',
        ],
        example: 'Zona "Barrio Centro": barrios Centro y San Pedro, domicilio $4.000, pedido mínimo $20.000, entrega en 40 minutos.',
        tip: 'Si no tienes ninguna zona, tus clientes solo podrán recoger en la tienda.',
      },
    ],
    faqs: [
      { q: '¿Cuántos barrios puedo poner?', a: 'Hasta 200 por zona.' },
      { q: '¿Cómo cobro un domicilio gratis?', a: 'Deja el "Costo del domicilio" en 0: en la lista aparece como "Gratis".' },
    ],
    links: [{ label: 'Ir a Zonas de entrega', route: 'settings-zones' }],
  },
  {
    slug: 'zonas-de-entrega-por-distancia',
    module: 'Configuración y cuenta',
    title: 'Crear zonas de entrega por distancia',
    summary: 'Marca un punto en el mapa y un radio en kilómetros: todo lo que cae dentro es la zona.',
    icon: Truck,
    roles: ['OWNER', 'ADMIN'],
    keywords: ['radio', 'kilometros', 'distancia', 'mapa', 'zona por radio', 'domicilio', 'cobertura', 'centro de la zona'],
    sections: [
      {
        title: 'Paso a paso',
        steps: [
          'Configuración › Zonas de entrega › "Nueva zona".',
          'Escribe el "Nombre" y elige desde qué sede despachas.',
          'En "Tipo de cobertura" elige "Por radio" ("Distancia desde un punto").',
          'Escribe el "Radio" en km (mínimo 0,1 y máximo 100). Se dibuja en el mapa.',
          'En "Centro de la zona", haz clic en el mapa para mover el centro. Por defecto usamos la ubicación de tu primera sede con mapa.',
          'Completa el costo, el pedido mínimo y el tiempo estimado, y toca "Crear zona".',
        ],
        example: 'Radio de 3 km desde tu tienda: domicilio $5.000, pedido mínimo $15.000, 45 minutos.',
        tip: 'Si te sale "Marca el centro en el mapa", primero ubica tu sede en el mapa en Configuración › Sedes.',
      },
    ],
    faqs: [
      { q: '¿Puedo tener una zona por barrios y otra por radio?', a: 'Sí, puedes crear las que necesites de ambos tipos.' },
    ],
    links: [
      { label: 'Ir a Zonas de entrega', route: 'settings-zones' },
      { label: 'Ir a Sedes', route: 'settings-locations' },
    ],
  },
  {
    slug: 'editar-pausar-o-eliminar-zona',
    module: 'Configuración y cuenta',
    title: 'Editar, pausar o eliminar una zona de entrega',
    summary: 'Cambia el costo o el tiempo de una zona, apágala unos días o bórrala.',
    icon: Settings2,
    roles: ['OWNER', 'ADMIN'],
    keywords: ['editar zona', 'pausar zona', 'desactivar zona', 'eliminar zona', 'cambiar costo domicilio', 'zona inactiva'],
    sections: [
      {
        title: 'Editar o pausar',
        steps: [
          'En Configuración › Zonas de entrega, abre el menú de tres puntos de la zona y elige "Editar" (en el celular, toca la zona).',
          'Cambia lo que necesites y toca "Guardar cambios".',
          'Para pausarla sin borrarla, usa el interruptor de la columna "Estado": una zona inactiva no aparece en el catálogo.',
        ],
      },
      {
        title: 'Eliminar',
        steps: ['En el menú de tres puntos elige "Eliminar" (en el celular, el ícono de papelera).', 'Confirma con "Eliminar". Los clientes de esa zona ya no podrán pedir domicilio.'],
      },
    ],
    faqs: [{ q: '¿Mejor pauso o elimino?', a: 'Si lo vas a volver a usar, pausa. Así no pierdes la lista de barrios ni el costo.' }],
    links: [{ label: 'Ir a Zonas de entrega', route: 'settings-zones' }],
  },

  // ───────────────────────── Métodos de pago ─────────────────────────
  {
    slug: 'activar-nequi-daviplata-transferencia',
    module: 'Configuración y cuenta',
    title: 'Activar Nequi, Daviplata, Bre-B, transferencia o contraentrega',
    summary: 'Elige cómo te pagan tus clientes y qué datos de cuenta ven cuando confirman su pedido.',
    icon: Smartphone,
    roles: ['OWNER', 'ADMIN'],
    paths: ['/configuracion/pagos'],
    keywords: ['metodos de pago', 'nequi', 'daviplata', 'bre-b', 'llave', 'transferencia', 'cuenta bancaria', 'contraentrega', 'efectivo', 'comprobante', 'formas de pago'],
    sections: [
      {
        title: 'Paso a paso',
        steps: [
          'Entra a Configuración › Métodos de pago. En "Métodos manuales" ves una tarjeta por cada forma de pago.',
          'Prende el interruptor de los que uses: Bre-B, Nequi, Daviplata, Transferencia o Contraentrega.',
          'En Bre-B, Nequi y Daviplata escribe el "Titular" y la "Llave Bre-B" o el número. En Transferencia, "Banco, tipo y número de cuenta".',
          'Opcional: en "Instrucciones para el cliente" escribe un mensaje corto. Contraentrega solo tiene este campo.',
          'Toca "Guardar métodos".',
        ],
        example: 'Nequi: titular "María Pérez", número 300 123 4567, instrucciones "envía el comprobante por WhatsApp".',
        tip: 'Debes dejar al menos un método activo, y los activos (menos contraentrega) necesitan su llave, número o cuenta. Si falta algo te lo decimos antes de guardar.',
      },
    ],
    faqs: [
      { q: '¿Cómo sé si el cliente ya pagó?', a: 'En estos métodos el cliente paga por fuera y te envía el comprobante. Para que el pago se confirme solo, conecta una pasarela (Wompi o ePayco).' },
      { q: 'El método "En línea" sale con candado', a: 'Necesita el plan Pro o superior. Mira la guía de la pasarela.' },
    ],
    links: [
      { label: 'Ir a Métodos de pago', route: 'settings-payments' },
      { label: 'Mi plan', route: 'settings-plan' },
    ],
  },
  {
    slug: 'conectar-wompi-o-epayco',
    module: 'Configuración y cuenta',
    title: 'Conectar Wompi o ePayco para cobrar en línea',
    summary: 'Cobra con tarjeta, PSE y billeteras con confirmación automática. Solo el propietario, desde el plan Pro.',
    icon: CreditCard,
    roles: ['OWNER'],
    feature: 'onlinePayments',
    keywords: ['wompi', 'epayco', 'pasarela', 'pagos en linea', 'tarjeta', 'pse', 'llave publica', 'llave privada', 'secreto de eventos', 'secreto de integridad', 'webhook', 'url de eventos'],
    sections: [
      {
        title: 'Antes de empezar',
        text: 'Necesitas una cuenta en Wompi o en ePayco. Si tu plan no la incluye, la tarjeta muestra el candado y la opción de mejorar el plan. Si no eres el propietario, ves el aviso "Solo el propietario del comercio puede configurar la pasarela de pagos".',
      },
      {
        title: 'Conectar',
        steps: [
          'Entra a Configuración › Métodos de pago y baja a "Pasarela de pagos en línea".',
          'En "Proveedor" elige Wompi (Bancolombia) o ePayco.',
          'Pega la "Llave pública", la "Llave privada" y el "Secreto de eventos (webhook)". Con Wompi también el "Secreto de integridad".',
          'Con Wompi, en tu panel ve a Desarrolladores › Llaves y secretos para copiarlas, y en "URL de eventos" pega la dirección que te muestra VendeYa en el recuadro "En tu panel de Wompi".',
          'Toca "Conectar pasarela". Verás "Pasarela conectada" con tu llave pública.',
        ],
        tip: 'Las llaves de pruebas de Wompi empiezan por pub_test_. Úsalas para probar y cambia a las de producción cuando estés listo.',
      },
      {
        title: 'Cambiar las llaves',
        text: 'Las llaves privadas se guardan cifradas y no se vuelven a mostrar. Para cambiarlas, escribe las nuevas y toca "Reemplazar llaves". Cada cambio queda en la auditoría.',
      },
    ],
    faqs: [
      { q: '¿Y qué pasa con "Contraentrega" o Nequi?', a: 'Siguen funcionando aparte, en "Métodos manuales".' },
      { q: 'Me pide el secreto de integridad', a: 'Es obligatorio con Wompi. Lo encuentras junto a las demás llaves en tu panel de Wompi.' },
    ],
    links: [
      { label: 'Ir a Métodos de pago', route: 'settings-payments' },
      { label: 'Mi plan', route: 'settings-plan' },
    ],
  },

  // ───────────────────────── Equipo ─────────────────────────
  {
    slug: 'invitar-persona-al-equipo',
    module: 'Configuración y cuenta',
    title: 'Invitar a una persona a tu equipo y cancelar una invitación',
    summary: 'Elige su rol y las sedes donde trabaja; le llega un correo con un enlace que vence en 7 días.',
    icon: UserPlus,
    roles: ['OWNER', 'ADMIN'],
    keywords: ['invitar', 'invitacion', 'nuevo usuario', 'agregar empleado', 'cajero', 'vendedor', 'bodeguero', 'cancelar invitacion', 'correo', 'limite de usuarios'],
    sections: [
      {
        title: 'Enviar la invitación',
        steps: [
          'Configuración › Equipo y toca "Invitar". Si tu plan llegó al máximo de usuarios, el botón tiene un candado y te ofrece mejorar el plan (las invitaciones pendientes también cuentan).',
          'Escribe el "Correo electrónico" de la persona.',
          'Elige su "Rol"; debajo ves qué puede hacer.',
          'Deja "Acceso a todas las sedes" o apágalo y marca las "Sedes asignadas". Para el Cajero, elige la sede donde está su caja.',
          'Toca "Enviar invitación".',
        ],
        tip: 'Antes debes verificar tu propio correo. Solo el propietario puede dar los roles Propietario o Administrador.',
      },
      {
        title: 'Seguimiento y cancelación',
        text: 'Las invitaciones sin aceptar aparecen en "Invitaciones pendientes" con la fecha en que vencen. Si te equivocaste de correo o rol, toca "Cancelar" y confirma con "Cancelar invitación": el enlace enviado deja de funcionar. Luego invita de nuevo.',
      },
    ],
    faqs: [
      { q: 'No me llegó el correo a la persona', a: 'Pídele que revise spam. Si no aparece, cancela la invitación y envíala otra vez al correo correcto.' },
      { q: '¿Cuántos usuarios puedo tener?', a: 'Arriba ves "N de M usuarios". El límite depende del plan.' },
    ],
    links: [
      { label: 'Ir a Equipo', route: 'settings-team' },
      { label: 'Mi plan', route: 'settings-plan' },
    ],
  },
  {
    slug: 'cambiar-rol-o-sedes-de-usuario',
    module: 'Configuración y cuenta',
    title: 'Cambiar el rol o las sedes de un usuario',
    summary: 'Dale más o menos permisos a alguien de tu equipo, o cámbialo de sede. Aplica de inmediato.',
    icon: UserCog,
    roles: ['OWNER', 'ADMIN'],
    keywords: ['cambiar rol', 'editar rol', 'permisos', 'sedes', 'acceso', 'ascender', 'cajero', 'administrador', 'todas las sedes'],
    sections: [
      {
        title: 'Paso a paso',
        steps: [
          'Configuración › Equipo. En la fila de la persona abre el menú de tres puntos y elige "Editar rol y sedes" (en el celular, toca el ícono de la persona).',
          'En "Rol" elige el nuevo; debajo se explica qué puede hacer.',
          'Prende "Acceso a todas las sedes" (incluye las que crees después) o apágalo y marca las "Sedes asignadas".',
          'Toca "Guardar". Los cambios aplican de inmediato.',
        ],
        tip: 'Propietarios y administradores siempre ven todas las sedes. Los demás roles necesitan al menos una sede. A ti mismo no puedes cambiarte el rol.',
      },
    ],
    faqs: [
      { q: 'No puedo elegir Propietario ni Administrador', a: 'Solo el propietario puede dar o quitar esos dos roles.' },
      { q: '¿Cómo sé si alguien tiene activada la verificación en dos pasos?', a: 'En la tabla de Equipo, la columna "Seguridad" muestra "2 pasos" o "Sin 2 pasos".' },
    ],
    links: [
      { label: 'Ir a Equipo', route: 'settings-team' },
      { label: 'Ver auditoría', route: 'settings-audit' },
    ],
  },
  {
    slug: 'quitar-persona-del-equipo',
    module: 'Configuración y cuenta',
    title: 'Quitar a una persona del equipo',
    summary: 'Cuando alguien ya no trabaja contigo, retira su acceso de inmediato.',
    icon: UserMinus,
    roles: ['OWNER', 'ADMIN'],
    keywords: ['quitar usuario', 'eliminar usuario', 'sacar del equipo', 'retirar acceso', 'ex empleado', 'cerrar sesiones'],
    sections: [
      {
        title: 'Paso a paso',
        steps: [
          'Configuración › Equipo.',
          'En la fila de la persona abre el menú de tres puntos y elige "Quitar del equipo" (en el celular, abre "Editar" y usa "Quitar del equipo").',
          'Confirma con "Quitar del equipo".',
        ],
        tip: 'Pierde el acceso al comercio de inmediato y se cierran sus sesiones. Lo que hizo antes sigue en el historial y en la auditoría.',
      },
    ],
    faqs: [{ q: '¿Puedo quitarme a mí mismo?', a: 'No: en tu fila no hay menú de acciones.' }],
    links: [
      { label: 'Ir a Equipo', route: 'settings-team' },
      { label: 'Ver auditoría', route: 'settings-audit' },
    ],
  },

  // ───────────────────────── Ajustes, auditoría, plan ─────────────────────────
  {
    slug: 'ajustes-de-operacion',
    module: 'Configuración y cuenta',
    title: 'Ajustar las reglas de pedidos, inventario y atención',
    summary: 'Cuánto tiempo se aparta el stock, qué hacer con la tienda cerrada, cuándo avisar de stock bajo y cómo se reparten los chats.',
    icon: SlidersHorizontal,
    roles: ['OWNER', 'ADMIN'],
    paths: ['/configuracion/ajustes'],
    keywords: ['ajustes', 'preferencias', 'reserva de stock', 'tienda cerrada', 'pedidos programados', 'stock bajo', 'aprobacion de ajustes', 'retencion de conversaciones', 'sla', 'asignar conversaciones'],
    sections: [
      {
        title: 'Qué puedes cambiar',
        steps: [
          'Pedidos › "Reserva de stock": minutos (de 5 a 1.440) que se apartan las unidades de un pedido sin pagar.',
          'Pedidos › "Cuando la tienda está cerrada": "Recibir pedidos programados" (se atienden cuando abra) o "No recibir pedidos" (el catálogo muestra cerrado).',
          'Inventario › "Alerta de stock bajo": te avisamos cuando un producto llegue a esa cantidad si no tiene su propio mínimo.',
          'Inventario › "Aprobación de ajustes": los ajustes mayores a esa cantidad necesitan aprobación de un administrador. 0 = sin aprobación.',
          'Conversaciones › "Retención de conversaciones": días (de 30 a 1.825) tras los cuales se borran los chats viejos, por protección de datos.',
          'Conversaciones › "Asignar conversaciones automáticamente": reparte los chats nuevos entre los agentes disponibles.',
        ],
      },
      {
        title: 'Guardar',
        text: 'Cuando cambias algo aparece la barra "Tienes cambios sin guardar" con "Descartar" y "Guardar ajustes".',
        tip: 'El "Tiempo máximo de primera respuesta (SLA)" es una función del plan Distribuidor; con otro plan verás el candado.',
        example: 'Con reserva de 60 minutos, si un cliente deja 3 unidades en un pedido sin pagar, esas unidades quedan apartadas una hora y después vuelven a estar disponibles.',
      },
    ],
    faqs: [{ q: '¿Qué pasa si pongo la aprobación de ajustes en 5?', a: 'Un ajuste de más de 5 unidades quedará pendiente hasta que lo apruebe un administrador.' }],
    links: [{ label: 'Ir a Ajustes', route: 'settings-preferences' }],
  },
  {
    slug: 'revisar-la-auditoria',
    module: 'Configuración y cuenta',
    title: 'Revisar la auditoría: quién cambió qué',
    summary: 'Un registro que no se puede borrar de las acciones importantes: quién, cuándo y desde dónde.',
    icon: History,
    roles: ['OWNER', 'ADMIN'],
    paths: ['/configuracion/auditoria'],
    keywords: ['auditoria', 'registro', 'historial', 'quien cambio', 'logs', 'seguridad', 'antes y despues', 'ip'],
    sections: [
      {
        title: 'Consultar',
        steps: [
          'Entra a Configuración › Auditoría.',
          'Cada fila muestra la fecha, la acción en palabras (por ejemplo "Cambió los métodos de pago"), la persona y la IP.',
          'Para buscar, escribe en el cuadro (por ejemplo "location" o "user.invite").',
          'Toca una fila para ver "Antes" y "Después" del cambio.',
          'Usa la paginación de abajo para ver registros más viejos.',
        ],
        tip: 'Queda registro de cambios del negocio, sedes, zonas, métodos de pago y pasarela, ajustes, equipo y verificación en dos pasos.',
      },
    ],
    faqs: [
      { q: '¿Quién aparece como "Sistema"?', a: 'Las acciones que hace VendeYa de forma automática y no una persona.' },
      { q: '¿Puedo borrar registros?', a: 'No. Es un registro de solo consulta.' },
    ],
    links: [{ label: 'Ir a Auditoría', route: 'settings-audit' }],
  },
  {
    slug: 'ver-limites-de-tu-plan',
    module: 'Configuración y cuenta',
    title: 'Ver los límites y las funciones de tu plan',
    summary: 'Revisa cuánto llevas usado de sedes, productos y usuarios, qué funciones tienes y cuándo vence tu plan.',
    icon: Gauge,
    roles: ['OWNER', 'ADMIN'],
    keywords: ['plan', 'limites', 'sedes', 'productos', 'sku', 'usuarios', 'funciones', 'vigente hasta', 'suscripcion vencida', 'pago pendiente', 'facturas', 'candado'],
    sections: [
      {
        title: 'Dónde mirar',
        steps: [
          'Entra a Configuración › Plan.',
          'Arriba ves tu plan actual, si el pago es mensual o anual y "vigente hasta" qué fecha.',
          'En las tarjetas de límites ves lo usado: Sedes, Productos (SKU) y Usuarios; y los topes de Números de WhatsApp, Destinatarios de campañas al mes y Créditos de IA al mes. "Ilimitado" significa sin tope.',
          'La barra se pone amarilla cuando llevas el 80 % y roja cuando llegas al máximo.',
          'Más abajo, "Funciones de tu plan" muestra con una marca las que tienes y con un candado las que no.',
          'En "Facturas" ves los pagos de tu suscripción con estado Pagada, Pendiente o Fallida.',
        ],
        tip: 'Si ves "Suscripción vencida: funciones del plan Gratis" o "Pago pendiente", paga desde esta misma pantalla para recuperar tu plan.',
      },
    ],
    faqs: [
      { q: '¿Qué pasa cuando llego al límite?', a: 'El botón de crear (sede, usuario, etc.) muestra un candado y te propone mejorar el plan; no pierdes lo que ya tienes.' },
      { q: 'Soy administrador y no puedo cambiar de plan', a: 'Solo el propietario cambia el plan; tú puedes verlo.' },
    ],
    links: [{ label: 'Ir a Plan', route: 'settings-plan' }],
  },
  {
    slug: 'mejorar-tu-plan-y-pagar',
    module: 'Configuración y cuenta',
    title: 'Mejorar tu plan y pagar (mensual o anual)',
    summary: 'Cambia a un plan con más funciones y paga mes a mes o todo el año con descuento. Solo el propietario.',
    icon: Gem,
    roles: ['OWNER'],
    paths: ['/configuracion/plan'],
    keywords: ['mejorar plan', 'cambiar plan', 'pagar plan', 'plan anual', 'pago anual', '2 meses gratis', 'wompi', 'pse', 'subir de plan', 'precio', 'emprendedor', 'pro', 'distribuidor'],
    sections: [
      {
        title: 'Elegir y pagar',
        steps: [
          'Entra a Configuración › Plan y baja a "Planes".',
          'Arriba a la derecha elige el ciclo: "Mensual" o "Anual · 2 meses gratis". Los precios de las tarjetas cambian y, en anual, ves "Equivale a… /mes".',
          'En el plan que quieres toca "Mejorar a …" (o "Cambiar a …" si es uno menor). Con el plan actual puedes tocar "Cambiar a anual" o "Cambiar a mensual".',
          'Revisa el resumen "Confirmar cambio de plan" (plan, ciclo y valor) y toca "Ir a pagar".',
          'Te llevamos a la pasarela de Wompi para pagar con el medio que prefieras.',
          'Al volver, te confirmamos el pago y tu plan queda activo.',
        ],
        example: 'Si un plan costara $50.000 al mes, pagando el año completo pagas el equivalente a 10 meses ($500.000) y tienes 2 meses gratis (cifras de ejemplo; los precios reales los ves en cada tarjeta).',
        tip: 'Si el entorno es de pruebas verás el aviso "Modo de pruebas: el pago se simula, no se cobra nada".',
      },
      {
        title: 'Si el cambio es inmediato',
        text: 'En algunos casos el cambio se hace sin pagar y te sale "Cambiaste al plan …". Entonces no hay nada más que hacer.',
      },
    ],
    faqs: [
      { q: '¿Cómo funcionan los "2 meses gratis"?', a: 'Pagando anual, pagas el equivalente a 10 meses y usas 12.' },
      { q: 'No veo los botones de cambiar plan', a: 'Solo el propietario los ve; los demás roles ven el mensaje "Solo el propietario puede cambiar el plan".' },
    ],
    links: [{ label: 'Ir a Plan', route: 'settings-plan' }],
  },
  {
    slug: 'pago-de-plan-pendiente-o-rechazado',
    module: 'Configuración y cuenta',
    title: 'Mi pago del plan quedó pendiente o no fue aprobado',
    summary: 'Qué significan los mensajes al volver de la pasarela y qué hacer en cada caso.',
    icon: ReceiptText,
    roles: ['OWNER'],
    keywords: ['pago pendiente', 'pago rechazado', 'pago no aprobado', 'pse', 'confirmando tu pago', 'volver a consultar', 'transaccion', 'plan no se activo'],
    sections: [
      {
        title: 'Qué dice la pantalla',
        steps: [
          '"Confirmando tu pago…": estamos consultando la transacción con Wompi. Espera unos segundos.',
          '"Pago aprobado": tu plan ya está activo. Toca "Ver mi plan".',
          '"Pago en proceso": algunos medios, como PSE, tardan unos minutos. Activamos tu plan apenas Wompi lo confirme; toca "Volver a consultar" si quieres revisar ya.',
          '"Pago no aprobado": no se hizo ningún cobro. Intenta de nuevo con otro medio desde Configuración › Plan.',
          '"El pago fue aprobado pero no coincide con la factura": escríbenos para que lo revisemos.',
        ],
        tip: 'En Configuración › Plan, la tabla "Facturas" te muestra el estado de cada pago: Pagada, Pendiente o Fallida.',
      },
    ],
    faqs: [
      { q: 'Me cobraron pero mi plan no cambió', a: 'Espera unos minutos y toca "Volver a consultar". Si sigue igual, contáctanos con la fecha y el valor del pago.' },
    ],
    links: [{ label: 'Ir a Plan', route: 'settings-plan' }],
  },

  // ───────────────────────── IA ─────────────────────────
  {
    slug: 'crear-producto-con-foto-ia',
    module: 'IA y reportes',
    title: 'Crear un producto con una foto (IA)',
    summary: 'Toma una foto del empaque o la prenda y la IA propone nombre, marca, categoría, descripción y variantes.',
    icon: Camera,
    roles: ['OWNER', 'ADMIN', 'SELLER', 'CHAT_AGENT', 'WAREHOUSE'],
    feature: 'ai',
    keywords: ['ia', 'foto', 'producto desde foto', 'analizar con ia', 'codigo de barras', 'crear producto', 'camara', 'inteligencia artificial'],
    sections: [
      {
        title: 'Paso a paso',
        steps: [
          'Entra a IA y abre la pestaña "Producto desde foto".',
          'Toca el recuadro "Toca para tomar o elegir una foto". Sirve JPG, PNG o WebP de hasta 5 MB.',
          'Opcional: escribe el "Código de barras" (8 a 14 dígitos). Primero lo buscamos en la biblioteca de VendeYa y ahorras créditos.',
          'Toca "Analizar con IA".',
          'Revisa la "Sugerencia": Nombre, Marca, Categoría, Descripción y Variantes. Es una propuesta, revísala bien.',
          'Toca "Crear producto con esta sugerencia": se abre el formulario de producto con todo prellenado para que ajustes el precio y guardes.',
        ],
        tip: 'Toma la foto de frente, con buena luz y que se lea la etiqueta.',
      },
    ],
    faqs: [
      { q: 'No veo la pestaña ni el menú IA', a: 'La IA es del plan Distribuidor. Con otro plan ves el candado y la opción de mejorar.' },
      { q: '¿Cuánto cuesta cada análisis?', a: 'Gasta créditos de tu saldo, o ninguno si pusiste tu propia llave de Claude. Cada uso queda en el "Registro de uso".' },
    ],
    links: [
      { label: 'Ir a IA', route: 'ai' },
      { label: 'Crear un producto', route: 'product-new' },
    ],
  },
  {
    slug: 'convertir-lista-de-precios-del-proveedor',
    module: 'IA y reportes',
    title: 'Convertir la lista de precios de tu proveedor en una tabla',
    summary: 'Sube el PDF o la foto de la lista y la IA te devuelve producto, unidad y precio para llevarlos a tu plantilla de Excel.',
    icon: FileText,
    roles: ['OWNER', 'ADMIN', 'SELLER', 'CHAT_AGENT', 'WAREHOUSE'],
    feature: 'ai',
    keywords: ['lista de precios', 'proveedor', 'pdf', 'importar', 'tabla', 'excel', 'copiar tabla', 'plantilla de importacion', 'ia'],
    sections: [
      {
        title: 'Paso a paso',
        steps: [
          'Entra a IA y abre la pestaña "Lista de precios".',
          'Toca "Subir PDF o foto" (PDF, JPG, PNG o WebP de hasta 8 MB).',
          'Espera: se procesa en segundo plano ("Procesando… esto puede tardar un minuto") y el archivo se borra al terminar.',
          'Verás "N productos encontrados" en una tabla con Producto, Unidad y Precio. Revísala.',
          'Toca "Copiar tabla" y pégala en la plantilla de importación de productos (enlace al pie de la tabla).',
        ],
        tip: 'Siempre compara algunos precios con la lista original antes de importar.',
      },
    ],
    faqs: [
      { q: 'Me dice "No pudimos leer el documento"', a: 'Prueba con una foto más nítida o un PDF con texto, y que no pase de 8 MB.' },
      { q: '¿Se crean los productos solos?', a: 'No. Tú los importas con la plantilla cuando estés conforme con los datos.' },
    ],
    links: [
      { label: 'Ir a IA', route: 'ai' },
      { label: 'Importar productos', route: 'products-import' },
    ],
  },
  {
    slug: 'interpretar-pedido-con-ia',
    module: 'IA y reportes',
    title: 'Convertir un mensaje de WhatsApp en un pedido (IA)',
    summary: 'Pega lo que escribió el cliente y la IA arma el borrador con los productos de tu catálogo.',
    icon: MessageSquareText,
    roles: ['OWNER', 'ADMIN', 'SELLER', 'CHAT_AGENT', 'WAREHOUSE'],
    feature: 'ai',
    keywords: ['interpretar pedido', 'pedido desde texto', 'mensaje del cliente', 'audio', 'whatsapp', 'borrador', 'ia'],
    sections: [
      {
        title: 'Paso a paso',
        steps: [
          'Entra a IA y abre la pestaña "Pedido desde texto".',
          'En "Mensaje del cliente" pega el texto tal como llegó (o la transcripción del audio). Máximo 2.000 caracteres.',
          'Toca "Interpretar pedido".',
          'En "Borrador" ves los productos y cantidades que encontró. Si no halla nada dice "No encontramos productos del catálogo en el mensaje".',
          'Revisa que productos y cantidades sean correctos y toca "Abrir como nuevo pedido". Se abre un pedido con canal WhatsApp para que lo termines.',
        ],
        example: 'Mensaje: "Me manda 2 paquetes de arroz de 500 y una panela, para el barrio Kennedy". El borrador propone arroz ×2 y panela ×1 si existen en tu catálogo.',
      },
    ],
    faqs: [{ q: '¿La IA crea el pedido sola?', a: 'No. Es un borrador: el pedido solo existe cuando tú lo confirmas.' }],
    links: [
      { label: 'Ir a IA', route: 'ai' },
      { label: 'Crear pedido', route: 'order-new' },
    ],
  },
  {
    slug: 'escribir-textos-de-marketing-con-ia',
    module: 'IA y reportes',
    title: 'Escribir textos de marketing con IA',
    summary: 'Cuéntale qué quieres promocionar y recibe hasta 5 mensajes listos para WhatsApp, redes o campañas.',
    icon: Megaphone,
    roles: ['OWNER', 'ADMIN', 'SELLER', 'CHAT_AGENT', 'WAREHOUSE'],
    feature: 'ai',
    keywords: ['marketing', 'textos', 'promocion', 'instagram', 'facebook', 'tiktok', 'whatsapp', 'campana', 'tono', 'generar textos', 'ia'],
    sections: [
      {
        title: 'Paso a paso',
        steps: [
          'Entra a IA y abre la pestaña "Marketing".',
          'En "Objetivo" cuenta qué quieres lograr (de 3 a 300 caracteres).',
          'Elige el "Canal" (WhatsApp, Instagram, Facebook, TikTok o Campaña) y el "Tono" (Cercano, Formal, Divertido o Premium).',
          'Opcional: elige un "Producto" para que hable de él.',
          'Toca "Generar textos". En "Propuestas" salen hasta 5 opciones.',
          'Toca "Copiar" en la que te guste, pégala donde la vayas a usar y ajústala a tu estilo.',
        ],
        example: 'Objetivo: "Promocionar 20 % de descuento en camisetas este fin de semana", canal WhatsApp, tono Cercano.',
      },
    ],
    faqs: [{ q: '¿Se envía algo automáticamente?', a: 'No. Solo genera textos para copiar; tú decides dónde publicarlos.' }],
    links: [{ label: 'Ir a IA', route: 'ai' }],
  },
  {
    slug: 'ver-saldo-y-uso-de-ia',
    module: 'IA y reportes',
    title: 'Ver tu saldo de créditos y el registro de uso de la IA',
    summary: 'Revisa cuántos créditos te quedan, en qué los gastaste y qué pasó en cada uso.',
    icon: Coins,
    roles: ['OWNER', 'ADMIN', 'SELLER', 'CHAT_AGENT', 'WAREHOUSE'],
    feature: 'ai',
    keywords: ['saldo', 'creditos', 'registro de uso', 'uso de ia', 'ultimos 30 dias', 'consumo', 'cuanto me queda', 'cache'],
    sections: [
      {
        title: 'Dónde ver cada cosa',
        steps: [
          'Entra a IA. Arriba a la derecha ves tu saldo en créditos, y "Usando tu llave de Claude" si la configuraste.',
          'Abre la pestaña "Uso y créditos".',
          '"Saldo": créditos disponibles.',
          '"Últimos 30 días": cuántos usos y créditos gastó cada función.',
          '"Registro de uso": fecha, función, modelo, créditos y resultado (OK, Caché o Error). Con tu llave propia dice "Tu llave" en vez de créditos.',
        ],
      },
    ],
    faqs: [{ q: '¿Los créditos se acumulan?', a: 'El plan Distribuidor trae créditos cada mes (míralo en Configuración › Plan). Los que compras aparte se suman a tu saldo.' }],
    links: [
      { label: 'Ir a IA', route: 'ai' },
      { label: 'Mi plan', route: 'settings-plan' },
    ],
  },
  {
    slug: 'comprar-creditos-de-ia',
    module: 'IA y reportes',
    title: 'Comprar créditos de IA',
    summary: 'Cuando se te acaben, compra un paquete adicional. Solo el propietario puede hacerlo.',
    icon: Wallet,
    roles: ['OWNER'],
    feature: 'ai',
    keywords: ['comprar creditos', 'paquete de creditos', 'recargar', 'creditos adicionales', 'sin creditos', 'saldo agotado'],
    sections: [
      {
        title: 'Paso a paso',
        steps: [
          'Entra a IA › "Uso y créditos".',
          'En "Comprar créditos adicionales" ves los paquetes con sus créditos y precio.',
          'Toca "Comprar" en el que quieras.',
          'Confirma el aviso "¿Comprar N créditos?" con el botón "Pagar $…".',
          'Verás "Créditos agregados" con tu nuevo saldo.',
        ],
        example: 'Si un paquete dice 500 créditos por $25.000, al confirmar tu saldo sube 500 (valores de ejemplo; los reales los ves en pantalla).',
        tip: 'Si no ves el cuadro de paquetes, la plataforma aún no tiene paquetes publicados. Los demás roles ven el mensaje "Solo el propietario puede comprar créditos".',
      },
    ],
    faqs: [
      { q: '¿Puedo evitar comprar créditos?', a: 'Sí: si pones tu propia llave de Claude, la IA de texto no gasta tus créditos (las imágenes sí).' },
    ],
    links: [{ label: 'Ir a IA', route: 'ai' }],
  },
  {
    slug: 'poner-tu-propia-llave-de-claude',
    module: 'IA y reportes',
    title: 'Poner tu propia llave de Claude',
    summary: 'Usa tu cuenta de Anthropic para que la IA no gaste tus créditos de VendeYa. Solo el propietario.',
    icon: KeyRound,
    roles: ['OWNER'],
    feature: 'ai',
    keywords: ['llave propia', 'api key', 'claude', 'anthropic', 'sk-ant', 'probar y guardar', 'quitar llave', 'cambiar llave', 'sin creditos'],
    sections: [
      {
        title: 'Conseguir la llave',
        steps: [
          'Entra a console.anthropic.com y crea tu cuenta o inicia sesión.',
          'En Billing agrega una tarjeta y recarga saldo (por ejemplo US$ 5).',
          'En API Keys toca Create Key, ponle un nombre (por ejemplo "VendeYa") y cópiala. Empieza por sk-ant-.',
        ],
      },
      {
        title: 'Guardarla en VendeYa',
        steps: [
          'Entra a IA › "Uso y créditos" y busca "Tu propia llave de Claude (opcional)".',
          'Pega la llave en "Tu llave de Claude" y toca "Probar y guardar". Solo se guarda si Anthropic la acepta.',
          'Verás "Usando tu llave" con los últimos 4 caracteres, y el resumen de usos, tokens y costo estimado del mes.',
        ],
        tip: 'Guardamos la llave cifrada. Anthropic te cobra directo, en dólares. Las fotos de producto con IA siguen usando créditos.',
      },
      {
        title: 'Cambiarla o quitarla',
        text: 'Toca "Cambiar llave" para poner otra, o "Quitar llave" y confirma: la IA vuelve a usar tus créditos de VendeYa. Si ya no la vas a usar, bórrala también en console.anthropic.com.',
      },
    ],
    faqs: [
      { q: 'Me dice que la llave empieza por "sk-ant-"', a: 'Copiaste algo distinto. Vuelve a API Keys en console.anthropic.com y copia la llave completa.' },
      { q: '¿El costo que muestra VendeYa es exacto?', a: 'Es aproximado; el valor exacto está en tu cuenta de Anthropic.' },
    ],
    links: [{ label: 'Ir a IA', route: 'ai' }],
  },

  // ───────────────────────── Reportes ─────────────────────────
  {
    slug: 'ver-ventas-por-periodo-y-agrupar',
    module: 'IA y reportes',
    title: 'Ver tus ventas por periodo y agruparlas',
    summary: 'Elige las fechas y mira ventas, margen, pedidos y ticket promedio; agrúpalas por sede, canal, producto o vendedor.',
    icon: BarChart3,
    roles: ['OWNER', 'ADMIN', 'ACCOUNTANT', 'READONLY', 'SELLER'],
    keywords: ['ventas', 'periodo', 'margen', 'ticket promedio', 'por sede', 'por canal', 'por producto', 'por vendedor', 'fechas', 'hoy', '7 dias', '30 dias', '90 dias', 'agrupar'],
    sections: [
      {
        title: 'Elegir el periodo',
        steps: [
          'Entra a Reportes y deja la pestaña "Ventas".',
          'Toca un atajo ("Hoy", "7 días", "30 días", "90 días") o escribe las fechas "Desde" y "Hasta".',
          'Arriba ves Ventas, Margen (con su porcentaje), Pedidos y Ticket promedio, y el gráfico "Ventas y costo por día".',
        ],
        example: 'Si vendiste $2.000.000 y tus productos te costaron $1.300.000, el margen es $700.000 (35 %). Con 80 pedidos, el ticket promedio es $25.000.',
        tip: 'El margen solo es correcto si llenaste el costo de cada producto. La fecha inicial debe ser anterior a la final.',
      },
      {
        title: 'Agrupar',
        text: 'Con el selector "Agrupar por" cambia de "Por día" a "Por sede", "Por canal", "Por producto" o "Por vendedor". Abajo aparece una tabla con Pedidos, Unidades, Ventas, Margen y % de cada uno.',
      },
    ],
    faqs: [
      { q: '¿Incluye el punto de venta?', a: 'Sí: catálogo, WhatsApp, chat y POS. Agrupa por canal para verlos por separado.' },
      { q: '¿Qué hora usa?', a: 'La de Colombia.' },
    ],
    links: [{ label: 'Ir a Reportes', route: 'reports' }],
  },
  {
    slug: 'exportar-ventas-a-excel',
    module: 'IA y reportes',
    title: 'Exportar tus ventas a Excel',
    summary: 'Descarga el reporte de ventas del periodo (con la agrupación elegida) en un archivo de Excel. Solo propietario y administrador.',
    icon: Download,
    roles: ['OWNER', 'ADMIN'],
    keywords: ['excel', 'exportar', 'descargar', 'xlsx', 'ventas', 'reporte', 'contador'],
    sections: [
      {
        title: 'Paso a paso',
        steps: [
          'Entra a Reportes › Ventas.',
          'Elige las fechas y, si quieres, "Agrupar por".',
          'Toca "Exportar Excel" (arriba a la derecha de los filtros).',
          'Se descarga un archivo .xlsx con el reporte de esas fechas.',
        ],
        tip: 'La valorización y los productos sin movimiento tienen su propio botón "Excel" en la pestaña Inventario.',
      },
    ],
    faqs: [{ q: 'No veo el botón "Exportar Excel"', a: 'Solo lo ven el propietario y el administrador. Pídeselo a alguno de ellos.' }],
    links: [{ label: 'Ir a Reportes', route: 'reports' }],
  },
  {
    slug: 'valorizacion-del-inventario',
    module: 'IA y reportes',
    title: 'Saber cuánto vale tu inventario (valorización)',
    summary: 'Mira el valor total de lo que tienes en bodega, por sede, a costo promedio.',
    icon: Warehouse,
    roles: ['OWNER', 'ADMIN', 'ACCOUNTANT', 'READONLY', 'SELLER'],
    keywords: ['valorizacion', 'valor del inventario', 'costo promedio', 'capital', 'bodega', 'unidades', 'excel'],
    sections: [
      {
        title: 'Paso a paso',
        steps: [
          'Entra a Reportes y abre la pestaña "Inventario".',
          'En "Valorización del inventario" ves el valor total y las unidades, a costo promedio.',
          'Debajo, una barra por sede con su valor y unidades.',
          'Propietario y administrador pueden tocar "Excel" para descargarla.',
        ],
        example: 'Si tienes 1.000 unidades que te costaron en promedio $3.000 cada una, tu inventario vale $3.000.000.',
        tip: 'Si hay productos sin costo, el valor sale incompleto: llena el costo en cada producto.',
      },
    ],
    faqs: [{ q: '¿Usa el precio de venta?', a: 'No, usa el costo promedio; es lo que te costó, no lo que cobrarías.' }],
    links: [{ label: 'Ir a Reportes', route: 'reports' }],
  },
  {
    slug: 'encontrar-productos-sin-movimiento',
    module: 'IA y reportes',
    title: 'Encontrar productos sin movimiento',
    summary: 'Descubre qué no se ha vendido en 30, 60, 90 o 180 días y cuánta plata tienes quieta ahí.',
    icon: PackageX,
    roles: ['OWNER', 'ADMIN', 'ACCOUNTANT', 'READONLY', 'SELLER'],
    keywords: ['sin movimiento', 'no se vende', 'capital inmovilizado', 'stock quieto', 'rotacion', 'liquidar', 'excel'],
    sections: [
      {
        title: 'Paso a paso',
        steps: [
          'Reportes › pestaña "Inventario", sección "Productos sin movimiento".',
          'Elige los días sin ventas: 30, 60, 90 o 180.',
          'La tabla lista cada producto con sus Unidades y el "Capital inmovilizado". Toca el nombre para abrir el producto.',
          'Propietario y administrador pueden descargar la lista con "Excel".',
        ],
        example: 'Un producto con 20 unidades que te costaron $5.000 cada una, sin ventas en 90 días, tiene $100.000 de capital inmovilizado.',
        tip: 'Piensa en ofertas o combos para esos productos. Si la lista sale vacía, es buena noticia: todo se ha vendido en ese periodo.',
      },
    ],
    faqs: [{ q: '¿Cuenta las ventas del POS?', a: 'Sí, las ventas de todos los canales cuentan como movimiento.' }],
    links: [{ label: 'Ir a Reportes', route: 'reports' }],
  },
  {
    slug: 'embudo-del-catalogo-publico',
    module: 'IA y reportes',
    title: 'Ver cuántas visitas de tu catálogo terminan en pedido (embudo)',
    summary: 'Visitas, carritos, checkout y pedidos del catálogo público, con tu porcentaje de conversión.',
    icon: Filter,
    roles: ['OWNER', 'ADMIN', 'ACCOUNTANT', 'READONLY', 'SELLER'],
    keywords: ['embudo', 'conversion', 'visitas', 'carrito', 'checkout', 'catalogo publico', 'cuantos compran'],
    sections: [
      {
        title: 'Paso a paso',
        steps: [
          'Reportes › pestaña "Catálogo".',
          'Elige el periodo con los atajos o las fechas "Desde" y "Hasta".',
          'En "Embudo del catálogo público" ves cuatro escalones: Visitas, Agregaron al carrito, Iniciaron checkout y Pedidos.',
          'Abajo, "Conversión": el porcentaje de visitas que terminó en pedido.',
        ],
        example: 'Con 1.000 visitas y 25 pedidos, tu conversión es de 2,5 %. Si muchos agregan al carrito pero pocos inician el checkout, revisa precios y costo del domicilio.',
      },
    ],
    faqs: [{ q: '¿Incluye pedidos de WhatsApp o POS?', a: 'No, el embudo es solo del catálogo público.' }],
    links: [{ label: 'Ir a Reportes', route: 'reports' }],
  },
  {
    slug: 'resultados-de-campanas-enviadas',
    module: 'IA y reportes',
    title: 'Revisar los resultados de tus campañas enviadas',
    summary: 'Cuántas personas recibieron, leyeron o fallaron en cada campaña y cuánto costó aproximadamente.',
    icon: Send,
    roles: ['OWNER', 'ADMIN', 'ACCOUNTANT', 'READONLY', 'SELLER'],
    keywords: ['campanas', 'destinatarios', 'leidos', 'fallidos', 'costo estimado', 'envios masivos', 'whatsapp'],
    sections: [
      {
        title: 'Paso a paso',
        steps: [
          'Reportes › pestaña "Campañas".',
          'En "Campañas enviadas" ves por cada una: Enviada (fecha), Destinatarios, Leídos, Fallidos y Costo estimado.',
          'Toca el nombre de una campaña para ver su detalle.',
        ],
        tip: 'Si no aparece nada, todavía no has enviado campañas ("Sin campañas enviadas"). El costo es un estimado.',
      },
    ],
    faqs: [{ q: '¿Por qué hay fallidos?', a: 'Suelen ser números sin WhatsApp o mal escritos. Revisa el detalle de la campaña.' }],
    links: [{ label: 'Ir a Reportes', route: 'reports' }],
  },

  // ───────────────────────── Plataforma (solo equipo de VendeYa) ─────────────────────────
  {
    slug: 'plataforma-administrar-comercios',
    module: 'Plataforma',
    paths: ['/plataforma'],
    title: 'Administrar comercios: buscar, asignar plan, suspender y reactivar',
    summary: 'Solo para el equipo de VendeYa. Busca un comercio, dale un plan por unos meses o suspéndelo con un motivo.',
    icon: ShieldCheck,
    keywords: ['plataforma', 'superadmin', 'comercios', 'asignar plan', 'cortesia', 'suspender', 'reactivar', 'migracion'],
    sections: [
      {
        title: 'Buscar y asignar un plan',
        steps: [
          'Entra a Plataforma › Comercios.',
          'Escribe el nombre o la dirección (slug) en el buscador.',
          'En la fila abre el menú de tres puntos y elige "Asignar plan".',
          'Elige el "Plan" y la "Duración" en meses (de 1 a 36, desde hoy) y toca "Asignar".',
        ],
        tip: 'Sirve para cortesías y migraciones. Todo queda en la auditoría.',
      },
      {
        title: 'Suspender o reactivar',
        steps: [
          'En el menú de tres puntos elige "Suspender" (o "Reactivar" si ya está suspendido).',
          'Al suspender escribe el "Motivo" (mínimo 3 caracteres). El equipo del comercio pierde el acceso al panel y la tienda deja de estar disponible.',
          'Confirma con "Suspender" o "Reactivar". Al reactivar, recupera el acceso de inmediato.',
        ],
      },
    ],
    faqs: [
      { q: 'No veo el menú Plataforma', a: 'Es solo para el equipo de VendeYa (superadministrador); los comercios no lo ven.' },
    ],
    links: [{ label: 'Ir a Comercios', route: 'platform-merchants' }],
  },
  {
    slug: 'plataforma-editar-planes-y-funciones',
    module: 'Plataforma',
    title: 'Editar planes, precios, límites y funciones',
    summary: 'Solo para el equipo de VendeYa. Cambia precios, topes y qué funciones incluye cada plan.',
    icon: Gem,
    keywords: ['plataforma', 'planes', 'precios', 'limites', 'funciones', 'plan activo', 'checkbox', 'superadmin'],
    sections: [
      {
        title: 'Paso a paso',
        steps: [
          'Entra a Plataforma › Planes. Cada plan es una tarjeta.',
          'Cambia el "Nombre", los precios mensual y anual y los límites (sedes, productos, usuarios, listas de precios, números de WhatsApp, destinatarios de campañas, créditos de IA al mes). En productos y listas de precios, vacío = ilimitado.',
          'En "Funciones" marca o desmarca lo que incluye el plan. El interruptor "Activo" enciende o apaga el plan.',
          'Toca "Guardar plan". Los comercios ven el cambio en menos de un minuto.',
        ],
        tip: 'Al crear una función nueva en la app, los planes existentes no se actualizan solos: marca la función aquí en cada plan que la incluya.',
      },
    ],
    faqs: [{ q: '¿A quién afecta?', a: 'A todos los comercios que tengan ese plan.' }],
    links: [{ label: 'Ir a Planes', route: 'platform-plans' }],
  },
  {
    slug: 'plataforma-costos-y-paquetes-de-ia',
    module: 'Plataforma',
    title: 'Configurar costos y paquetes de IA, y tarifas de WhatsApp',
    summary: 'Solo para el equipo de VendeYa. Define los paquetes de créditos, los modelos de IA, los créditos por uso y las tarifas de referencia.',
    icon: Settings2,
    keywords: ['plataforma', 'configuracion', 'paquetes de creditos', 'modelos de ia', 'creditos por uso', 'tarifas de whatsapp', 'superadmin'],
    sections: [
      {
        title: 'Qué hay en Plataforma › Configuración',
        text: 'Son cuatro tarjetas, cada una con su botón "Guardar". El servidor valida los valores y, si hay un error, lo muestra arriba de la tarjeta. Cada cambio queda en la auditoría.',
        steps: [
          '"Tarifas de WhatsApp": valor por mensaje de Marketing, Utilidad y Servicio, y "Servicio gratis al mes". Son de referencia para las estimaciones.',
          '"Paquetes de créditos de IA": Código, Créditos y Precio de cada paquete. Con "Agregar paquete" sumas uno (hasta 10) y con el ícono de papelera quitas uno. Estos son los que ven los comercios al comprar.',
          '"Modelos de IA por tarea": el modelo de Claude para Bot, Extracción, Visión y Marketing.',
          '"Créditos por uso": cuántos créditos (0 a 100) descuenta cada tarea.',
        ],
        example: 'Paquete código AI_500, 500 créditos, precio $25.000 (ejemplo): los comercios lo verán en IA › Uso y créditos.',
      },
    ],
    faqs: [{ q: '¿Cuándo se ven los cambios?', a: 'Se guardan al tocar "Guardar" en la tarjeta que editaste; las demás tarjetas no se tocan.' }],
    links: [{ label: 'Ir a Configuración de plataforma', route: 'platform-settings' }],
  },
  {
    slug: 'plataforma-metricas-alertas-y-costos',
    module: 'Plataforma',
    title: 'Leer las métricas, las alertas y los costos de la plataforma',
    summary: 'Solo para el equipo de VendeYa. Cuántos comercios hay, cuánto se vende, qué alertas saltaron y cuánto cuesta cada comercio.',
    icon: Radar,
    keywords: ['plataforma', 'metricas', 'mrr', 'gmv', 'alertas de seguridad', 'costos por comercio', 'costo de ia', 'whatsapp', 'superadmin'],
    sections: [
      {
        title: 'Métricas',
        text: 'Plataforma › Métricas muestra los últimos 30 días: Comercios, MRR, GMV (ventas de los comercios), Mensajes, Costo de IA y WhatsApp estimado, además de "Comercios por plan" y las alertas recientes.',
      },
      {
        title: 'Alertas',
        text: 'Plataforma › Alertas lista eventos anómalos: fallos de login, picos de pedidos públicos, ajustes de stock grandes y consumo de WhatsApp, con su severidad y fecha. Usa las flechas de abajo para pasar de página.',
        tip: 'Las de severidad HIGH son las más urgentes; revísalas primero.',
      },
      {
        title: 'Costos por comercio',
        text: 'Plataforma › Costos muestra, del mes en curso, el uso de IA por comercio (llamadas, tokens, créditos y costo en dólares) y el de WhatsApp (mensajes de servicio y marketing, costo estimado en pesos).',
      },
    ],
    faqs: [{ q: '¿De dónde sale el costo de WhatsApp?', a: 'Es un estimado con las tarifas de referencia que configuras en Plataforma › Configuración.' }],
    links: [
      { label: 'Ir a Métricas', route: 'platform' },
      { label: 'Ir a Alertas', route: 'platform-alerts' },
      { label: 'Ir a Costos', route: 'platform-costs' },
    ],
  },
];
