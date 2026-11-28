import { Global, Module } from '@nestjs/common';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { MetaWebhookService } from '../whatsapp/meta-webhook.service';
import { WaUsageService } from '../whatsapp/wa-usage.service';
import { MetaWebhookController, WhatsappController } from '../whatsapp/whatsapp.controller';
import { WhatsappService } from '../whatsapp/whatsapp.service';
import { ChannelSenderService } from './channel-sender.service';
import { ChatController, WebChatController } from './chat.controller';
import { ChatService } from './chat.service';

@Global()
@Module({
  controllers: [ChatController, WebChatController, WhatsappController, MetaWebhookController],
  providers: [ChatService, ChannelSenderService, WhatsappService, MetaWebhookService, WaUsageService, RealtimeGateway],
  exports: [ChatService, ChannelSenderService, WhatsappService, MetaWebhookService, WaUsageService],
})
export class ChatModule {}
