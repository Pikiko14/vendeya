/**
 * Ejemplos para entrenar el clasificador de intenciones (NLP.js, sin IA generativa, costo $0).
 * Español de Colombia, como escriben los clientes por WhatsApp. Agregar frases reales aquí mejora
 * la comprensión: no hace falta escribir reglas nuevas.
 */
export const INTENT_CORPUS: Record<string, string[]> = {
  GREETING: [
    'hola', 'buenas', 'buenos días', 'buenas tardes', 'buenas noches', 'hola buen día', 'qué más pues', 'quiubo',
    'hola cómo están', 'holi', 'saludos', 'hola vecino', 'buenas buenas', 'hola, buenas tardes', 'epa', 'aló',
    'qué tal', 'cómo estás', 'cómo vas', 'todo bien', 'bien y tú', 'qué cuentas', 'qué hubo', 'cómo les va',
  ],
  CATALOG: [
    'qué venden', 'qué tienen', 'muéstrame el catálogo', 'quiero ver los productos', 'qué productos manejan',
    'me pasas el menú', 'mándame la carta', 'qué hay para comer', 'qué ofrecen', 'lista de precios',
    'quiero ver todo lo que tienen', 'qué cosas venden', 'tienes catálogo', 'enséñame qué hay', 'qué me recomiendas',
    'qué tienen de nuevo', 'qué hay en promoción', 'tienen ofertas', 'qué está en descuento',
  ],
  PRICE: [
    'cuánto vale', 'cuánto cuesta', 'a cómo está', 'qué precio tiene', 'cuánto sale', 'en cuánto me lo dejas',
    'precio de la camiseta', 'cuánto valen los tenis', 'a cómo el kilo', 'qué valor tiene', 'me regalas el precio',
    'cuánto es', 'está muy caro', 'tienes algo más barato', 'cuál es el precio', 'precio por favor',
  ],
  AVAILABILITY: [
    'tienen arroz', 'hay pan', 'les queda talla m', 'todavía hay', 'está disponible', 'manejan esa marca',
    'tienen en color negro', 'venden aguacate', 'hay existencias', 'tienen de la grande', 'les llegó',
    'cuándo les llega', 'tienen surtido', 'hay en otra talla',
  ],
  ORDER: [
    'quiero 2 camisetas', 'me regalas una gaseosa', 'mándame 3 pacas de arroz', 'necesito un domicilio de pan',
    'quiero pedir', 'quiero hacer un pedido', 'me vendes unos tenis', 'apártame uno', 'lo quiero', 'me lo llevo',
    'dame dos', 'quiero comprar', 'regálame una bandeja paisa', 'quiero encargar una torta', 'me separas dos',
    'agrégame un jugo', 'ponme otra', 'para llevar dos empanadas', 'sí lo quiero', 'me interesa',
  ],
  CART: [
    'ver mi carrito', 'qué llevo', 'cuánto llevo', 'muéstrame el pedido', 'qué tengo en el carrito',
    'cuánto va el total', 'revisar mi pedido', 'cómo va mi cuenta',
  ],
  CHECKOUT: [
    'eso es todo', 'sería todo', 'listo, ya', 'nada más', 'finalizar pedido', 'confirmar pedido', 'cerrar el pedido',
    'ya terminé', 'quiero pagar', 'listo eso sería', 'ya está, cóbrame', 'con eso es suficiente', 'termina el pedido',
  ],
  ORDER_STATUS: [
    'cómo va mi pedido', 'dónde va mi domicilio', 'ya salió mi pedido', 'cuándo llega', 'mi pedido no ha llegado',
    'estado de mi orden', 'ya despacharon', 'cuánto se demora', 'ya viene el domiciliario', 'rastrear mi pedido',
    'a qué horas llega', 'ya está listo mi pedido',
  ],
  REPEAT_ORDER: [
    'lo mismo de la vez pasada', 'repetir el último pedido', 'lo de siempre', 'mándame lo mismo', 'el mismo pedido de ayer',
    'otra vez lo mismo', 'quiero pedir lo mismo de la semana pasada',
  ],
  HOURS: [
    'a qué hora abren', 'hasta qué hora atienden', 'están abiertos', 'abren los domingos', 'trabajan festivos',
    'cuál es el horario', 'a qué horas cierran', 'atienden hoy', 'ya abrieron', 'mañana abren',
  ],
  LOCATION: [
    'dónde quedan', 'cuál es la dirección', 'dónde están ubicados', 'cómo llego', 'tienen tienda física',
    'en qué barrio están', 'me pasas la ubicación', 'puedo ir a recoger', 'dónde los encuentro', 'tienen sede en el norte',
  ],
  DELIVERY: [
    'hacen domicilios', 'cuánto vale el domicilio', 'llegan a suba', 'envían a otras ciudades', 'cuánto cobran de envío',
    'hasta dónde llegan', 'el domicilio es gratis', 'cuánto se demora el envío', 'mandan a chapinero', 'tienen envío',
    'despachan hoy', 'hacen entregas los domingos',
  ],
  PAYMENT: [
    'cómo puedo pagar', 'reciben nequi', 'aceptan tarjeta', 'puedo pagar contraentrega', 'tienen daviplata',
    'medios de pago', 'pago en efectivo', 'me pasas la llave', 'cómo les transfiero', 'aceptan bre b', 'puedo pagar con pse',
    'a qué cuenta consigno',
  ],
  HUMAN: [
    'quiero hablar con un asesor', 'me comunicas con una persona', 'necesito hablar con alguien', 'pásame con el dueño',
    'eres un robot', 'quiero atención humana', 'llámenme por favor', 'un asesor por favor', 'hablar con una persona real',
  ],
  COMPLAINT: [
    'el pedido llegó mal', 'llegó roto', 'me cobraron de más', 'pésimo servicio', 'no me ha llegado nada', 'quiero poner una queja',
    'me llegó incompleto', 'quiero que me devuelvan la plata', 'llegó frío', 'esto es una estafa', 'el producto salió malo',
    'nunca llegó el domicilio',
  ],
  THANKS: ['gracias', 'muchas gracias', 'mil gracias', 'listo gracias', 'gracias vecino', 'muy amable', 'qué buena atención', 'perfecto gracias'],
  CANCEL: [
    'cancelar', 'ya no lo quiero', 'cancela el pedido', 'olvídalo', 'mejor no', 'borra el carrito', 'quiero anular el pedido',
    'me arrepentí', 'déjalo así',
  ],
  PHOTO: [
    'muéstrame una foto', 'tienes fotos', 'mándame una imagen', 'cómo se ve', 'quiero verlo', 'me envías la foto',
    'foto de la diadema', 'puedo ver cómo es', 'tienes imágenes del producto', 'enséñamelo', 'muéstramelo',
  ],
};
