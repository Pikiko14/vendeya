import { Global, Module } from '@nestjs/common';
import { AI_BOT_FALLBACK } from '../assistant/assistant.service';
import { AiController, AiWorkerExtension } from './ai.controller';
import { AiGatewayService } from './ai-gateway.service';
import { AiService } from './ai.service';

@Global()
@Module({
  controllers: [AiController],
  providers: [AiService, AiGatewayService, AiWorkerExtension, { provide: AI_BOT_FALLBACK, useExisting: AiService }],
  exports: [AiService, AiGatewayService, AI_BOT_FALLBACK, AiWorkerExtension],
})
export class AiModule {}
