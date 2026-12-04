import { ForbiddenException } from '@nestjs/common';
import { MetaApiError } from '../whatsapp/meta.port';
import { ChatService } from './chat.service';

jest.mock('../common/context', () => ({ ...jest.requireActual('../common/context'), requireMerchantId: () => 'm1' }));

function setup(deliver: jest.Mock) {
  const updates: Array<Record<string, unknown>> = [];
  const msg = { id: 'msg1', conversationId: 'c1', content: 'Hola, ya va tu pedido', deliveryStatus: 'QUEUED' };
  const prisma = {
    db: {
      message: { findFirst: jest.fn(async () => msg), update: jest.fn(async ({ data }) => updates.push(data)) },
      conversation: { findFirstOrThrow: jest.fn(async () => ({ id: 'c1', channelId: 'ch1' })) },
      channel: { findFirstOrThrow: jest.fn(async () => ({ id: 'ch1', type: 'WHATSAPP', provider: 'CLOUD' })) },
    },
  };
  const svc = Object.create(ChatService.prototype) as ChatService;
  Object.assign(svc, { prisma, sender: { deliver }, events: { emit: jest.fn() }, logger: { warn: jest.fn() } });
  return { svc, updates };
}

describe('envío de asesores por cola', () => {
  it('entrega y marca como enviado', async () => {
    const { svc, updates } = setup(jest.fn(async () => ({ externalId: 'wamid.1', status: 'SENT' })));
    await svc.processOutbound('msg1', 0, 6);
    expect(updates.at(-1)).toMatchObject({ deliveryStatus: 'SENT', metaMessageId: 'wamid.1' });
  });

  it('si Meta frena (130429) relanza para reintentar, sin marcar fallido', async () => {
    const { svc, updates } = setup(jest.fn(async () => { throw new MetaApiError('Meta 400: rate limit', 400, 130429); }));
    await expect(svc.processOutbound('msg1', 0, 6)).rejects.toThrow('rate limit');
    expect(updates).toHaveLength(0);
  });

  it('en el último intento lo marca fallido', async () => {
    const { svc, updates } = setup(jest.fn(async () => { throw new MetaApiError('Meta 429', 429); }));
    await svc.processOutbound('msg1', 5, 6);
    expect(updates.at(-1)).toMatchObject({ deliveryStatus: 'FAILED' });
  });

  it('error definitivo (ventana cerrada, token inválido) no se reintenta', async () => {
    const a = setup(jest.fn(async () => { throw new ForbiddenException('La ventana de 24 horas está cerrada'); }));
    await a.svc.processOutbound('msg1', 0, 6);
    expect(a.updates.at(-1)).toMatchObject({ deliveryStatus: 'FAILED' });
    const b = setup(jest.fn(async () => { throw new MetaApiError('Meta 401: token', 401, 190); }));
    await b.svc.processOutbound('msg1', 0, 6);
    expect(b.updates.at(-1)).toMatchObject({ deliveryStatus: 'FAILED' });
  });
});
