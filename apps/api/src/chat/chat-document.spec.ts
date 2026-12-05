import { ForbiddenException } from '@nestjs/common';
import { SimulatedMeta } from '../whatsapp/meta.port';
import { ChannelSenderService } from './channel-sender.service';
import { ChatService } from './chat.service';

process.env.JWT_ACCESS_SECRET ??= 'test-access-secret-0123456789abcdef0123456789';
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');
process.env.INTERNAL_QUEUE_SECRET ??= 'test-internal-queue-secret-0123456789abcdef';

jest.mock('../common/context', () => ({ ...jest.requireActual('../common/context'), requireMerchantId: () => 'm1', ctx: () => ({ userId: 'u1' }) }));

const PDF = Buffer.from('%PDF-1.4\n%prueba\n');
const doc = { kind: 'document' as const, document: PDF, mime: 'application/pdf' as const, filename: 'cotizacion-7.pdf', caption: 'Cotización No. 7', mediaKey: 'm/m1/chat/out/x.pdf' };

function sender() {
  const queues = { add: jest.fn(async () => undefined) };
  const usage = { record: jest.fn(async () => undefined) };
  const crypto = { decrypt: jest.fn(() => JSON.stringify({ accessToken: 'tok' })) };
  return { s: new ChannelSenderService(crypto as never, queues as never, usage as never), queues, usage };
}

describe('documentos por WhatsApp', () => {
  it('QR (Baileys): encola el documento con su nombre y el pie como texto', async () => {
    const { s, queues } = sender();
    const r = await s.deliver({ id: 'ch1', type: 'WHATSAPP', provider: 'BAILEYS', status: 'CONNECTED' } as never, { contactPhone: '573001112233', lastInboundAt: new Date() } as never, doc, { messageId: 'msg1' });
    expect(r.status).toBe('QUEUED');
    const payload = (queues.add.mock.calls[0] as unknown[])[2] as Record<string, unknown>;
    expect(payload).toMatchObject({ type: 'send', documentMime: 'application/pdf', fileName: 'cotizacion-7.pdf', text: 'Cotización No. 7', messageId: 'msg1' });
    expect(Buffer.from(payload.document as string, 'base64').equals(PDF)).toBe(true);
  });

  it('Cloud API: sube y envía type document con filename; cuenta como conversación de servicio', async () => {
    const { s, usage } = sender();
    SimulatedMeta.outbox.length = 0;
    const r = await s.deliver({ id: 'ch1', type: 'WHATSAPP', provider: 'CLOUD', externalId: '123', credentialsEnc: 'x' } as never, { contactPhone: '573001112233', windowExpiresAt: new Date(Date.now() + 60_000) } as never, doc, { messageId: 'msg1' });
    expect(r.status).toBe('SENT');
    expect(SimulatedMeta.outbox.at(-1)).toMatchObject({ kind: 'document', payload: { filename: 'cotizacion-7.pdf', mime: 'application/pdf', caption: 'Cotización No. 7' } });
    expect(usage.record).toHaveBeenCalledWith('ch1', 'service');
  });

  it('Cloud API: con la ventana de 24 h cerrada no envía', async () => {
    const { s } = sender();
    await expect(
      s.deliver({ id: 'ch1', type: 'WHATSAPP', provider: 'CLOUD', externalId: '123', credentialsEnc: 'x' } as never, { contactPhone: '573001112233', windowExpiresAt: new Date(Date.now() - 1) } as never, doc, { messageId: 'msg1' }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('el historial guarda nombre y pie para poder reenviar', () => {
    const content = ChatService.documentContent('cotizacion-7.pdf', 'Cotización No. 7\npor $10.000');
    expect(content).toBe('📄 cotizacion-7.pdf\nCotización No. 7\npor $10.000');
    expect(ChatService.parseDocumentContent(content)).toEqual({ filename: 'cotizacion-7.pdf', caption: 'Cotización No. 7\npor $10.000' });
    expect(ChatService.parseDocumentContent('📄 a.pdf')).toEqual({ filename: 'a.pdf', caption: undefined });
  });

  it('sendDocument guarda el PDF privado y deja el mensaje DOCUMENT con mediaKey', async () => {
    const created: Array<Record<string, unknown>> = [];
    const prisma = {
      db: {
        message: { create: jest.fn(async ({ data }) => (created.push(data), { id: 'msg1', ...data })), update: jest.fn(), findFirstOrThrow: jest.fn(async () => ({ id: 'msg1' })) },
        conversation: { update: jest.fn() },
      },
    };
    const storage = { put: jest.fn(async () => undefined) };
    const deliver = jest.fn(async () => ({ externalId: null, status: 'QUEUED' }));
    const svc = Object.create(ChatService.prototype) as ChatService;
    const conv = { id: 'cv1', channelId: 'ch1', contactPhone: '573001112233', lastInboundAt: new Date(), botActive: false, assignedToId: 'u1' };
    Object.assign(svc, {
      prisma,
      storage,
      sender: { deliver, windowOpen: () => true },
      events: { emit: jest.fn() },
      getVisible: jest.fn(async () => conv),
      channelFor: jest.fn(async () => ({ id: 'ch1', type: 'WHATSAPP', provider: 'BAILEYS', status: 'CONNECTED' })),
      notify: jest.fn(),
    });
    await svc.sendDocument('cv1', PDF, 'cotización 7?.pdf', 'Hola');
    expect(storage.put).toHaveBeenCalledWith(expect.stringMatching(/^m\/m1\/chat\/out\/.+\.pdf$/), PDF, 'application/pdf');
    expect(created[0]).toMatchObject({ type: 'DOCUMENT', direction: 'OUT', senderType: 'AGENT', content: '📄 cotizacion 7.pdf\nHola' });
    expect(created[0].mediaKey).toMatch(/\.pdf$/);
    await expect(svc.sendDocument('cv1', Buffer.from('<html>'), 'x.pdf')).rejects.toThrow('PDF');
  });
});
