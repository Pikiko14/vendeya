/**
 * Comprensión por reglas (sin IA generativa) para español colombiano:
 * normalización, corrección de errores comunes, números en letras y detección de intención.
 */

export type Intent =
  | 'GREETING'
  | 'MENU'
  | 'CATALOG'
  | 'ORDER'
  | 'PRICE'
  | 'AVAILABILITY'
  | 'CART'
  | 'CHECKOUT'
  | 'ORDER_STATUS'
  | 'REPEAT_ORDER'
  | 'HOURS'
  | 'LOCATION'
  | 'DELIVERY'
  | 'PAYMENT'
  | 'HUMAN'
  | 'COMPLAINT'
  | 'THANKS'
  | 'CANCEL'
  | 'YES'
  | 'NO'
  | 'UNKNOWN';

/** Errores de escritura y abreviaturas frecuentes en chats colombianos. */
const TYPOS: Record<string, string> = {
  q: 'que',
  k: 'que',
  ke: 'que',
  xq: 'porque',
  pq: 'porque',
  tb: 'tambien',
  tmb: 'tambien',
  kiero: 'quiero',
  qiero: 'quiero',
  quero: 'quiero',
  qero: 'quiero',
  kuanto: 'cuanto',
  cuanto: 'cuanto',
  quanto: 'cuanto',
  cuantp: 'cuanto',
  bale: 'vale',
  balen: 'valen',
  tienes: 'tienen',
  tiene: 'tienen',
  tinen: 'tienen',
  tieen: 'tienen',
  aki: 'aqui',
  dnd: 'donde',
  dond: 'donde',
  domisilio: 'domicilio',
  domicilo: 'domicilio',
  domicili: 'domicilio',
  domi: 'domicilio',
  domis: 'domicilio',
  pedio: 'pedido',
  pedid: 'pedido',
  pedidp: 'pedido',
  porfa: 'por favor',
  xfa: 'por favor',
  xfavor: 'por favor',
  plis: 'por favor',
  pls: 'por favor',
  grasias: 'gracias',
  grax: 'gracias',
  gracia: 'gracias',
  hola: 'hola',
  ola: 'hola',
  holaa: 'hola',
  holi: 'hola',
  bns: 'buenas',
  buenass: 'buenas',
  wenas: 'buenas',
  camisetaa: 'camiseta',
  camisata: 'camiseta',
  camiseta: 'camiseta',
  camisetas: 'camisetas',
  cerbeza: 'cerveza',
  cerbezas: 'cervezas',
  serveza: 'cerveza',
  servezas: 'cervezas',
  gaseosaa: 'gaseosa',
  gasiosa: 'gaseosa',
  gaseoza: 'gaseosa',
  arros: 'arroz',
  aseite: 'aceite',
  azucar: 'azucar',
  asucar: 'azucar',
  kafe: 'cafe',
  bandeja: 'bandeja',
  empanadaz: 'empanadas',
  imanadas: 'empanadas',
  hrs: 'horas',
  hra: 'hora',
  orario: 'horario',
  horarios: 'horario',
  ubicacion: 'ubicacion',
  direccion: 'direccion',
  dirreccion: 'direccion',
  nekui: 'nequi',
  nequy: 'nequi',
  daviplta: 'daviplata',
  efectivo: 'efectivo',
  m: 'm',
  s: 's',
  l: 'l',
  xl: 'xl',
};

const NUMBER_WORDS: Record<string, number> = {
  un: 1,
  una: 1,
  uno: 1,
  dos: 2,
  tres: 3,
  cuatro: 4,
  cinco: 5,
  seis: 6,
  siete: 7,
  ocho: 8,
  nueve: 9,
  diez: 10,
  once: 11,
  doce: 12,
  quince: 15,
  veinte: 20,
  treinta: 30,
  cuarenta: 40,
  cincuenta: 50,
  cien: 100,
  docena: 12,
  par: 2,
};

export function normalize(raw: string): string {
  let t = raw
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[¿?¡!.,;:()"'*_~]/g, ' ')
    .replace(/(\d)\s*x\s*(\d)/g, '$1x$2')
    .replace(/([a-z])\1{2,}/g, '$1$1') // "holaaaa" → "holaa"
    .replace(/\s+/g, ' ')
    .trim();
  t = t
    .split(' ')
    .map((w) => TYPOS[w] ?? w)
    .join(' ');
  // "media docena" → 6, "una docena" → 12, "un par de" → 2
  t = t.replace(/\bmedia docena( de)?\b/g, '6').replace(/\b(una|1) docena( de)?\b/g, '12').replace(/\bun par de\b/g, '2');
  t = t
    .split(' ')
    .map((w) => (NUMBER_WORDS[w] !== undefined ? String(NUMBER_WORDS[w]) : w))
    .join(' ');
  return t.replace(/\s+/g, ' ').trim();
}

const has = (t: string, patterns: RegExp[]) => patterns.some((p) => p.test(t));

const P = {
  complaint: [/\b(queja|reclamo|reclamar|pesimo|horrible|estafa|robo|llego (mal|danad|roto|frio)|no (me )?(ha )?llegado|nunca llego|demorad|mal servicio|devolver mi plata|devolucion|me cobraron mal|incompleto)/],
  human: [/\b(asesor|asesora|humano|persona real|una persona|hablar con (alguien|una persona|un asesor|el dueno|la duena)|agente|operador|que me llamen|atencion al cliente|me puede(s)? atender)/],
  status: [/\b(mi pedido|estado (de|del) (mi )?pedido|como va (mi )?(pedido|orden)|donde (va|esta) (mi )?(pedido|domicilio|orden)|ya (salio|despacharon|enviaron)|cuando llega|rastrear|seguimiento)/],
  repeat: [/\b(lo mismo (de|que) (la )?(vez|semana|ultima)|repetir (el )?(ultimo )?pedido|lo de siempre|otra vez lo mismo|el mismo pedido|pedir lo mismo)/],
  hours: [/\b(horario|a que hora|hasta que hora|abren|cierran|abiertos|atienden (hoy|el|los|en)|estan abiertos|trabajan (hoy|el|los)|domingos|festivos?)\b/],
  location: [/\b(donde (quedan|estan|queda|es|los encuentro|se ubican)|direccion|ubicacion|ubicados|como llego|sede|local fisico|tienda fisica|punto de venta)\b/],
  delivery: [/\b(domicilio|domicilios|envio|envios|envian|despachan|llevan|mandan a|hacen entregas|entrega a|cuanto (vale|cuesta|cobran) (el )?(domicilio|envio)|cobertura|llegan (a|hasta))\b/],
  payment: [/\b(medios? de pago|formas? de pago|como (pago|les pago|puedo pagar)|aceptan|reciben|nequi|daviplata|bre ?b|transferencia|tarjeta|efectivo|contraentrega|contra entrega|pse|llave)\b/],
  price: [/\b(cuanto (vale|valen|cuesta|cuestan|sale|salen|es)|precio|precios|a como (esta|estan|es|son|sale)|que precio|valor de|en cuanto)\b/],
  availability: [/\b(tienen|hay|venden|manejan|les queda|les quedan|todavia hay|disponible|existencia|consigo)\b/],
  order: [/\b(quiero|quisiera|me (regalas|regala|regalan|vende|vendes|venden|manda|mandas|envia|envias|da|das|separa|separas)|regalame|regaleme|mandame|enviame|dame|deme|necesito|pedir|ordenar|encargar|comprar|apartar|separar|me (antoje|provoca)|para llevar|agregame|agregalo|agregala|agregar|agrega|anadir|anade|pon(me)?)\b/],
  catalog: [/\b(catalogo|que (venden|tienen|manejan|hay)|productos|menu|carta|lista de precios|ver todo|que ofrecen|muestrame)\b/],
  cart: [/\b(carrito|mi carrito|ver (mi )?(carrito|pedido actual)|que llevo|cuanto (llevo|va) (el total)?)\b/],
  checkout: [/\b(finalizar|terminar (el )?pedido|confirmar (el )?pedido|eso es todo|seria todo|seria todo|listo eso|nada mas|ya (es )?todo|pagar ya|cerrar (el )?pedido)\b/],
  cancel: [/\b(cancelar|cancela|ya no (lo )?quiero|olvidalo|borra(r)? (el )?carrito|vaciar)\b/],
  thanks: [/^(gracias|muchas gracias|mil gracias|listo gracias|ok gracias|dale gracias|bueno gracias|perfecto gracias)( .*)?$/],
  greeting: [
    /^(hola|buenas|buenos dias|buenas tardes|buenas noches|buen dia|hey|saludos|que mas|q mas|quiubo|epa|alo)( .{0,25})?$/,
    // Charla corta: "que tal", "como estas", "todo bien?" (no es una búsqueda de productos).
    /^(y )?(tu |usted |ustedes )?(que tal|como esta(s|n)?|como (vas|va|te va|les va|anda(s|n)?)|todo bien|que cuenta(s|n)?|que hubo|que hay de nuevo|bien y (tu|usted|ustedes))( .{0,15})?$/,
  ],
  menu: [/^(menu|inicio|empezar|comenzar|opciones|volver|0)$/],
  yes: [/^(si|sii|claro|dale|de una|ok|okay|listo|confirmo|confirmar|correcto|perfecto|va|hagale|bueno|asi es|exacto|sip)( .{0,15})?$/],
  no: [/^(no|nop|nel|para nada|todavia no|aun no|mejor no)( .{0,15})?$/],
};

/** Detección de intención por reglas (orden de prioridad deliberado). */
export function detectIntent(text: string): Intent {
  const t = normalize(text);
  if (!t) return 'UNKNOWN';
  if (has(t, P.complaint)) return 'COMPLAINT';
  if (has(t, P.human)) return 'HUMAN';
  if (has(t, P.repeat)) return 'REPEAT_ORDER';
  if (has(t, P.status) && !has(t, P.order)) return 'ORDER_STATUS';
  if (has(t, P.menu)) return 'MENU';
  if (has(t, P.cancel)) return 'CANCEL';
  if (has(t, P.thanks)) return 'THANKS';
  if (has(t, P.checkout)) return 'CHECKOUT';
  // "agrega al carrito la diadema" es un pedido; "ver mi carrito" es el carrito.
  if (has(t, P.cart) && !has(t, P.order)) return 'CART';
  if (has(t, P.yes)) return 'YES';
  if (has(t, P.no)) return 'NO';
  if (has(t, P.greeting)) return 'GREETING';
  if (has(t, P.hours)) return 'HOURS';
  if (has(t, P.payment) && !has(t, P.order)) return 'PAYMENT';
  // "¿cuánto vale el domicilio?" es entrega; "¿cuánto vale la camiseta?" es precio.
  if (has(t, P.delivery) && !/\d/.test(t)) return 'DELIVERY';
  if (has(t, P.location)) return 'LOCATION';
  if (has(t, P.catalog) && !/\d/.test(t)) return 'CATALOG';
  if (has(t, P.price)) return 'PRICE';
  if (has(t, P.order) || /^\d+\s+[a-z]/.test(t)) return 'ORDER';
  if (has(t, P.availability)) return 'AVAILABILITY';
  if (has(t, P.catalog)) return 'CATALOG';
  return 'UNKNOWN';
}

/** Palabras que no describen el producto (se quitan antes de buscar). */
const FILLER = new Set(
  'quiero quisiera me regalas regala regalan regalame regaleme vende vendes venden manda mandas mandame envia envias enviame da das dame deme necesito pedir ordenar encargar comprar apartar separar separa separas agregame agrega anade pon ponme por favor tienen hay venden manejan cuanto vale valen cuesta cuestan sale salen precio precios a como esta estan es son que de del la el los las un una unos unas y con para mi me te le lo porfa hola buenas buenos dias tardes noches tambien mas otra otro otros otras talla tallas color colores en tamano sabor presentacion ahi aqui al si no bien ok gracias favor llevar quisieramos pido'.split(
    ' ',
  ),
);

export type ItemChunk = { qty: number | null; words: string };

/**
 * Divide un pedido en ítems: "2 camisetas negras talla m y 1 jean" →
 * [{qty:2, words:'camisetas negras talla m'}, {qty:1, words:'jean'}].
 */
export function splitItems(text: string): ItemChunk[] {
  const t = normalize(text);
  const parts = t
    .split(/\s*(?:,|\by\b|\btambien\b|\bademas\b|\bmas\b(?= \d))\s*/)
    .map((p) => p.trim())
    .filter(Boolean);
  const out: ItemChunk[] = [];
  for (const p of parts) {
    // Los números después de "talla" son atributos, no cantidades ("jean talla 8").
    const sizeless = p.replace(/\btalla\s+(\d{1,3})\b/g, 'talla_$1');
    const m = /(?:^|\s)(\d{1,4})(?:\s|$)/.exec(sizeless);
    const qty = m ? Number(m[1]) : null;
    const words = sizeless
      .replace(/(?:^|\s)\d{1,4}(?=\s|$)/g, ' ')
      .split(' ')
      .filter((w) => w && !FILLER.has(w))
      .join(' ')
      .replace(/talla_(\d+)/g, 'talla $1')
      .trim();
    if (words) out.push({ qty, words });
    else if (qty !== null && out.length === 0) out.push({ qty, words: '' });
  }
  return out;
}

/** Forma base de una palabra para comparar valores de variantes (negra/negro/negras → negr). */
export function stem(w: string) {
  return normalize(w)
    .replace(/(es|s)$/, '')
    .replace(/[ao]$/, '');
}

/** Coincidencia de atributos de variante con los valores reales del comercio presentes en el texto. */
export function matchAttributes(words: string, attributes: Array<{ name: string; values: string[] }>) {
  const tokens = normalize(words).split(' ');
  const stems = tokens.map(stem);
  const chosen: Record<string, string> = {};
  for (const a of attributes) {
    const isSize = /talla|tama|size/i.test(a.name);
    for (const v of a.values) {
      const nv = normalize(v);
      const hit = isSize
        ? tokens.includes(nv) || new RegExp(`talla ${nv}\\b`).test(normalize(words))
        : nv.includes(' ')
          ? normalize(words).includes(nv)
          : stems.includes(stem(nv));
      if (hit) {
        chosen[a.name] = v;
        break;
      }
    }
  }
  return chosen;
}

/** Palabras del producto sin valores de atributos (para la búsqueda). */
export function stripAttributeWords(words: string, attributes: Array<{ name: string; values: string[] }>) {
  const values = new Set(attributes.flatMap((a) => a.values.map((v) => stem(v))));
  return normalize(words)
    .split(' ')
    .filter((w) => !values.has(stem(w)) && !['talla', 'color', 'tamano', 'sabor'].includes(w))
    .join(' ');
}

function lev(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 3;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)] as number[]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length]![b.length]!;
}

/**
 * ¿El texto del cliente nombra de verdad este producto? Al menos una palabra (3+ letras, que no sea de
 * relleno) debe coincidir con una palabra del producto: igual, misma raíz (negra/negro), prefijo de 4+
 * letras (camis → camiseta) o un error de tipeo pequeño (camisata → camiseta). Evita que palabras sueltas
 * como "usas" se confundan con "USB".
 */
export function namesProduct(text: string, productText: string): boolean {
  const q = normalize(text).split(' ').filter((w) => w.length >= 3 && !FILLER.has(w) && !/^\d+$/.test(w));
  const p = normalize(productText).split(' ').filter((w) => w.length >= 3);
  return q.some((a) =>
    p.some((b) => {
      if (a === b || stem(a) === stem(b)) return true;
      if (a.length >= 4 && b.length >= 4 && (b.startsWith(a) || a.startsWith(b))) return true;
      if (a.length >= 5 && b.length >= 5) return lev(a, b) <= (Math.min(a.length, b.length) >= 8 ? 2 : 1);
      return false;
    }),
  );
}
