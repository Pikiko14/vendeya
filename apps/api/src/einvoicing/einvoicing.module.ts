import { Global, Module } from '@nestjs/common';
import { EInvoiceReceptionController, SupportDocumentsController } from './einvoice-reception.controller';
import { EInvoiceReceptionService } from './einvoice-reception.service';
import { EInvoicingDeliveryService } from './einvoicing-delivery.service';
import { EInvoicingReportsService } from './einvoicing-reports.service';
import { EInvoicingProviders, EInvoicingSettingsService } from './einvoicing-settings.service';
import { EInvoicingController, EInvoicingWebhookController, EInvoicingWorkerExtension, PlatformFiscalYearsController, PublicEInvoiceLinkController } from './einvoicing.controller';
import { EInvoicingService } from './einvoicing.service';
import { SupportDocumentsService } from './support-documents.service';

/** Facturación electrónica DIAN (planes Pro y Distribuidor), recepción de facturas de proveedores, RADIAN y documento soporte. Ver docs/facturacion.md. */
@Global()
@Module({
  controllers: [EInvoiceReceptionController, SupportDocumentsController, EInvoicingController, EInvoicingWebhookController, PublicEInvoiceLinkController, PlatformFiscalYearsController],
  providers: [EInvoicingProviders, EInvoicingSettingsService, EInvoicingService, EInvoicingDeliveryService, EInvoicingReportsService, EInvoicingWorkerExtension, EInvoiceReceptionService, SupportDocumentsService],
  exports: [EInvoicingService, EInvoicingSettingsService, EInvoicingDeliveryService, EInvoicingWorkerExtension],
})
export class EInvoicingModule {}
