import { EventBus } from './events';

/** Dos EventBus simulan dos procesos (worker y API) conectados por Redis pub/sub. */
describe('EventBus entre procesos', () => {
  const worker = new EventBus();
  const api = new EventBus();

  afterAll(async () => {
    await Promise.all([worker.onModuleDestroy(), api.onModuleDestroy()]);
  });

  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

  it('un evento emitido en el worker llega a los oyentes de tiempo real del API', async () => {
    const received: string[] = [];
    api.onRealtime('message.created', (e) => void received.push(e.messageId));
    await wait(300); // suscripción lista
    worker.emit('message.created', { merchantId: 'm1', conversationId: 'c1', messageId: 'msg-1', direction: 'IN' });
    for (let i = 0; i < 30 && !received.length; i++) await wait(100);
    expect(received).toEqual(['msg-1']);
  });

  it('los manejadores de negocio (on) solo corren en el proceso que emitió', async () => {
    const inApi: string[] = [];
    const inWorker: string[] = [];
    api.on('order.created', (e) => void inApi.push(e.orderId));
    worker.on('order.created', (e) => void inWorker.push(e.orderId));
    worker.emit('order.created', { merchantId: 'm1', orderId: 'o-1', channel: 'WHATSAPP' });
    await wait(800);
    expect(inWorker).toEqual(['o-1']);
    expect(inApi).toEqual([]);
  });

  it('un evento local no se duplica en el propio proceso', async () => {
    const got: string[] = [];
    api.onRealtime('conversation.updated', (e) => void got.push(e.conversationId));
    await wait(300);
    api.emit('conversation.updated', { merchantId: 'm1', conversationId: 'c-9' });
    await wait(800);
    expect(got).toEqual(['c-9']);
  });
});
