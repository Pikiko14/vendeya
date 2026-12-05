import { BadRequestException, ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CryptoService } from '../common/crypto.service';
import { PdfService } from '../orders/pdf.service';
import { QuotePdfService } from './quote-pdf.service';
import { QuotesService } from './quotes.service';

// Secretos de prueba (en el repo no hay .env; el docker local sí lo trae).
process.env.JWT_ACCESS_SECRET ??= 'test-access-secret-0123456789abcdef0123456789';
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');
process.env.INTERNAL_QUEUE_SECRET ??= 'test-internal-queue-secret-0123456789abcdef';

jest.mock('../common/context', () => ({ ...jest.requireActual('../common/context'), requireMerchantId: () => 'm1', ctx: () => ({ userId: 'u1' }) }));

type Row = Record<string, any>;

const LINE = (over: Row = {}) => ({
  variantId: 'v1',
  productId: 'p1',
  productName: 'Arroz Diana',
  variantTitle: 'Única',
  saleUnitId: null,
  saleUnitName: 'Unidad',
  factor: 1,
  quantity: 2,
  baseQuantity: 2,
  unitPrice: 5950,
  taxRate: 19,
  total: 11900,
  costAtSale: 8000,
  needsStock: true,
  available: true,
  availability: 'IN_STOCK',
  ...over,
});

/** Base en memoria mínima para el servicio (una sola cotización por prueba es suficiente). */
function setup(opts: { quote?: Partial<Row>; customer?: Partial<Row>; conversation?: Row | null; channel?: Row | null; pricing?: Row } = {}) {
  let seq = 0;
  const quotes: Row[] = [];
  const customer = { id: 'c1', name: 'Pedro Pérez', phone: '573001112233', email: null, priceListId: null, deletedAt: null, ...opts.customer };
  const matches = (q: Row, where: Row) =>
    Object.entries(where).every(([k, v]) => (v && typeof v === 'object' && !(v instanceof Date) ? ('in' in v ? (v.in as unknown[]).includes(q[k]) : 'lt' in v ? q[k] < v.lt : true) : q[k] === v));
  if (opts.quote) {
    quotes.push({
      id: 'q1',
      number: 1,
      status: 'SENT',
      customerId: 'c1',
      priceListId: null,
      locationId: 'l1',
      conversationId: null,
      deliveryType: 'PICKUP',
      zoneId: null,
      address: null,
      neighborhood: null,
      subtotal: 11900,
      taxTotal: 1900,
      deliveryCost: 0,
      total: 11900,
      validUntil: new Date(Date.now() + 5 * 86400_000),
      notes: null,
      terms: null,
      orderId: null,
      createdAt: new Date(),
      items: [{ variantId: 'v1', saleUnitId: null, productName: 'Arroz Diana', variantTitle: 'Única', saleUnitName: 'Unidad', quantity: 2, unitPrice: 5950, taxRate: 19, total: 11900 }],
      ...opts.quote,
    });
  }
  const tx = {
    $queryRaw: jest.fn(async (strings: TemplateStringsArray) => {
      if (!strings.join('?').includes('"quoteSeq"')) throw new Error('consecutivo equivocado');
      return [{ quoteSeq: ++seq }];
    }),
    salesQuote: {
      create: jest.fn(async ({ data }: { data: Row }) => {
        const row = { id: `q${quotes.length + 1}`, orderId: null, createdAt: new Date(), ...data, items: data.items.create };
        quotes.push(row);
        return row;
      }),
    },
    customer: { update: jest.fn() },
    consent: { create: jest.fn() },
  };
  const prisma = {
    tx: jest.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
    db: {
      salesQuote: {
        updateMany: jest.fn(async ({ where, data }: { where: Row; data: Row }) => {
          const rows = quotes.filter((q) => matches(q, where));
          rows.forEach((q) => Object.assign(q, data));
          return { count: rows.length };
        }),
        findFirst: jest.fn(async ({ where }: { where: Row }) => quotes.find((q) => q.id === where.id) ?? null),
      },
      customer: { findFirst: jest.fn(async () => customer), update: jest.fn(async () => customer) },
      order: { findFirst: jest.fn(async ({ where }: { where: Row }) => (where.idempotencyKey || where.id ? { id: 'o1', number: 40, status: 'PENDING' } : null)) },
      merchant: { findFirstOrThrow: jest.fn(async () => ({ name: 'Tienda Ana' })) },
      conversation: { findFirst: jest.fn(async () => opts.conversation ?? null) },
      channel: { findFirst: jest.fn(async () => opts.channel ?? null) },
    },
  };
  const pricing = { quote: jest.fn(async () => opts.pricing ?? { lines: [LINE()], subtotal: 11900, taxTotal: 1900, deliveryCost: 0, total: 11900, locationId: 'l1', zoneId: null, issues: ['Arroz Diana: sin existencias'] }) };
  const orders = {
    create: jest.fn(async () => ({ order: { id: 'o1' }, replayed: false })),
    get: jest.fn(async (id: string) => ({ id, number: 40 })),
    upsertCustomer: jest.fn(),
  };
  const mail = { sendWithAttachments: jest.fn(async () => undefined) };
  const chat = { sendDocument: jest.fn(async () => ({ id: 'msg1' })) };
  const audit = { log: jest.fn() };
  const pdf = Object.create(QuotePdfService.prototype) as QuotePdfService;
  Object.assign(pdf, { pdf: new PdfService(), seller: jest.fn(async () => ({ info: { name: 'Tienda Ana', lines: ['NIT 900123456-7'], color: '#4f46e5' }, brand: { name: 'Tienda Ana' } })) });
  const svc = new QuotesService(prisma as never, pricing as never, orders as never, pdf, mail as never, chat as never, audit as never, new CryptoService());
  return { svc, quotes, tx, prisma, pricing, orders, mail, chat };
}

describe('crear cotización', () => {
  it('numera con su propio consecutivo por comercio (1, 2, 3…)', async () => {
    const { svc, quotes } = setup();
    await svc.create({ items: [{ variantId: 'v1', quantity: 2 }], customerId: 'c1' });
    await svc.create({ items: [{ variantId: 'v1', quantity: 2 }], customerId: 'c1' });
    expect(quotes.map((q) => q.number)).toEqual([1, 2]);
    expect(quotes[0].status).toBe('DRAFT');
  });

  it('usa los precios, IVA y totales del servidor y no bloquea por falta de existencias', async () => {
    const { svc, quotes, pricing } = setup({
      pricing: { lines: [LINE(), LINE({ variantId: 'v2', saleUnitId: 'caja', saleUnitName: 'Caja x12', quantity: 1, unitPrice: 60000, total: 60000, taxRate: 0 })], subtotal: 71900, taxTotal: 1900, deliveryCost: 5000, total: 76900, locationId: 'l1', zoneId: 'z1', issues: ['sin stock'] },
    });
    await svc.create({ items: [{ variantId: 'v1', quantity: 2 }, { variantId: 'v2', saleUnitId: 'caja', quantity: 1 }], customerId: 'c1', delivery: { type: 'DELIVERY', address: 'Cra 1', zoneId: 'z1' } });
    expect(pricing.quote).toHaveBeenCalledWith(expect.any(Array), expect.objectContaining({ channel: 'B2B' }));
    expect(quotes[0]).toMatchObject({ subtotal: 71900, taxTotal: 1900, deliveryCost: 5000, total: 76900 });
    expect(quotes[0].items[1]).toMatchObject({ saleUnitName: 'Caja x12', unitPrice: 60000, position: 1, merchantId: 'm1' });
    expect(Number.isInteger(quotes[0].total)).toBe(true);
  });

  it('vigencia por defecto de 15 días y rechaza fechas pasadas', async () => {
    const { svc, quotes } = setup();
    await svc.create({ items: [{ variantId: 'v1', quantity: 1 }], customerId: 'c1' });
    const days = (quotes[0].validUntil.getTime() - Date.now()) / 86400_000;
    expect(days).toBeGreaterThan(14);
    expect(days).toBeLessThan(16);
    await expect(svc.create({ items: [{ variantId: 'v1', quantity: 1 }], customerId: 'c1', validUntil: '2020-01-01' })).rejects.toThrow(BadRequestException);
  });

  it('exige el cliente', async () => {
    const { svc } = setup();
    await expect(svc.create({ items: [{ variantId: 'v1', quantity: 1 }] })).rejects.toThrow('Elige o crea el cliente');
  });
});

describe('vencimiento', () => {
  it('al abrirla, una enviada con fecha pasada queda Vencida y ya no se convierte ni se envía', async () => {
    const { svc, quotes, orders } = setup({ quote: { status: 'SENT', validUntil: new Date(Date.now() - 1000) } });
    expect((await svc.get('q1')).status).toBe('EXPIRED');
    expect(quotes[0].status).toBe('EXPIRED');
    await expect(svc.convert('q1')).rejects.toThrow('venció');
    await expect(svc.sendEmail('q1', { email: 'a@b.co' })).rejects.toThrow(ConflictException);
    expect(orders.create).not.toHaveBeenCalled();
  });

  it('una aceptada no se vence sola', async () => {
    const { svc } = setup({ quote: { status: 'ACCEPTED', validUntil: new Date(Date.now() - 1000) } });
    expect((await svc.get('q1')).status).toBe('ACCEPTED');
  });
});

describe('convertir en pedido', () => {
  it('crea el pedido con los mismos ítems y la clave quote:<id>; repetir no crea otro', async () => {
    const { svc, orders, quotes } = setup({ quote: {} });
    const a = await svc.convert('q1');
    expect(orders.create).toHaveBeenCalledTimes(1);
    expect(orders.create).toHaveBeenCalledWith(expect.objectContaining({ idempotencyKey: 'quote:q1', customerId: 'c1', items: [{ variantId: 'v1', saleUnitId: undefined, quantity: 2 }] }));
    expect(a.replayed).toBe(false);
    expect(quotes[0]).toMatchObject({ status: 'CONVERTED', orderId: 'o1' });
    const b = await svc.convert('q1');
    expect(b.replayed).toBe(true);
    expect(b.order.id).toBe('o1');
    expect(orders.create).toHaveBeenCalledTimes(1);
  });

  it('si otro asesor la convirtió al mismo tiempo (clave única), enlaza el mismo pedido', async () => {
    const { svc, orders, quotes } = setup({ quote: {} });
    orders.create.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError('duplicado', { code: 'P2002', clientVersion: 'x' }));
    const r = await svc.convert('q1');
    expect(r.order.id).toBe('o1');
    expect(quotes[0].orderId).toBe('o1');
  });

  it('si los precios cambiaron, avisa antes y solo crea el pedido al confirmar', async () => {
    const { svc, orders } = setup({ quote: {}, pricing: { lines: [LINE({ unitPrice: 6500, total: 13000 })], subtotal: 13000, taxTotal: 2076, deliveryCost: 0, total: 13000, locationId: 'l1', zoneId: null, issues: [] } });
    const err = await svc.convert('q1').catch((e: ConflictException) => e);
    expect(err).toBeInstanceOf(ConflictException);
    expect((err as ConflictException).getResponse()).toMatchObject({ code: 'QUOTE_PRICES_CHANGED', details: { before: 11900, after: 13000 } });
    expect(orders.create).not.toHaveBeenCalled();
    await svc.convert('q1', { acceptNewPrices: true });
    expect(orders.create).toHaveBeenCalledTimes(1);
  });

  it('una anulada no se convierte', async () => {
    const { svc } = setup({ quote: { status: 'VOIDED' } });
    await expect(svc.convert('q1')).rejects.toThrow('anulada');
  });
});

describe('enviar', () => {
  it('por correo adjunta el PDF con la marca del comercio y pasa de Borrador a Enviada', async () => {
    const { svc, mail, quotes } = setup({ quote: { status: 'DRAFT' } });
    await expect(svc.sendEmail('q1')).rejects.toThrow('no tiene correo');
    const r = await svc.sendEmail('q1', { email: 'Pedro@Correo.co' });
    expect(r.to).toBe('pedro@correo.co');
    const [to, subject, content, attachments] = mail.sendWithAttachments.mock.calls[0] as unknown as [string, string, { brand: unknown }, Array<{ filename: string; content: Buffer }>];
    expect(to).toBe('pedro@correo.co');
    expect(subject).toBe('Cotización No. 1 de Tienda Ana');
    expect(content.brand).toEqual({ name: 'Tienda Ana' });
    expect(attachments[0].filename).toBe('cotizacion-1.pdf');
    expect(attachments[0].content.subarray(0, 5).toString()).toBe('%PDF-');
    expect(quotes[0]).toMatchObject({ status: 'SENT', sentVia: 'EMAIL' });
  });

  it('por WhatsApp sin conversación ofrece enlace y texto para compartir', async () => {
    const { svc, chat } = setup({ quote: {} });
    const r = await svc.sendWhatsapp('q1');
    expect(r).toMatchObject({ sent: false, reason: 'NO_CONVERSATION' });
    if (!r.sent) {
      expect(r.share.text).toContain('cotización No. 1 de Tienda Ana');
      expect(r.share.waLink).toMatch(/^https:\/\/wa\.me\/573001112233\?text=/);
      expect(r.share.link).toMatch(/\/api\/public\/quotes\//);
    }
    expect(chat.sendDocument).not.toHaveBeenCalled();
  });

  it('por Cloud API con la ventana de 24 h cerrada no envía y sugiere correo o plantilla', async () => {
    const { svc, chat } = setup({ quote: {}, conversation: { id: 'cv1', channelId: 'ch1', windowExpiresAt: new Date(Date.now() - 1000), lastInboundAt: new Date() }, channel: { type: 'WHATSAPP', provider: 'CLOUD', status: 'CONNECTED' } });
    const r = await svc.sendWhatsapp('q1');
    expect(r).toMatchObject({ sent: false, reason: 'WINDOW_CLOSED' });
    if (!r.sent) expect(r.message).toMatch(/correo/);
    expect(chat.sendDocument).not.toHaveBeenCalled();
  });

  it('por WhatsApp con ventana abierta envía el PDF como documento', async () => {
    const { svc, chat, quotes } = setup({ quote: {}, conversation: { id: 'cv1', channelId: 'ch1', windowExpiresAt: new Date(Date.now() + 3600_000), lastInboundAt: new Date() }, channel: { type: 'WHATSAPP', provider: 'CLOUD', status: 'CONNECTED' } });
    const r = await svc.sendWhatsapp('q1');
    expect(r).toMatchObject({ sent: true, conversationId: 'cv1', messageId: 'msg1' });
    const [convId, pdf, filename, caption] = chat.sendDocument.mock.calls[0] as unknown as [string, Buffer, string, string];
    expect(convId).toBe('cv1');
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(filename).toBe('cotizacion-1.pdf');
    expect(caption).toContain('$11.900');
    expect(quotes[0].sentVia).toBe('WHATSAPP');
  });

  it('por QR solo a clientes que escribieron primero', async () => {
    const { svc } = setup({ quote: {}, conversation: { id: 'cv1', channelId: 'ch1', windowExpiresAt: null, lastInboundAt: null }, channel: { type: 'WHATSAPP', provider: 'BAILEYS', status: 'CONNECTED' } });
    expect(await svc.sendWhatsapp('q1')).toMatchObject({ sent: false, reason: 'NOT_WRITTEN_FIRST' });
  });
});

describe('enlace público firmado', () => {
  it('verifica la firma y el vencimiento', () => {
    const { svc } = setup();
    const t = svc.linkToken('m1', 'q1', new Date(Date.now() + 86400_000));
    expect(svc.verifyLink(t)).toEqual({ merchantId: 'm1', quoteId: 'q1' });
    expect(svc.verifyLink(`${t.slice(0, -1)}${t.endsWith('0') ? '1' : '0'}`)).toBeNull();
    expect(svc.verifyLink(t, Date.now() + 40 * 86400_000)).toBeNull();
  });
});
