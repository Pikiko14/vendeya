import { ChatOrderDraftService } from './chat-order-draft.service';

function setup(opts: { cart?: unknown[]; lastProductId?: string; msgs: Array<{ direction: string; senderType: string; content: string }>; ai?: boolean; customer?: Record<string, string> }) {
  const extractor = {
    extract: jest.fn(async (text: string) => (/teclado/i.test(text) ? [{ productId: 'p-tec', quantity: /2/.test(text) ? 2 : null, variantId: 'v-tec', saleUnit: null, confident: true, chunk: { words: 'teclado' } }] : [])),
    resolve: jest.fn(async (_c: unknown, productId: string) => ({ productId, productName: productId === 'p-tec' ? 'Teclado K552' : 'Mouse G502', variantId: productId === 'p-tec' ? 'v-tec' : 'v-mouse', variantTitle: 'Única', missing: [], saleUnit: null })),
  };
  const prisma = {
    db: {
      message: { findMany: jest.fn(async () => [...opts.msgs].reverse()) },
      variant: { findMany: jest.fn(async () => [{ id: 'v-cart', productId: 'p-cart' }]), findFirst: jest.fn() },
      customer: { findFirst: jest.fn(async () => null) },
    },
  };
  const assistant = { loadSession: jest.fn(async () => ({ cart: opts.cart ?? [], lastProductId: opts.lastProductId, customer: opts.customer, delivery: { type: 'DELIVERY', address: 'Cra 13 # 57-20', neighborhood: 'Chapinero' }, paymentMethod: 'NEQUI' })) };
  const plans = { hasFeature: jest.fn(async () => !!opts.ai) };
  const ai = { orderFromText: jest.fn(async () => ({ items: [{ productId: 'p-mouse', quantity: 3, note: 'negro' }] })) };
  const svc = new ChatOrderDraftService(prisma as never, assistant as never, extractor as never, plans as never, ai);
  const conv = { id: 'c1', customerId: null, contactName: 'Marcos', contactPhone: '573225361689' } as never;
  return { svc, conv, ai };
}

describe('armar pedido desde el chat', () => {
  it('auto: usa el carrito del bot y los datos de entrega y pago que ya dio el cliente', async () => {
    const { svc, conv } = setup({ cart: [{ variantId: 'v-cart', quantity: 2, label: '2 × Audífonos JBL' }], msgs: [] });
    const d = await svc.build(conv, 'auto');
    expect(d).toMatchObject({ source: 'BOT_CART', items: [{ productId: 'p-cart', variantId: 'v-cart', quantity: 2, label: 'Audífonos JBL' }], paymentMethod: 'NEQUI' });
    expect(d.delivery).toMatchObject({ type: 'DELIVERY', neighborhood: 'Chapinero' });
    expect(d.customer).toMatchObject({ name: 'Marcos', phone: '573225361689' });
  });

  it('auto: sin carrito, toma los productos que el cliente nombró (la última cantidad manda)', async () => {
    const { svc, conv } = setup({ msgs: [{ direction: 'IN', senderType: 'CUSTOMER', content: 'tienen teclado?' }, { direction: 'IN', senderType: 'CUSTOMER', content: 'mejor 2 teclado' }] });
    const d = await svc.build(conv, 'auto');
    expect(d.source).toBe('MESSAGES');
    expect(d.items).toEqual([expect.objectContaining({ variantId: 'v-tec', quantity: 2 })]);
  });

  it('auto: "sí" sobre el último producto que vio', async () => {
    const { svc, conv } = setup({ lastProductId: 'p-mouse', msgs: [{ direction: 'OUT', senderType: 'AGENT', content: '¿lo vas a querer?' }, { direction: 'IN', senderType: 'CUSTOMER', content: 'si' }] });
    const d = await svc.build(conv, 'auto');
    expect(d).toMatchObject({ source: 'LAST_PRODUCT', items: [{ productId: 'p-mouse', quantity: 1 }] });
  });

  it('ia: solo con el plan que tiene IA; lee toda la conversación', async () => {
    const sin = setup({ msgs: [{ direction: 'IN', senderType: 'CUSTOMER', content: 'quiero 3 mouse negros' }] });
    await expect(sin.svc.build(sin.conv, 'ai')).rejects.toThrow('plan Distribuidor');
    const con = setup({ ai: true, msgs: [{ direction: 'IN', senderType: 'CUSTOMER', content: 'quiero 3 mouse negros' }, { direction: 'IN', senderType: 'CUSTOMER', content: '[Sticker]' }] });
    const d = await con.svc.build(con.conv, 'ai');
    expect(d).toMatchObject({ source: 'AI', items: [{ productId: 'p-mouse', quantity: 3 }] });
    const prompt = (con.ai.orderFromText.mock.calls[0] as unknown as [string])[0];
    expect(prompt).toContain('Cliente: quiero 3 mouse negros');
    expect(prompt).not.toContain('[Sticker]');
  });
});
