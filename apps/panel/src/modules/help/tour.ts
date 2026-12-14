import type { VisibleNavItem } from '@/composables/useNav';

/** Un paso del recorrido guiado. `target` es el valor de `data-tour` del elemento a resaltar (sin él, tarjeta centrada). */
export interface TourStep {
  id: string;
  title: string;
  body: string;
  target?: string;
  /** La función no está en el plan: se muestra con candado. */
  locked?: boolean;
  /** En el celular la opción no está en la barra inferior sino en "Más". */
  inMore?: boolean;
}

/** Qué explica el recorrido de cada opción del menú (por `NavItem.id`). Lenguaje de tendero, sin tecnicismos. */
export const TOUR_TEXTS: Record<string, { title: string; body: string }> = {
  dashboard: {
    title: 'Inicio',
    body: 'Tu resumen del día: cuánto has vendido, los pedidos que esperan respuesta y lo que necesita tu atención.',
  },
  orders: {
    title: 'Pedidos',
    body: 'Aquí llegan los pedidos de tu tienda en línea y de WhatsApp. También puedes crear un pedido a mano o una cotización y enviarla por WhatsApp o correo.',
  },
  pos: {
    title: 'Punto de venta',
    body: 'Tu caja para vender en el mostrador, incluso sin internet. Abres el turno con la base, vendes y al final cuentas la plata para cerrar la caja.',
  },
  chat: {
    title: 'Chat',
    body: 'Todas las conversaciones de WhatsApp en un solo lugar: respondes a tus clientes desde aquí, sin pasar el celular de mano en mano.',
  },
  assistant: {
    title: 'Asistente',
    body: 'El bot que responde solo en WhatsApp: horarios, precios, domicilios y preguntas frecuentes. Lo puedes probar antes de activarlo.',
  },
  customers: {
    title: 'Clientes',
    body: 'La lista de tus clientes con sus datos y sus pedidos, y si aceptaron recibir tus promociones.',
  },
  products: {
    title: 'Productos',
    body: 'Tu catálogo: nombre, precio, fotos y variantes como talla o color. Si tienes muchos, súbelos de una vez con un archivo de Excel.',
  },
  inventory: {
    title: 'Inventario',
    body: 'Cuántas unidades tienes de cada producto en cada sede, la mercancía que entra, los ajustes y alertas cuando algo se está acabando.',
  },
  store: {
    title: 'Tienda',
    body: 'Tu tienda en línea: cambia colores, logo y secciones, y comparte el enlace para que tus clientes te compren.',
  },
  campaigns: {
    title: 'Campañas',
    body: 'Envía promociones por WhatsApp a grupos de clientes que aceptaron recibirlas.',
  },
  einvoicing: {
    title: 'Facturación',
    body: 'Facturas electrónicas para la DIAN, notas crédito y la numeración autorizada de tu negocio.',
  },
  accounting: {
    title: 'Contabilidad',
    body: 'Tus ventas, compras y gastos se registran solos en la contabilidad. Aquí ves cuánto ganas; tu contador puede ver el detalle con los códigos del PUC.',
  },
  taxes: {
    title: 'Impuestos',
    body: 'Cuánto IVA, retención o ICA te toca pagar y cuándo vence, calculado con tus ventas y compras.',
  },
  purchases: {
    title: 'Compras y gastos',
    body: 'Lo que le compras a tus proveedores, los gastos del negocio (arriendo, servicios) y lo que todavía les debes.',
  },
  'purchases-petty-cash': {
    title: 'Caja menor',
    body: 'Registra los gastos pequeños que pagas con la plata de la caja menor, con la foto del recibo.',
  },
  reports: {
    title: 'Reportes',
    body: 'Cuánto vendiste, qué productos se venden más y cuánto ganas, por fechas y por sede.',
  },
  ai: {
    title: 'IA',
    body: 'Herramientas con inteligencia artificial que te ahorran trabajo. Cada uso gasta créditos; aquí ves cuántos te quedan.',
  },
  settings: {
    title: 'Configuración',
    body: 'Los datos de tu negocio y los fiscales (NIT, régimen), tus sedes, zonas de entrega, formas de pago, WhatsApp, tu equipo de trabajo y tu plan.',
  },
  'fiscal-data': {
    title: 'Datos fiscales',
    body: 'El NIT, el régimen y los datos de cada sede. Facturación, contabilidad e impuestos los leen de aquí.',
  },
};

/** Opciones que el recorrido no muestra (perfil va en el menú del usuario; plataforma es solo para VendeYa). */
const SKIPPED_NAV = new Set(['profile', 'platform', 'help']);

/**
 * Arma los pasos del recorrido con lo que el usuario realmente ve en su menú: ya viene filtrado por rol, y las
 * funciones que no están en el plan salen con candado. En el celular, lo que no está en la barra inferior se señala
 * en el botón "Más".
 */
export function buildTourSteps(items: VisibleNavItem[], opts: { mobile: boolean; mobilePrimaryIds: string[]; firstName?: string }): TourStep[] {
  const name = opts.firstName?.trim();
  const steps: TourStep[] = [
    {
      id: 'intro',
      title: name ? `¡Hola, ${name}! Bienvenido a VendeYa` : '¡Bienvenido a VendeYa!',
      body: 'Te mostramos en un par de minutos dónde está cada cosa de tu panel. Puedes saltarlo y verlo cuando quieras desde Ayuda.',
    },
  ];
  for (const item of items) {
    if (SKIPPED_NAV.has(item.id) || item.hideInSidebar) continue;
    const text = TOUR_TEXTS[item.id];
    if (!text) continue;
    const inMore = opts.mobile && !opts.mobilePrimaryIds.includes(item.id);
    steps.push({ id: item.id, title: text.title, body: text.body, target: inMore ? 'nav-more' : `nav-${item.id}`, locked: item.locked, inMore });
  }
  steps.push(
    {
      id: 'help',
      title: '¿Tienes dudas? Aquí está la ayuda',
      body: 'Guías paso a paso de cada parte del panel, con ejemplos y preguntas frecuentes. Desde Ayuda también puedes repetir este recorrido.',
      target: 'help-button',
    },
    {
      id: 'end',
      title: '¡Listo! Ya conoces tu panel',
      body: 'Empieza por lo que más necesites. Si te pierdes, toca el botón de ayuda (?) arriba a la derecha.',
    },
  );
  return steps;
}

/** Dónde poner la tarjeta del paso respecto al elemento resaltado. */
export type Placement = 'right' | 'below' | 'above' | 'center';

export interface Rect {
  top: number;
  left: number;
  width: number;
  height: number;
}

/**
 * Elige la posición de la tarjeta: a la derecha si el elemento está en la barra lateral (escritorio), y si no, debajo o
 * encima según dónde haya más espacio (en el celular la barra inferior deja la tarjeta encima).
 */
export function placeCard(rect: Rect | null, viewport: { width: number; height: number }, card: { width: number; height: number }): { placement: Placement; top: number; left: number } {
  const margin = 12;
  if (!rect) {
    return { placement: 'center', top: Math.max(margin, (viewport.height - card.height) / 2), left: Math.max(margin, (viewport.width - card.width) / 2) };
  }
  const clampLeft = (x: number) => Math.min(Math.max(margin, x), Math.max(margin, viewport.width - card.width - margin));
  const clampTop = (y: number) => Math.min(Math.max(margin, y), Math.max(margin, viewport.height - card.height - margin));
  const spaceRight = viewport.width - (rect.left + rect.width);
  if (viewport.width >= 768 && rect.left < 300 && spaceRight >= card.width + margin * 2) {
    return { placement: 'right', top: clampTop(rect.top + rect.height / 2 - card.height / 2), left: rect.left + rect.width + margin };
  }
  const spaceBelow = viewport.height - (rect.top + rect.height);
  if (spaceBelow >= card.height + margin * 2 || spaceBelow >= rect.top) {
    return { placement: 'below', top: clampTop(rect.top + rect.height + margin), left: clampLeft(rect.left + rect.width / 2 - card.width / 2) };
  }
  return { placement: 'above', top: clampTop(rect.top - card.height - margin), left: clampLeft(rect.left + rect.width / 2 - card.width / 2) };
}

/** Respaldo local si el servidor no responde: evita volver a ofrecer el recorrido en este equipo. */
export const tourLocalKey = (userId: string) => `vy-tour-${userId}`;
