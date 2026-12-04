import { Global, Module } from '@nestjs/common';
import { BOT_HANDLER } from '../chat/chat.types';
import { AssistantController } from './assistant.controller';
import { AssistantService } from './assistant.service';
import { ChatOrderDraftService } from './chat-order-draft.service';
import { IntentClassifierService } from './intent-classifier.service';
import { OrderExtractor } from './order-extractor';

@Global()
@Module({
  controllers: [AssistantController],
  providers: [AssistantService, OrderExtractor, IntentClassifierService, ChatOrderDraftService, { provide: BOT_HANDLER, useExisting: AssistantService }],
  exports: [AssistantService, OrderExtractor, IntentClassifierService, ChatOrderDraftService, BOT_HANDLER],
})
export class AssistantModule {}
