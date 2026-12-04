import { Global, Module } from '@nestjs/common';
import { AlertService, AuditService } from './audit/audit.service';
import { MailService } from './mail/mail.service';
import { MerchantBrandService } from './mail/merchant-brand.service';
import { PlansService } from './plans/plans.service';
import { SupplierDirectoryService } from './suppliers/supplier-directory.service';

/** Servicios transversales disponibles en toda la app. */
@Global()
@Module({
  providers: [AuditService, AlertService, MailService, MerchantBrandService, PlansService, SupplierDirectoryService],
  exports: [AuditService, AlertService, MailService, MerchantBrandService, PlansService, SupplierDirectoryService],
})
export class CoreModule {}
