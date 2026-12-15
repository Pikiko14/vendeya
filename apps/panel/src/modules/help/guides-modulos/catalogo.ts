import {
  Barcode,
  Braces,
  Bookmark,
  FileSpreadsheet,
  FolderTree,
  Globe,
  ImagePlus,
  Layers,
  Package,
  Palette,
  Percent,
  Shirt,
  Tags,
  Undo2,
  Wand2,
} from 'lucide-vue-next';
import type { Guide } from '../search';

const EDITORES_PRODUCTOS = ['OWNER', 'ADMIN', 'WAREHOUSE'] as const;

export const CATALOGO_GUIDES: Guide[] = [
  {
    slug: 'crear-producto-paso-a-paso',
    module: 'Tienda y catálogo',
    title: 'Crear un producto paso a paso',
    summary: 'Llena nombre, precio, categoría y estado, y deja el producto listo para venderlo en tu catálogo.',
    icon: Package,
    roles: [...EDITORES_PRODUCTOS],
    paths: ['/productos/nuevo'],
    keywords: ['crear producto', 'nuevo producto', 'agregar producto', 'subir producto', 'registrar producto', 'catalogo', 'precio', 'categoria', 'etiquetas', 'marca', 'descripcion'],
    sections: [
      {
        title: 'Crear el producto',
        steps: [
          'Entra a Productos y toca "Nuevo producto".',
          'En "Información básica" escribe el "Nombre" (obligatorio). Si quieres, completa "Marca", "Categoría" y "Descripción".',
          'En "Etiquetas" escribe palabras que ayuden a encontrarlo (por ejemplo "verano" o "algodón") y presiona Enter después de cada una.',
          'En "Variantes y precios" escribe el precio en la columna "Precio". Si tienes el costo, ponlo en "Costo" y verás tu margen.',
          'Toca "Crear producto" (abajo a la derecha).',
        ],
        example: 'Camiseta oversize, categoría Ropa, precio $35.000 y costo $18.000. La pantalla te muestra un margen de 49 %.',
        tip: 'Los precios van en pesos y ya incluyen el impuesto. Si dejas el SKU vacío, VendeYa lo genera solo.',
      },
      {
        title: 'Después de crearlo',
        text: 'Al guardar por primera vez te avisamos "Producto creado" y te llevamos a su ficha. Ahí ya puedes subir las fotos, porque el producto necesita existir antes de recibir imágenes.',
      },
      {
        title: 'Editar un producto que ya existe',
        steps: [
          'Entra a Productos y toca el producto en la lista.',
          'Cambia lo que necesites.',
          'Toca "Guardar cambios".',
        ],
        tip: 'Si tu rol es solo de lectura, verás el aviso "Tu rol permite ver el producto, no modificarlo".',
      },
    ],
    faqs: [
      { q: '¿Quién puede crear productos?', a: 'El propietario, el administrador y el bodeguero. Los demás roles solo pueden ver el catálogo.' },
      { q: '¿Qué pasa si no pongo categoría?', a: 'El producto queda "Sin categoría" y se ve igual en tu tienda; solo no aparece dentro de ninguna categoría.' },
      { q: 'Me sale "Revisa estos datos" y no guarda, ¿qué hago?', a: 'Lee la lista roja arriba de la pantalla: dice exactamente qué corregir, por ejemplo "El nombre debe tener al menos 2 caracteres".' },
    ],
    links: [
      { label: 'Crear un producto', route: 'product-new' },
      { label: 'Ver mis productos', route: 'products' },
    ],
  },
  {
    slug: 'producto-con-tallas-y-colores',
    module: 'Tienda y catálogo',
    title: 'Crear un producto con tallas y colores',
    summary: 'Define atributos como Talla o Color y VendeYa arma todas las combinaciones, cada una con su precio.',
    icon: Shirt,
    roles: [...EDITORES_PRODUCTOS],
    keywords: ['variantes', 'tallas', 'colores', 'talla', 'color', 'atributos', 'combinaciones', 'sku', 'precio base', 'costo base', 'ropa', 'zapatos'],
    sections: [
      {
        title: 'Agregar los atributos',
        steps: [
          'Abre el producto (nuevo o existente) y ve a la tarjeta "Variantes y precios".',
          'Toca "Agregar atributo". El primero aparece como "Talla" y el segundo como "Color"; puedes cambiar el nombre.',
          'Escribe los valores de cada atributo y presiona Enter después de cada uno (por ejemplo S, M, L).',
          'Puedes usar hasta 3 atributos. Para quitar uno, toca la X de su fila.',
        ],
        tip: 'VendeYa crea una variante por cada combinación. Máximo 100 variantes por producto.',
      },
      {
        title: 'Poner precios a todas de una vez',
        steps: [
          'Escribe el "Precio base" y, si quieres, el "Costo base".',
          'Toca "Aplicar a todas". Todas las variantes toman ese precio y costo.',
          'Si alguna talla o color cuesta distinto, cambia su "Precio" directamente en la tabla.',
        ],
        example: 'Camiseta con Talla S, M, L y Color Negro, Blanco: se crean 6 variantes. Pones $35.000 de precio base y los aplicas a las 6.',
      },
      {
        title: 'Ajustar cada variante',
        text: 'En la tabla de variantes puedes llenar el "SKU", el "Código de barras", el "Precio", la "Oferta" y el "Costo". El interruptor "Activa" (última columna) sirve para dejar de vender una combinación sin borrarla.',
        tip: 'Si cambias los valores de un atributo, las variantes que ya existían conservan su precio.',
      },
      { title: 'Guardar', text: 'Toca "Crear producto" o "Guardar cambios".' },
    ],
    faqs: [
      { q: '¿Y si mi producto no tiene tallas ni colores?', a: 'No agregues atributos. El producto queda con una sola variante llamada "Única".' },
      { q: '¿Puedo tener más de 3 atributos?', a: 'No, el máximo es 3 (por ejemplo Talla, Color y Material).' },
      { q: '¿Cómo dejo de vender una talla sin borrarla?', a: 'Apaga el interruptor "Activa" de esa variante y guarda.' },
    ],
    links: [
      { label: 'Crear un producto', route: 'product-new' },
      { label: 'Ver mis productos', route: 'products' },
    ],
  },
  {
    slug: 'producto-desde-codigo-de-barras',
    module: 'Tienda y catálogo',
    title: 'Escanear el código de barras para llenar el producto',
    summary: 'Escribe o escanea el código de barras y VendeYa completa el nombre, la marca y la descripción si lo encuentra.',
    icon: Barcode,
    roles: [...EDITORES_PRODUCTOS],
    keywords: ['codigo de barras', 'escanear', 'camara', 'biblioteca', 'ean', 'lector', 'barcode', 'buscar por codigo'],
    sections: [
      {
        title: 'Llenar un producto nuevo con el código',
        steps: [
          'Entra a Productos y toca "Nuevo producto".',
          'En la tarjeta "¿Tiene código de barras?" escribe el número y toca "Buscar en biblioteca", o toca "Escanear" y apunta la cámara al código.',
          'Si lo encontramos, te decimos "Encontramos el producto en la biblioteca" y completamos nombre, marca y descripción (solo si estaban vacíos).',
          'Si no está, te avisamos "No está en la biblioteca" y dejamos el código puesto en la variante para que completes los datos tú.',
          'Pon el precio y toca "Crear producto".',
        ],
        tip: 'Escanear solo funciona si le das permiso a la cámara del navegador.',
      },
      {
        title: 'Buscar un producto que ya tienes con su código',
        steps: [
          'En la lista de Productos toca el botón del escáner (junto a los filtros).',
          'Apunta la cámara al código. La lista se filtra y muestra una etiqueta "Código de barras".',
          'Para volver a ver todos, toca "Quitar" junto a esa etiqueta.',
        ],
      },
    ],
    faqs: [
      { q: '¿Qué hago si el código no está en la biblioteca?', a: 'Llena el nombre y los demás datos a mano. El código queda guardado en la variante.' },
      { q: '¿Se pisan los datos que ya escribí?', a: 'No. Solo se llenan los campos que estén vacíos.' },
      { q: '¿Dónde cambio el código de una variante?', a: 'En la tabla de "Variantes y precios", columna "Código de barras".' },
    ],
    links: [
      { label: 'Crear un producto', route: 'product-new' },
      { label: 'Ver mis productos', route: 'products' },
    ],
  },
  {
    slug: 'fotos-del-producto',
    module: 'Tienda y catálogo',
    title: 'Subir, ordenar y borrar las fotos de un producto',
    summary: 'Sube hasta 10 fotos, elige cuál es la portada y, si tienes el plan, genera una foto de referencia con IA.',
    icon: ImagePlus,
    roles: [...EDITORES_PRODUCTOS],
    keywords: ['fotos', 'imagenes', 'portada', 'subir foto', 'foto con ia', 'ordenar fotos', 'eliminar foto', 'imagen del producto'],
    sections: [
      {
        title: 'Subir fotos',
        steps: [
          'Primero guarda el producto (las fotos solo se suben cuando el producto ya existe).',
          'Abre el producto y ve a la tarjeta "Imágenes".',
          'Toca "Agregar" y elige una o varias fotos. Aceptamos JPG, PNG o WebP de máximo 5 MB cada una, hasta 10 por producto.',
        ],
      },
      {
        title: 'Elegir la portada y el orden',
        text: 'La primera foto es la portada y tiene la etiqueta "Portada". Para cambiar el orden arrastra una foto a otro lugar, o usa las flechas que aparecen sobre cada foto ("Mover imagen antes / después").',
      },
      {
        title: 'Eliminar una foto',
        text: 'Toca el icono de basura de la foto y confirma "¿Eliminar esta imagen?".',
      },
      {
        title: 'Foto de referencia con IA (plan Distribuidor)',
        steps: [
          'Toca "Generar con IA" dentro de la tarjeta "Imágenes". Usa 5 créditos de IA.',
          'La foto queda de portada con la etiqueta "IA". Es de referencia: cuando puedas, sube la foto real.',
          'Para hacerlo con todos los productos sin foto, en la lista de Productos toca "Fotos con IA" y confirma. Genera hasta 200 por vez, en segundo plano, y cada foto usa 5 créditos.',
        ],
        tip: 'Si tu plan no incluye IA, el botón te muestra cómo subir de plan.',
      },
    ],
    faqs: [
      { q: 'Me dice que la foto supera 5 MB, ¿qué hago?', a: 'Reduce el tamaño de la foto (por ejemplo tómala con menos calidad o usa una app para comprimirla) y vuelve a subirla.' },
      { q: '¿Por qué no veo el botón "Agregar"?', a: 'Porque ya tienes 10 fotos, o tu rol solo permite ver el producto.' },
    ],
    links: [
      { label: 'Ver mis productos', route: 'products' },
      { label: 'Créditos de IA', route: 'ai' },
    ],
  },
  {
    slug: 'producto-en-oferta-con-fechas',
    module: 'Tienda y catálogo',
    title: 'Poner un producto en oferta con fechas',
    summary: 'Escribe un precio de oferta y, si quieres, programa desde qué día y hasta qué día se aplica.',
    icon: Percent,
    roles: [...EDITORES_PRODUCTOS],
    keywords: ['oferta', 'descuento', 'precio de oferta', 'rebaja', 'promocion', 'vigencia', 'fechas', 'cuenta regresiva', 'antes ahora'],
    sections: [
      {
        title: 'Poner el precio de oferta',
        steps: [
          'Abre el producto y ve a "Variantes y precios".',
          'En la fila de la variante, escribe el valor en la columna "Oferta". Tiene que ser menor que el "Precio".',
          'Toca "Guardar cambios".',
        ],
        example: 'Precio normal $50.000 y Oferta $39.900: tus clientes ven "Antes $50.000, ahora $39.900".',
        tip: 'Si la oferta es igual o mayor que el precio, no deja guardar y te avisa "la oferta debe ser menor que el precio".',
      },
      {
        title: 'Programar desde y hasta cuándo',
        steps: [
          'Debajo de la tabla toca "Programar vigencia de ofertas".',
          'Aparece la columna "Vigencia de la oferta" con dos fechas: inicio y fin.',
          'Escoge las fechas y toca "Guardar cambios". Para esconder esas columnas toca "Ocultar vigencia de ofertas".',
        ],
        text: 'Sin fechas, la oferta queda activa hasta que la borres. Con fechas, empieza al comienzo del día de inicio y termina al final del día de fin.',
      },
      {
        title: 'Mostrar las ofertas en tu tienda',
        text: 'En el editor de diseño de la tienda puedes agregar la sección "Ofertas con cuenta regresiva" (ver la guía "Agregar, ordenar u ocultar secciones de tu tienda"). Allí eliges la hora en que termina la cuenta regresiva.',
      },
      {
        title: 'Quitar la oferta',
        text: 'Borra el valor de la casilla "Oferta" y guarda. El producto vuelve a su precio normal.',
      },
    ],
    faqs: [
      { q: '¿La oferta es por producto o por talla?', a: 'Por variante: cada talla o color tiene su propia casilla "Oferta".' },
      { q: '¿El precio de oferta incluye IVA?', a: 'Sí, todos los precios del producto se escriben con el impuesto incluido.' },
    ],
    links: [
      { label: 'Ver mis productos', route: 'products' },
      { label: 'Diseño de la tienda', route: 'store-design' },
    ],
  },
  {
    slug: 'iva-y-impuesto-del-producto',
    module: 'Tienda y catálogo',
    title: 'Elegir el IVA o impuesto de un producto',
    summary: 'Define si el producto lleva IVA 19 %, 5 %, es exento, excluido o lleva impuesto al consumo.',
    icon: Percent,
    roles: [...EDITORES_PRODUCTOS],
    keywords: ['iva', 'impuesto', 'inc', 'excluido', 'exento', 'dian', 'tarifa', 'impuesto al consumo', '19', '5'],
    sections: [
      {
        title: 'Escoger el impuesto',
        steps: [
          'Abre el producto y ve a la tarjeta "Venta y disponibilidad".',
          'En "Impuesto incluido en el precio" elige una opción: "IVA 19 %", "IVA 5 %", "Exento de IVA (0 %)", "Excluido de IVA" o "Impuesto al consumo (INC) 8 %".',
          'Toca "Guardar cambios".',
        ],
        text: 'Esta opción define cómo se factura el producto ante la DIAN. El precio que le muestras al cliente siempre incluye el impuesto: no tienes que sumarlo tú.',
        example: 'Un producto con IVA 19 % que vendes a $11.900 ya trae el IVA adentro: el cliente paga $11.900 y en la factura se separa la base y el impuesto.',
      },
      {
        title: 'Si no estás seguro',
        text: 'Pregúntale a tu contador qué tratamiento tiene cada producto. Si el producto es nuevo, empieza con "Excluido de IVA" (es la opción que viene por defecto) y corrígelo con tu contador.',
      },
    ],
    faqs: [
      { q: '¿Cuál es la diferencia entre exento y excluido?', a: 'Son tratamientos distintos ante la DIAN. VendeYa los separa para que la factura salga con el tratamiento correcto; tu contador te dice cuál aplica a cada producto.' },
      { q: '¿Tengo que sumar el IVA al precio?', a: 'No. Escribe el precio final al público; VendeYa calcula el impuesto que ya está incluido.' },
    ],
    links: [
      { label: 'Ver mis productos', route: 'products' },
      { label: 'Crear un producto', route: 'product-new' },
    ],
  },
  {
    slug: 'estados-del-producto-ocultar-eliminar',
    module: 'Tienda y catálogo',
    title: 'Estados del producto: ocultar, agotar, preventa y eliminar',
    summary: 'Cambia el estado para ocultar un producto, venderlo bajo pedido o en preventa, o elimínalo del catálogo.',
    icon: Layers,
    roles: [...EDITORES_PRODUCTOS],
    keywords: ['ocultar producto', 'agotado', 'bajo pedido', 'preventa', 'eliminar producto', 'borrar producto', 'estado', 'destacado', 'lista de espera', 'canales'],
    sections: [
      {
        title: 'Cambiar el estado',
        steps: [
          'Abre el producto y ve a "Venta y disponibilidad".',
          'En "Estado" elige: "Activo", "Oculto", "Agotado", "Bajo pedido" o "Preventa".',
          'Si eliges "Bajo pedido" aparece "Días de fabricación / entrega". Si eliges "Preventa" aparece "Preventa hasta" (una fecha).',
          'Toca "Guardar cambios".',
        ],
        example: 'Haces tortas por encargo: estado "Bajo pedido" y "Días de fabricación / entrega" = 2.',
        tip: 'En la lista de Productos puedes filtrar por estado con la lista "Todos los estados".',
      },
      {
        title: 'Qué hacer cuando se agota',
        text: 'En "Cuando se agote" elige "Mostrar como agotado", "Ocultar del catálogo" o "Lista de espera (avísame)".',
      },
      {
        title: 'Destacar o controlar dónde se vende',
        text: 'El interruptor "Producto destacado" lo muestra en la sección Destacados. En "Canales de venta" marcas dónde se vende: Catálogo, Mayoristas (B2B) o Bot de WhatsApp. En "Sedes donde se vende" eliges las sedes (si no marcas ninguna, se vende en todas). En "Días y horas en que se vende" puedes limitar, por ejemplo, un menú de desayunos.',
      },
      {
        title: 'Eliminar un producto',
        steps: [
          'Abre el producto. Arriba a la derecha toca "Eliminar" (solo lo ven el propietario y el administrador).',
          'Confirma. El producto deja de aparecer en el catálogo; el historial de ventas e inventario se conserva.',
        ],
        tip: 'Si solo quieres que no se vea por un tiempo, es mejor ponerlo en estado "Oculto": así no lo pierdes.',
      },
    ],
    faqs: [
      { q: '¿Un producto oculto se pierde?', a: 'No. Sigue en tu lista de Productos con la etiqueta "Oculto"; solo deja de verse en el catálogo.' },
      { q: '¿Puedo recuperar un producto eliminado?', a: 'No desde la pantalla. Por eso es mejor ocultarlo si no estás seguro.' },
      { q: '¿Por qué no veo el botón Eliminar?', a: 'Solo el propietario y el administrador pueden eliminar productos.' },
    ],
    links: [
      { label: 'Ver mis productos', route: 'products' },
      { label: 'Crear un producto', route: 'product-new' },
    ],
  },
  {
    slug: 'unidades-de-venta-paca-caja',
    module: 'Tienda y catálogo',
    title: 'Vender por paca, caja o bulto (unidades de venta)',
    summary: 'Agrega una presentación como "Paca x12" para vender varias unidades juntas con su propio precio.',
    icon: Package,
    roles: [...EDITORES_PRODUCTOS],
    keywords: ['paca', 'caja', 'bulto', 'unidad de venta', 'factor', 'presentacion', 'por mayor', 'docena'],
    sections: [
      {
        title: 'Agregar una unidad de venta',
        steps: [
          'Abre el producto y ve a la tarjeta "Unidades de venta".',
          'Toca "Agregar unidad de venta". La primera sale como "Unidad" con factor 1; las siguientes como "Paca x12" con factor 12.',
          'Escribe el "Nombre", el "Factor" (cuántas unidades trae), el "Precio" (opcional) y el "Código" de barras si tiene uno.',
          'Si tienes varias, marca cuál es la predeterminada.',
          'Toca "Guardar cambios".',
        ],
        example: 'Gaseosa a $2.500 la unidad. Paca x12 con precio vacío: se calcula $30.000 (2.500 × 12). Si la vendes con descuento, escribe $28.000 en "Precio".',
        tip: 'Debajo de cada unidad ves un resumen como "Paca x12 = 12 unidades · $30.000" para confirmar que quedó bien.',
      },
      { title: 'Quitar una unidad', text: 'Toca el icono de basura al final de su fila y guarda.' },
    ],
    faqs: [
      { q: '¿Qué es el factor?', a: 'Cuántas unidades sueltas trae esa presentación. Una caja de 24 tiene factor 24. Debe ser 1 o más.' },
      { q: '¿Qué pasa si dejo el precio vacío?', a: 'Se calcula solo: precio de la unidad por el factor.' },
    ],
    links: [
      { label: 'Ver mis productos', route: 'products' },
      { label: 'Crear un producto', route: 'product-new' },
    ],
  },
  {
    slug: 'importar-productos-excel',
    module: 'Tienda y catálogo',
    paths: ['/productos/importar'],
    title: 'Importar muchos productos desde Excel',
    summary: 'Descarga la plantilla, llénala, súbela y revisa los errores antes de que se cree nada.',
    icon: FileSpreadsheet,
    roles: [...EDITORES_PRODUCTOS],
    keywords: ['importar', 'excel', 'xlsx', 'carga masiva', 'subir muchos productos', 'plantilla excel', 'cargar productos', 'masivo'],
    sections: [
      {
        title: 'Los 3 pasos',
        steps: [
          'En Productos toca "Importar".',
          'Paso 1: toca "Plantilla .xlsx" para descargar el Excel de ejemplo. Tiene columnas como Nombre, Precio, SKU, Código de barras, Atributos (por ejemplo Talla:M;Color:Rojo) e IVA.',
          'Llena la plantilla con tus productos y guárdala como .xlsx.',
          'Paso 2: arrastra el archivo a la zona punteada o toca para elegirlo. Solo aceptamos .xlsx de máximo 5 MB.',
          'Revisamos cada fila sin guardar nada. Si todo está bien verás "El archivo está listo".',
          'Paso 3: toca "Importar N producto(s)". Verás "Importación completada".',
        ],
      },
      {
        title: 'Si hay errores',
        text: 'Te mostramos una tabla con el número de "Fila" y qué corregir en cada una. No se guardó nada. Corrige tu Excel y súbelo otra vez.',
      },
      {
        title: 'Ya tengo mercancía en el local',
        text: 'Al terminar te sugerimos cargarla como "inventario inicial" con su costo, para que tu inventario y tu contabilidad empiecen con lo que de verdad tienes.',
      },
    ],
    faqs: [
      { q: '¿Por qué no me deja subir mi archivo?', a: 'Debe ser Excel moderno (.xlsx) y pesar menos de 5 MB. Si es .xls o .csv, ábrelo en Excel y guárdalo como .xlsx.' },
      { q: '¿Se crean productos aunque haya filas con error?', a: 'No. Primero se revisa todo y solo puedes importar cuando no hay errores.' },
      { q: '¿Quién puede importar?', a: 'El propietario, el administrador y el bodeguero.' },
    ],
    links: [
      { label: 'Importar productos', route: 'products-import' },
      { label: 'Ver mis productos', route: 'products' },
    ],
  },
  {
    slug: 'categorias-y-subcategorias',
    module: 'Tienda y catálogo',
    title: 'Organizar categorías y subcategorías',
    summary: 'Crea categorías, anida subcategorías, ponles imagen y ordénalas como quieras.',
    icon: FolderTree,
    roles: [...EDITORES_PRODUCTOS],
    paths: ['/productos/categorias'],
    keywords: ['categorias', 'subcategorias', 'organizar catalogo', 'imagen de categoria', 'orden', 'agrupar productos', 'eliminar categoria'],
    sections: [
      {
        title: 'Crear una categoría',
        steps: [
          'En Productos toca "Categorías".',
          'Toca "Nueva categoría".',
          'Escribe el "Nombre". Deja "Categoría superior" en "Ninguna (categoría principal)".',
          'En "Orden" pon un número: el menor aparece primero.',
          'Toca "Guardar".',
        ],
      },
      {
        title: 'Crear una subcategoría',
        steps: [
          'En la fila de la categoría toca el botón "+" ("Agregar subcategoría a …").',
          'Escribe el nombre; la categoría superior ya viene elegida.',
          'Toca "Guardar".',
        ],
        example: 'Ropa › Camisetas, Ropa › Pantalones.',
      },
      {
        title: 'Ponerle imagen a una categoría',
        steps: [
          'Toca el icono de imagen de la categoría.',
          'Elige una foto JPG, PNG o WebP de hasta 5 MB (también puedes arrastrarla).',
          'Toca "Guardar imagen". Para quitarla, "Quitar imagen".',
        ],
        text: 'Tu tienda la muestra en círculo, cuadrado o tarjeta, según tu diseño.',
      },
      {
        title: 'Editar o eliminar',
        text: 'El lápiz edita nombre, categoría superior y orden. El icono de basura (solo propietario y administrador) elimina: los productos quedan sin categoría y las subcategorías pasan a la categoría de arriba.',
      },
      {
        title: 'Asignar productos',
        text: 'La categoría de cada producto se elige en el producto, en "Información básica" › "Categoría". En la lista de categorías ves cuántos productos tiene cada una.',
      },
    ],
    faqs: [
      { q: '¿Cuántos niveles de subcategorías puedo hacer?', a: 'Puedes anidar subcategorías dentro de subcategorías; la pantalla las muestra con sangría.' },
      { q: '¿Si elimino una categoría se borran sus productos?', a: 'No. Los productos quedan "Sin categoría".' },
    ],
    links: [
      { label: 'Ir a Categorías', route: 'categories' },
      { label: 'Ver mis productos', route: 'products' },
    ],
  },
  {
    slug: 'lista-de-precios-mayoristas',
    module: 'Tienda y catálogo',
    title: 'Crear una lista de precios para mayoristas',
    summary: 'Define precios especiales por tipo de cliente y asígnalos en la ficha del cliente.',
    icon: Tags,
    roles: ['OWNER', 'ADMIN'],
    paths: ['/productos/listas-de-precios'],
    keywords: ['lista de precios', 'mayorista', 'precio especial', 'vip', 'precio por cliente', 'distribuidor', 'precios diferentes'],
    sections: [
      {
        title: 'Crear la lista',
        steps: [
          'En Productos toca "Listas de precios" y luego "Nueva lista".',
          'Escribe el "Nombre" (por ejemplo "Mayorista") y el "Código" en MAYÚSCULAS, números o guion bajo (por ejemplo MAYORISTA).',
          'Toca "Guardar". La lista queda seleccionada.',
        ],
        tip: 'Si tu plan limita las listas, arriba ves cuántas llevas, por ejemplo "1 de 2". Al llegar al tope, "Nueva lista" te muestra cómo mejorar el plan.',
      },
      {
        title: 'Ponerle precios',
        steps: [
          'Con la lista seleccionada, en "Agregar producto a la lista…" busca el producto y elígelo.',
          'Escribe el precio especial de cada producto en su casilla.',
          'Toca "Guardar precios".',
        ],
        example: 'Camiseta: precio normal $35.000 y precio Mayorista $28.000. Cada fila te recuerda el precio normal.',
      },
      {
        title: 'Cambiar precios desde el producto',
        text: 'También puedes llenarlos en la ficha del producto, tarjeta "Precios por lista" (aparece al editar un producto cuando ya tienes listas). Si dejas una casilla vacía, se usa el precio normal.',
      },
      {
        title: 'Asignar la lista a un cliente',
        text: 'La lista se asigna en la ficha del cliente: desde ahí esa persona verá sus precios especiales.',
      },
      {
        title: 'Quitar un producto, editar o eliminar la lista',
        text: 'La basura de cada fila quita ese producto de la lista. El lápiz de arriba edita nombre y código. La basura de arriba elimina la lista; los clientes asignados vuelven al precio normal.',
      },
    ],
    faqs: [
      { q: '¿Qué es la lista "Principal"?', a: 'Es el precio normal de cada producto. No se edita aquí: se cambia en el producto.' },
      { q: '¿Quién puede editar las listas?', a: 'Solo el propietario y el administrador. Los demás pueden verlas.' },
    ],
    links: [
      { label: 'Ir a Listas de precios', route: 'price-lists' },
      { label: 'Ver mis clientes', route: 'customers' },
    ],
  },
  {
    slug: 'secciones-de-tu-tienda',
    module: 'Tienda y catálogo',
    title: 'Agregar, ordenar u ocultar secciones de tu tienda',
    summary: 'Usa el panel "Capas" para armar tu tienda: agrega secciones, cámbiales el orden, duplícalas, ocúltalas o bórralas.',
    icon: Layers,
    roles: ['OWNER', 'ADMIN'],
    keywords: ['secciones', 'capas', 'agregar seccion', 'ordenar secciones', 'ocultar seccion', 'duplicar seccion', 'eliminar seccion', 'banner', 'destacados', 'ofertas', 'testimonios', 'preguntas frecuentes', 'portada'],
    sections: [
      {
        title: 'Dónde están las secciones',
        text: 'Entra a Tienda (se abre "Diseño de la tienda"). En el panel "Capas" ves "Cabecera", tus secciones en orden y "Pie de página". En celular, "Capas" es un desplegable arriba del panel de propiedades. Tocas una capa y a la derecha cambias sus textos, imágenes y estilo (pestañas "Contenido", "Estilo" y "Avanzado").',
      },
      {
        title: 'Agregar una sección',
        steps: [
          'En "Capas" toca "Agregar sección".',
          'Elige el tipo: Portada, Barra de anuncio, Destacados, Categorías, Ofertas con cuenta regresiva, Más vendidos, Banner promocional, Beneficios, Galería de fotos, Marcas, Testimonios, Llamado a WhatsApp, Información, Preguntas frecuentes, Todos los productos o Banner de imagen.',
          'Edita sus textos en el panel de la derecha.',
        ],
        text: 'Algunos tipos solo pueden estar una vez; otros (Banner de imagen, Destacados, Banner promocional, Beneficios, Galería, Testimonios y Preguntas frecuentes) puedes repetirlos. El máximo es 20 secciones: abajo ves el contador, por ejemplo "8/20 secciones".',
        tip: 'Si quieres que la IA te arme una sección, toca "Nueva sección con IA" (ver la guía de IA por sección).',
      },
      {
        title: 'Cambiar el orden',
        text: 'Arrastra una sección hacia arriba o abajo en "Capas". Si prefieres botones, selecciónala y usa "Subir sección" o "Bajar sección" en la barra de su panel; en computador también sirve Alt + flechas.',
      },
      {
        title: 'Ocultar, mostrar, duplicar o eliminar',
        steps: [
          'Ocultar o mostrar: toca el ojo de la sección. Una sección oculta se guarda pero tus clientes no la ven.',
          'Duplicar: toca el icono de copiar (útil para hacer dos banners parecidos).',
          'Eliminar: toca la basura y confirma "¿Eliminar …?". Si te arrepientes, usa Deshacer (Ctrl+Z) mientras no recargues la página.',
          'Restablecer una sección: abre su pestaña "Avanzado" y toca "Restablecer sección" para volver a los textos de la plantilla.',
        ],
        tip: 'Si solo quieres que no se vea, ocúltala en vez de eliminarla.',
      },
      {
        title: 'Elegir qué productos muestra',
        text: 'En secciones como Destacados puedes elegir productos o categorías a mano. Si no eliges ninguno, se muestran automáticamente (el botón "Mostrar automáticamente" o "Mostrar todas" te devuelve a eso).',
      },
      {
        title: 'Recuerda publicar',
        text: 'Todo queda como borrador. Tus clientes ven los cambios cuando toques "Publicar" (ver "Publicar, descartar y deshacer cambios").',
      },
    ],
    faqs: [
      { q: 'Me dice "Máximo 20 secciones", ¿qué hago?', a: 'Elimina las que ya no uses. Las ocultas también cuentan en el total, así que bórralas si no las quieres.' },
      { q: '¿Los testimonios se muestran?', a: 'Solo si son opiniones reales. Los textos de ejemplo no se publican: reemplázalos por opiniones de tus clientes.' },
      { q: '¿Quién puede editar la tienda?', a: 'El propietario y el administrador.' },
    ],
    links: [
      { label: 'Ir al diseño de la tienda', route: 'store-design' },
      { label: 'Ver mis productos', route: 'products' },
    ],
  },
  {
    slug: 'colores-y-letras-de-tu-tienda',
    module: 'Tienda y catálogo',
    title: 'Cambiar colores y letras de tu tienda',
    summary: 'Con "Estilos globales" cambias colores, modo claro u oscuro, tipos de letra, botones y tarjetas de toda la tienda.',
    icon: Palette,
    roles: ['OWNER', 'ADMIN'],
    keywords: ['colores', 'letras', 'tipografia', 'fuente', 'modo oscuro', 'estilos globales', 'botones', 'tarjeta de producto', 'logo', 'cabecera', 'pie de pagina', 'whatsapp flotante'],
    sections: [
      {
        title: 'Abrir los estilos',
        text: 'Entra a Tienda y, en "Capas", toca "Estilos globales". Los cambios se ven al instante en la vista previa.',
      },
      {
        title: 'Colores',
        steps: [
          'Abre el bloque "Colores".',
          'Cambia "Principal", "Acento" y "Fondo" con el selector de color.',
          'En "Modo de color" elige "Claro", "Oscuro" o "Automático".',
        ],
        tip: 'Si el color principal queda con poco contraste sobre el fondo, lo ajustamos solos para que se lea bien.',
      },
      {
        title: 'Letras',
        text: 'En "Tipografía" elige la "Fuente de títulos" y la "Fuente de texto", y decide si los títulos van en mayúsculas o como los escribas ("Títulos en"). También puedes ajustar fuente, grosor, tamaño y espaciado de cada nivel de texto.',
      },
      {
        title: 'Botones, tarjetas y fotos',
        text: 'En "Formas y bordes" cambias el "Redondeo general" y el "Estilo de botones". En "Portada y productos" eliges el patrón de la portada, la "Distribución de productos", la "Tarjeta de producto", el "Espaciado", la "Forma de las fotos" y las "Columnas en computador". En "Animaciones" decides cuánto movimiento tiene la tienda.',
      },
      {
        title: 'Logo, cabecera y pie de página',
        steps: [
          'En "Capas" toca "Cabecera" y sube tu logo (PNG, JPG o WebP de hasta 5 MB).',
          'Ojo: el logo se publica de inmediato, no espera al botón "Publicar".',
          'Ahí mismo activas o apagas el "Botón flotante de WhatsApp".',
          'En "Pie de página" cambias los textos del pie; el contacto, horarios y redes salen de la configuración de tu negocio.',
        ],
      },
      {
        title: 'Colores solo de una sección',
        text: 'Abre la sección y entra a su pestaña "Estilo": allí cambias "Color de fondo" (predefinido o personalizado, con degradado), colores de texto y acento, columnas y formas, solo para esa sección.',
      },
    ],
    faqs: [
      { q: '¿Cómo vuelvo a los colores de la plantilla?', a: 'En el menú "Más acciones" (los tres puntos) toca "Restablecer plantilla". Vuelven colores, estilos, textos y secciones originales; puedes deshacer.' },
      { q: 'Escogí un color y no se ve en mi tienda real', a: 'Todo es borrador hasta que toques "Publicar".' },
    ],
    links: [
      { label: 'Ir al diseño de la tienda', route: 'store-design' },
    ],
  },
  {
    slug: 'publicar-descartar-deshacer-tienda',
    module: 'Tienda y catálogo',
    title: 'Publicar, descartar y deshacer cambios de tu tienda',
    summary: 'Revisa en la vista previa, publica cuando estés listo, o descarta el borrador y deshaz errores.',
    icon: Undo2,
    roles: ['OWNER', 'ADMIN'],
    keywords: ['publicar', 'descartar', 'deshacer', 'rehacer', 'borrador', 'vista previa', 'celular', 'computador', 'ver tienda', 'restablecer', 'ctrl z', 'sin publicar'],
    sections: [
      {
        title: 'Cómo funciona el borrador',
        text: 'Todo lo que cambias se guarda solo como borrador. Arriba ves "Guardando…", "Borrador guardado" y la etiqueta "Sin publicar". Tus clientes siguen viendo la tienda anterior hasta que publiques. Cuando todo está publicado dice "Todo publicado".',
      },
      {
        title: 'Ver cómo queda (celular y computador)',
        steps: [
          'Arriba elige el dispositivo de la vista previa: "Móvil", "Tableta" o "Escritorio".',
          'En pantallas pequeñas alterna entre "Editar" y "Vista previa".',
          'Toca "Ver tienda" para abrir tu tienda real en otra pestaña.',
          'También puedes tocar un elemento de la vista previa para editarlo.',
        ],
      },
      {
        title: 'Publicar',
        steps: [
          'Revisa que no aparezcan errores en rojo (el contador "N errores" te lleva al primero).',
          'Toca "Publicar".',
          'Verás "Diseño publicado" y puedes tocar "Ver tienda".',
        ],
        tip: 'El botón "Publicar" está apagado si no hay cambios o si hay errores por corregir.',
      },
      {
        title: 'Deshacer y rehacer',
        text: 'Los botones de flechas de la barra superior son "Deshacer (Ctrl+Z)" y "Rehacer (Ctrl+Shift+Z)". Funcionan mientras no recargues la página.',
      },
      {
        title: 'Descartar todo el borrador',
        steps: [
          'Toca "Más acciones" (los tres puntos).',
          'Elige "Descartar cambios" y confirma.',
          'El editor vuelve al diseño que tu tienda muestra ahora. Esto no se puede deshacer.',
        ],
      },
      {
        title: 'Volver a la plantilla original',
        text: 'En "Más acciones" > "Restablecer plantilla" vuelven los colores, textos y secciones de la plantilla que elegiste. Eso sí se puede deshacer.',
      },
    ],
    faqs: [
      { q: 'Aparece "Error al guardar el borrador"', a: 'Toca "Reintentar" junto al mensaje. Revisa tu conexión a internet.' },
      { q: 'Dice "Corrige los errores para guardar"', a: 'Hay un campo con un valor inválido. Toca el contador rojo de errores y te lleva al campo.' },
      { q: 'Salí del editor sin publicar, ¿se perdió?', a: 'No, el borrador queda guardado. Vuelve a entrar a Tienda y lo verás con "Sin publicar".' },
    ],
    links: [
      { label: 'Ir al diseño de la tienda', route: 'store-design' },
    ],
  },
  {
    slug: 'plantillas-y-mis-plantillas',
    module: 'Tienda y catálogo',
    title: 'Elegir una plantilla y guardar tu diseño (Mis plantillas)',
    summary: 'Cambia de plantilla sin perder tus colores y textos, y guarda tu diseño para reutilizarlo después.',
    icon: Bookmark,
    roles: ['OWNER', 'ADMIN'],
    keywords: ['plantilla', 'plantillas', 'mis plantillas', 'guardar diseno', 'galeria', 'cambiar plantilla', 'reutilizar diseno', 'temporada', 'conservar colores'],
    sections: [
      {
        title: 'Aplicar una plantilla de la galería',
        steps: [
          'En Tienda toca "Plantillas" en "Capas" (o "Más acciones" > "Cambiar plantilla").',
          'Busca con "Buscar plantilla…" o filtra por categoría.',
          'Toca la que te guste ("Usar esta plantilla").',
          'Decide si marcas "Conservar mis colores" y "Conservar mis textos e imágenes".',
          'Toca "Aplicar plantilla". Se guarda como borrador.',
        ],
        tip: 'Las secciones que la plantilla no usa quedan ocultas, no se borran. Puedes deshacer con Ctrl+Z.',
      },
      {
        title: 'Guardar tu diseño en "Mis plantillas"',
        steps: [
          'Abre la galería de plantillas y busca el bloque "Mis plantillas".',
          'Toca "Guardar mi diseño actual".',
          'Ponle un nombre, por ejemplo "Temporada navideña", y toca "Guardar".',
        ],
        example: 'Guardas tu diseño de diciembre como "Navidad 2026" y en enero lo reemplazas por otro; el próximo diciembre lo vuelves a usar con un toque.',
      },
      {
        title: 'Reutilizar, renombrar o borrar',
        text: 'Toca una de tus plantillas ("Usar esta plantilla") para aplicarla como borrador. El lápiz cambia el nombre y la basura la borra. Las creadas con IA llevan la etiqueta "Creada con IA".',
      },
    ],
    faqs: [
      { q: '¿Usar una plantilla publica mi tienda?', a: 'No. Queda como borrador hasta que toques "Publicar".' },
      { q: '¿Se borran mis productos al cambiar de plantilla?', a: 'No. La plantilla solo cambia el diseño; tus productos y categorías siguen igual.' },
    ],
    links: [
      { label: 'Ir al diseño de la tienda', route: 'store-design' },
    ],
  },
  {
    slug: 'tienda-con-ia-paso-a-paso',
    module: 'Tienda y catálogo',
    title: 'Plantilla con IA, Ajustar con IA y IA por sección',
    summary: 'Pide a la IA que arme tu tienda, ajuste un detalle o rediseñe una sola sección, siempre como borrador.',
    icon: Wand2,
    roles: ['OWNER', 'ADMIN'],
    feature: 'ai',
    keywords: ['plantilla con ia', 'ajustar con ia', 'nueva seccion con ia', 'cambiar con ia', 'creditos', 'inteligencia artificial', 'imagenes con ia', 'disenar con ia'],
    sections: [
      {
        title: 'Plantilla con IA',
        steps: [
          'En el editor toca "Plantilla con IA".',
          'Cuenta cómo es tu negocio y cómo quieres que se vea (o toca una de las "Ideas para empezar").',
          'Si quieres imágenes de banners y portada hechas por IA, marca "Generar imágenes para banners y portada" (5 créditos por imagen, solo se cobran las que se generan).',
          'Toca "Crear plantilla" (usa 3 créditos). Revisas "Qué incluye".',
          'Elige: "Usar en mi tienda", "Guardar en Mis plantillas", "Otra idea" (usa créditos) o "Cambiar descripción".',
        ],
        example: 'Panadería de barrio, cálida y familiar, con domicilios.',
        tip: 'La IA usa tus productos, categorías y domicilios reales. Los testimonios quedan ocultos con textos de ejemplo para que pongas opiniones verdaderas.',
      },
      {
        title: 'Ajustar con IA',
        steps: [
          'Toca "Ajustar con IA".',
          'Escribe el cambio, por ejemplo "Pon todo en verde" o "Quita el banner de ofertas".',
          'Toca "Aplicar con IA" (usa 3 créditos). El cambio entra a tu borrador y te cuenta qué cambió.',
          'Si no te gusta, toca "Deshacer".',
        ],
      },
      {
        title: 'IA por sección',
        steps: [
          'Para una sección nueva: en "Capas" toca "Nueva sección con IA" y describe lo que quieres.',
          'Para cambiar una sección que ya tienes: ábrela y toca "Cambiar con IA".',
          'Cada uso cuesta 1 crédito. El resto de tu tienda no se toca.',
        ],
      },
      {
        title: 'Créditos y plan',
        text: 'Estas funciones están en el plan Distribuidor. Si no te alcanzan los créditos, el aviso trae el enlace "Comprar créditos". Con tu llave propia de Claude el texto no gasta créditos, pero las imágenes sí.',
      },
    ],
    faqs: [
      { q: '¿La IA publica sin que yo lo sepa?', a: 'No. Todo queda en el borrador hasta que tú toques "Publicar".' },
      { q: 'No me deja usar la IA', a: 'Primero corrige los errores del diseño (la IA trabaja sobre tu borrador), y revisa que tu plan sea Distribuidor.' },
    ],
    links: [
      { label: 'Ir al diseño de la tienda', route: 'store-design' },
      { label: 'Créditos de IA', route: 'ai' },
    ],
  },
  {
    slug: 'css-personalizado-tienda',
    module: 'Tienda y catálogo',
    title: 'Ajustes finos con CSS personalizado',
    summary: 'Para quien sabe un poco de CSS: agrega estilos propios a tu tienda con revisión de seguridad.',
    icon: Braces,
    roles: ['OWNER', 'ADMIN'],
    feature: 'customCss',
    keywords: ['css', 'estilos personalizados', 'codigo', 'avanzado', 'diseno avanzado'],
    sections: [
      {
        title: 'Escribir tu CSS',
        steps: [
          'En Tienda, en "Capas", toca "CSS personalizado" (tiene candado si tu plan no lo incluye).',
          'Escribe tu código en "Tu CSS". Verás "Revisando…", "Sin errores" o la lista de errores con su línea.',
          'Si hay errores, toca uno para saltar a esa línea y corrígelo.',
          'Publica con "Publicar".',
        ],
        tip: 'El interruptor "Activado" te deja apagarlo sin borrar el código.',
      },
      {
        title: 'Qué se permite',
        text: 'Todo se aplica solo dentro de tu tienda. Se permiten colores, fondos, bordes, sombras, tipografía, espaciado y animaciones. No se permiten @import, @font-face ni position: fixed. El máximo es 10 KB.',
      },
      {
        title: 'Quién puede',
        text: 'Solo el propietario y el administrador, con el plan Pro o Distribuidor.',
      },
    ],
    faqs: [
      { q: 'No sé CSS, ¿lo necesito?', a: 'No. Con "Estilos globales" y el estilo de cada sección cubres casi todo sin escribir código.' },
      { q: 'El servidor rechazó mi CSS', a: 'Te mostramos las líneas con problema en el panel. Corrígelas y vuelve a publicar.' },
    ],
    links: [
      { label: 'Ir al diseño de la tienda', route: 'store-design' },
    ],
  },
  {
    slug: 'dominio-propio-paso-a-paso',
    module: 'Tienda y catálogo',
    title: 'Conectar tu dominio propio paso a paso',
    summary: 'Usa una dirección como tienda.minegocio.com: la guardas, creas 2 registros DNS y verificas.',
    icon: Globe,
    roles: ['OWNER'],
    feature: 'customDomain',
    paths: ['/tienda/dominio'],
    keywords: ['dominio', 'dominio propio', 'dns', 'cname', 'txt', 'godaddy', 'namecheap', 'cloudflare', 'https', 'verificar dominio', 'direccion de mi tienda', 'www'],
    sections: [
      {
        title: 'Antes de empezar',
        text: 'Necesitas haber comprado un dominio (en GoDaddy, Namecheap, Cloudflare u otro) y estar en el plan Pro o superior. Solo el propietario puede cambiar el dominio; los demás lo ven pero no lo modifican.',
      },
      {
        title: 'Paso 1: guardar el dominio',
        steps: [
          'En Tienda entra a "Dominio propio" (también desde el editor, en "Pie de página" > "Dirección de tu tienda").',
          'Escribe tu dominio en "Dominio", por ejemplo tienda.minegocio.com (sin https://).',
          'Toca "Guardar". Verás "Dominio guardado" y la etiqueta "Pendiente de verificación".',
        ],
      },
      {
        title: 'Paso 2: crear los 2 registros DNS',
        steps: [
          'En la tarjeta "Configura tu DNS" verás un registro TXT y uno CNAME, cada uno con "Nombre" y "Valor".',
          'Toca el icono de copiar de cada dato.',
          'Entra al panel de tu proveedor de dominio y crea los dos registros con esos mismos datos.',
        ],
        tip: 'Si te enredas, pídele a tu proveedor de dominio que te ayude a "crear un registro TXT y un CNAME"; solo tienes que darles esos datos.',
      },
      {
        title: 'Paso 3: verificar',
        steps: [
          'Toca "Verificar ahora".',
          'Si aparece "¡Dominio verificado!", el certificado HTTPS se activa solo y verás "Todo listo".',
          'Si dice "Aún no vemos el registro TXT", espera: los cambios de DNS pueden tardar desde minutos hasta 24 horas. Vuelve a tocar "Verificar ahora" más tarde.',
        ],
      },
      {
        title: 'Quitar el dominio',
        text: 'Toca "Quitar" y confirma. Tu tienda sigue disponible en la dirección de VendeYa.',
      },
    ],
    faqs: [
      { q: '¿Pierdo mi dirección de VendeYa?', a: 'No. Las "Direcciones incluidas" siguen funcionando.' },
      { q: 'Me sale "Dominio inválido"', a: 'Escríbelo así: tienda.minegocio.com, sin https:// ni barras.' },
      { q: 'No veo la pantalla, solo un candado', a: 'Tu plan no incluye dominio propio. Está disponible desde el plan Pro.' },
    ],
    links: [
      { label: 'Ir a Dominio propio', route: 'store-domain' },
      { label: 'Ir al diseño de la tienda', route: 'store-design' },
    ],
  },
];
