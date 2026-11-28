import { Prisma, type PrismaClient } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { CryptoService } from '../src/common/crypto.service';

const CUSTOMERS: Record<string, Array<{ name: string; phone: string; neighborhood: string; tags: string[]; marketing: boolean; visitDays?: number[]; wholesale?: boolean }>> = {
  'moda-andina': [
    { name: 'Camila Rojas', phone: '573001234501', neighborhood: 'Chapinero', tags: ['vip'], marketing: true },
    { name: 'Daniela Herrera', phone: '573001234502', neighborhood: 'Usaquén', tags: ['frecuente'], marketing: true },
    { name: 'Sebastián Torres', phone: '573001234503', neighborhood: 'Cedritos', tags: [], marketing: false },
    { name: 'Mariana López', phone: '573001234504', neighborhood: 'Teusaquillo', tags: ['vip'], marketing: true },
  ],
  'sabor-paisa': [
    { name: 'Santiago Gómez', phone: '573101234501', neighborhood: 'Laureles', tags: ['almuerzo'], marketing: true },
    { name: 'Isabella Restrepo', phone: '573101234502', neighborhood: 'Estadio', tags: [], marketing: false },
    { name: 'Tomás Zapata', phone: '573101234503', neighborhood: 'Belén', tags: ['frecuente'], marketing: true },
  ],
  'el-surtidor': [
    { name: 'Tienda Doña Rosa', phone: '573151234501', neighborhood: 'El Lido', tags: ['tendero'], marketing: true, visitDays: [1, 4], wholesale: true },
    { name: 'Minimercado La 39', phone: '573151234502', neighborhood: 'Tequendama', tags: ['tendero', 'vip'], marketing: true, visitDays: [2, 5], wholesale: true },
    { name: 'Granero El Paisa', phone: '573151234503', neighborhood: 'San Fernando', tags: ['tendero'], marketing: true, visitDays: [3, 6], wholesale: true },
    { name: 'Autoservicio Pance', phone: '573151234504', neighborhood: 'Pance', tags: ['tendero'], marketing: false, visitDays: [1, 3, 5], wholesale: true },
    { name: 'Cafetería Granada', phone: '573151234505', neighborhood: 'Granada', tags: ['horeca'], marketing: true, visitDays: [2, 4] },
  ],
};

const CONSENT_ORDER = 'Autorizo el tratamiento de mis datos personales (nombre, celular y dirección) para gestionar mi pedido, conforme a la política de tratamiento de datos del comercio (Ley 1581 de 2012).';
const CONSENT_MKT = 'Acepto recibir ofertas y novedades del comercio por WhatsApp. Puedo darme de baja escribiendo SALIR.';

/** Clientes, pedidos (con kardex consistente), conversaciones, canales y plantillas demo. */
export async function seedCommerce(sys: PrismaClient, merchantId: string, slug: string, locationIds: string[], ownerId: string) {
  const crypto = new CryptoService();
  const loc = locationIds[0];
  const wholesale = await sys.priceList.findFirst({ where: { merchantId, code: 'WHOLESALE' } });
  const customers = [];
  for (const c of CUSTOMERS[slug] ?? []) {
    const cust = await sys.customer.create({
      data: {
        merchantId,
        name: c.name,
        phone: c.phone,
        neighborhood: c.neighborhood,
        tags: c.tags,
        visitDays: c.visitDays ?? [],
        priceListId: c.wholesale ? wholesale?.id : null,
        creditLimit: c.wholesale ? 2_000_000 : 0,
        addresses: [{ address: 'Calle 10 # 20-30', neighborhood: c.neighborhood }],
        locationId: loc,
      },
    });
    await sys.consent.create({ data: { merchantId, customerId: cust.id, type: 'ORDER_DATA', granted: true, source: 'CATALOG', text: CONSENT_ORDER } });
    if (c.marketing) await sys.consent.create({ data: { merchantId, customerId: cust.id, type: 'MARKETING', granted: true, source: 'WHATSAPP', text: CONSENT_MKT } });
    customers.push(cust);
  }

  // Pedidos históricos (entregados) de los últimos 14 días + uno pendiente con reserva.
  const variants = await sys.variant.findMany({ where: { merchantId, deletedAt: null }, include: { product: true, stockLevels: { where: { locationId: loc } } }, take: 12 });
  const counter = await sys.merchantCounter.findUniqueOrThrow({ where: { merchantId } });
  let seq = counter.orderSeq;
  const channels = ['CATALOG', 'WHATSAPP', 'COUNTER', 'PRESALE'];
  for (let day = 13; day >= 0; day--) {
    const n = slug === 'el-surtidor' ? 3 : 2;
    for (let k = 0; k < n; k++) {
      const v = variants[(day * 3 + k) % variants.length];
      const level = v.stockLevels[0];
      const qty = slug === 'el-surtidor' ? 6 + ((day + k) % 5) * 6 : 1 + ((day + k) % 2);
      if (!level || level.onHand - level.reserved < qty) continue;
      const createdAt = new Date(Date.now() - day * 86_400_000 - (k + 1) * 3_600_000);
      const customer = customers[(day + k) % Math.max(customers.length, 1)];
      const total = v.price * qty;
      const cost = Number(level.avgCost) * qty;
      seq += 1;
      const order = await sys.order.create({
        data: {
          merchantId,
          number: seq,
          publicToken: randomBytes(18).toString('base64url'),
          channel: channels[(day + k) % (slug === 'el-surtidor' ? 4 : 3)],
          status: day === 0 && k === 0 ? 'CONFIRMED' : 'DELIVERED',
          customerId: customer?.id,
          locationId: loc,
          sellerId: ownerId,
          deliveryType: k % 2 ? 'DELIVERY' : 'PICKUP',
          subtotal: total,
          total,
          paidTotal: total,
          paymentStatus: 'PAID',
          paymentMethod: 'NEQUI',
          confirmedAt: createdAt,
          createdAt,
          items: {
            create: [{ merchantId, variantId: v.id, productName: v.product.name, variantTitle: v.title, quantity: qty, baseQuantity: qty, unitPrice: v.price, taxRate: v.product.taxRate, total, costAtSale: new Prisma.Decimal(cost.toFixed(2)) }],
          },
          history: { create: [{ merchantId, toStatus: 'PENDING', createdAt }, { merchantId, fromStatus: 'PENDING', toStatus: 'CONFIRMED', userId: ownerId, createdAt }] },
          payments: { create: [{ merchantId, method: 'NEQUI', amount: total, status: 'CONFIRMED', confirmedById: ownerId, confirmedAt: createdAt }] },
        },
      });
      const updated = await sys.stockLevel.update({ where: { id: level.id }, data: { onHand: { decrement: qty }, version: { increment: 1 } } });
      level.onHand = updated.onHand;
      await sys.inventoryMovement.create({
        data: { merchantId, variantId: v.id, locationId: loc, type: 'SALE', quantity: -qty, balanceAfter: updated.onHand, unitCost: level.avgCost, referenceType: 'Order', referenceId: order.id, userId: ownerId, createdAt },
      });
      if (customer) await sys.customer.update({ where: { id: customer.id }, data: { ordersCount: { increment: 1 }, totalSpent: { increment: total }, lastOrderAt: createdAt } });
      // Resumen diario para los reportes (el job nocturno lo recalcula).
      const date = new Date(createdAt.getTime() - 5 * 3600_000).toISOString().slice(0, 10);
      for (const [dimension, key, label] of [['TOTAL', 'ALL', null], ['CHANNEL', order.channel, order.channel], ['LOCATION', loc, null], ['PRODUCT', v.productId, v.product.name], ['SELLER', ownerId, null]] as const) {
        await sys.dailyStats.upsert({
          where: { merchantId_date_dimension_key: { merchantId, date, dimension, key } },
          create: { merchantId, date, dimension, key, label, orders: 1, revenue: total, cost: Math.round(cost), units: qty },
          update: { orders: { increment: dimension === 'PRODUCT' ? 0 : 1 }, revenue: { increment: total }, cost: { increment: Math.round(cost) }, units: { increment: qty } },
        });
      }
    }
  }
  // Pedido pendiente del catálogo con reserva activa.
  const pv = variants[0];
  const pl = pv?.stockLevels[0];
  if (pv && pl && customers[0] && pl.onHand - pl.reserved >= 1) {
    seq += 1;
    const order = await sys.order.create({
      data: {
        merchantId,
        number: seq,
        publicToken: randomBytes(18).toString('base64url'),
        channel: 'CATALOG',
        status: 'PENDING',
        customerId: customers[0].id,
        locationId: loc,
        deliveryType: 'DELIVERY',
        address: 'Calle 10 # 20-30',
        neighborhood: customers[0].neighborhood,
        subtotal: pv.price,
        total: pv.price,
        paymentMethod: 'NEQUI',
        reservationExpiresAt: new Date(Date.now() + 6 * 3600_000),
        items: { create: [{ merchantId, variantId: pv.id, productName: pv.product.name, variantTitle: pv.title, quantity: 1, baseQuantity: 1, unitPrice: pv.price, taxRate: pv.product.taxRate, total: pv.price, costAtSale: pl.avgCost }] },
        history: { create: [{ merchantId, toStatus: 'PENDING' }] },
      },
    });
    await sys.stockLevel.update({ where: { id: pl.id }, data: { reserved: { increment: 1 } } });
    await sys.reservation.create({ data: { merchantId, orderId: order.id, variantId: pv.id, locationId: loc, quantity: 1, expiresAt: new Date(Date.now() + 6 * 3600_000) } });
  }
  await sys.merchantCounter.update({ where: { merchantId }, data: { orderSeq: seq } });

  // Canales: WhatsApp Cloud simulado en Pro/Distribuidor; QR (desconectado) en Emprendedor.
  const web = await sys.channel.findFirstOrThrow({ where: { merchantId, type: 'WEBCHAT' } });
  let wa = null;
  if (slug === 'moda-andina' || slug === 'el-surtidor') {
    wa = await sys.channel.create({
      data: {
        merchantId,
        type: 'WHATSAPP',
        provider: 'CLOUD',
        name: 'WhatsApp principal',
        phoneNumber: slug === 'moda-andina' ? '+57 300 111 2233' : '+57 315 444 5566',
        externalId: slug === 'moda-andina' ? '100000000000001' : '100000000000002',
        wabaId: slug === 'moda-andina' ? '200000000000001' : '200000000000002',
        credentialsEnc: crypto.encrypt(JSON.stringify({ accessToken: 'SIMULATED-DEMO-TOKEN' })),
        status: 'CONNECTED',
      },
    });
    await sys.template.create({
      data: { merchantId, channelId: wa.id, name: 'promo_semana', category: 'MARKETING', body: 'Hola {{1}} 👋 Esta semana {{2}}. Pide por aquí. Escribe SALIR para no recibir promociones.', variables: ['1', '2'], status: 'APPROVED', metaTemplateId: `sim-${slug}-promo` },
    });
    await sys.template.create({
      data: { merchantId, channelId: wa.id, name: 'pedido_listo', category: 'UTILITY', body: 'Hola {{1}}, tu pedido #{{2}} está listo. ¡Gracias por comprar con nosotros!', variables: ['1', '2'], status: 'APPROVED', metaTemplateId: `sim-${slug}-listo` },
    });
  } else {
    await sys.channel.create({ data: { merchantId, type: 'WHATSAPP', provider: 'BAILEYS', name: 'WhatsApp (QR)', status: 'DISCONNECTED', riskAcceptedAt: new Date(), riskAcceptedById: ownerId } });
  }

  // Conversaciones demo.
  const convChannel = wa ?? web;
  const now = Date.now();
  const sample = [
    { c: customers[0], msgs: [['IN', 'CUSTOMER', 'Hola, ¿tienen domicilio para hoy?'], ['OUT', 'BOT', '🛵 Hacemos domicilios a tu zona. ¿Qué te gustaría pedir?'], ['IN', 'CUSTOMER', 'Quiero hablar con un asesor por favor']], bot: false },
    { c: customers[1], msgs: [['IN', 'CUSTOMER', 'Buenas, ¿a qué hora abren mañana?'], ['OUT', 'BOT', '🕒 Abrimos de lunes a sábado. ¿En qué más te ayudo?']], bot: true },
  ];
  for (const [i, s] of sample.entries()) {
    if (!s.c) continue;
    const conv = await sys.conversation.create({
      data: {
        merchantId,
        channelId: convChannel.id,
        customerId: s.c.id,
        contactName: s.c.name,
        contactPhone: convChannel.type === 'WHATSAPP' ? s.c.phone : null,
        status: 'OPEN',
        botActive: s.bot,
        unreadCount: s.bot ? 0 : 1,
        windowExpiresAt: convChannel.provider === 'CLOUD' ? new Date(now + 20 * 3600_000) : null,
        lastInboundAt: new Date(now - (i + 1) * 600_000),
        lastMessageAt: new Date(now - (i + 1) * 600_000),
        createdAt: new Date(now - (i + 1) * 900_000),
        tags: i === 0 ? ['domicilio'] : [],
      },
    });
    for (const [j, [direction, senderType, content]] of s.msgs.entries()) {
      await sys.message.create({ data: { merchantId, conversationId: conv.id, direction, senderType, content, deliveryStatus: direction === 'IN' ? 'RECEIVED' : 'READ', createdAt: new Date(now - (i + 1) * 900_000 + j * 60_000) } });
    }
  }

  await sys.quickReply.createMany({
    data: [
      { merchantId, shortcut: 'hola', content: '¡Hola {nombre}! Gracias por escribirnos, ¿en qué te podemos ayudar?' },
      { merchantId, shortcut: 'pago', content: 'Puedes pagar por Nequi o Bre-B. Envíanos la foto del comprobante por aquí 🙌' },
      { merchantId, shortcut: 'gracias', content: '¡Gracias por tu compra! Que tengas un excelente día.' },
    ],
  });
  await sys.botFaq.createMany({
    data: [
      { merchantId, question: '¿Hacen factura electrónica?', variants: ['dan factura', 'necesito factura con nit'], answer: 'Sí, emitimos factura electrónica. Envíanos tu NIT o cédula y correo.' },
      { merchantId, question: '¿Tienen garantía?', variants: ['hacen cambios', 'puedo devolver'], answer: 'Tienes 30 días para cambios con la factura y el producto en buen estado.' },
    ],
  });
  if (slug === 'el-surtidor') {
    await sys.creditLedger.create({ data: { merchantId, delta: 1000, reason: 'MONTHLY_GRANT', reference: new Date().toISOString().slice(0, 7), balanceAfter: 1000 } });
  }
}
