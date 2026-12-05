import { Module } from '@nestjs/common';
import { QuotePdfService } from './quote-pdf.service';
import { PublicQuoteLinkController, QuotesController } from './quotes.controller';
import { QuotesService } from './quotes.service';

/** Cotizaciones (dentro de Ventas/Pedidos). Usa servicios globales de Pedidos, Chat, Fiscal y Correo. */
@Module({
  controllers: [QuotesController, PublicQuoteLinkController],
  providers: [QuotesService, QuotePdfService],
  exports: [QuotesService],
})
export class QuotesModule {}
