import { Global, Module } from '@nestjs/common';
import { TurnstileService } from '../common/turnstile.service';
import { CustomersController } from '../customers/customers.controller';
import { CustomersService } from '../customers/customers.service';
import { OrderPricingService } from './order-pricing.service';
import { OrdersController, PaymentWebhookController, PublicOrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { PaymentsService } from './payments.service';
import { PdfService } from './pdf.service';

@Global()
@Module({
  controllers: [OrdersController, PublicOrdersController, PaymentWebhookController, CustomersController],
  providers: [OrdersService, OrderPricingService, PaymentsService, PdfService, CustomersService, TurnstileService],
  exports: [OrdersService, OrderPricingService, PaymentsService, CustomersService, PdfService],
})
export class OrdersModule {}
