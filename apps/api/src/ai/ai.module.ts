import { Global, Module } from '@nestjs/common';
import { AI_BOT_FALLBACK } from '../assistant/assistant.service';
import { AiController, AiWorkerExtension } from './ai.controller';
import { AiGatewayService } from './ai-gateway.service';
import { AiOwnKeyService } from './ai-own-key.service';
import { AiService } from './ai.service';
import { ProductImagesAiService } from './product-images-ai.service';
import { ProductsModule } from '../products/products.module';

@Global()
@Module({
  imports: [ProductsModule],
  controllers: [AiController],
  providers: [AiService, AiGatewayService, AiOwnKeyService, AiWorkerExtension, ProductImagesAiService, { provide: AI_BOT_FALLBACK, useExisting: AiService }],
  exports: [AiService, AiGatewayService, AiOwnKeyService, ProductImagesAiService, AI_BOT_FALLBACK, AiWorkerExtension],
})
export class AiModule {}
