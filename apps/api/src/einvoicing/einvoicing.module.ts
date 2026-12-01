import { Global, Module } from '@nestjs/common';
import { EInvoicingDeliveryService } from './einvoicing-delivery.service';
import { EInvoicingReportsService } from './einvoicing-reports.service';
import { EInvoicingProviders, EInvoicingSettingsService } from './einvoicing-settings.service';
import { EInvoicingController, EInvoicingWebhookController, EInvoicingWorkerExtension, PlatformFiscalYearsController, PublicEInvoiceLinkController } from './einvoicing.controller';
import { EInvoicingService } from './einvoicing.service';

/** Facturación electrónica DIAN (planes Pro y Distribuidor). Ver docs/facturacion.md. */
@Global()
@Module({
  controllers: [EInvoicingController, EInvoicingWebhookController, PublicEInvoiceLinkController, PlatformFiscalYearsController],
  providers: [EInvoicingProviders, EInvoicingSettingsService, EInvoicingService, EInvoicingDeliveryService, EInvoicingReportsService, EInvoicingWorkerExtension],
  exports: [EInvoicingService, EInvoicingSettingsService, EInvoicingDeliveryService, EInvoicingWorkerExtension],
})
export class EInvoicingModule {}
