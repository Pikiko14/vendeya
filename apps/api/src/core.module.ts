import { Global, Module } from '@nestjs/common';
import { AlertService, AuditService } from './audit/audit.service';
import { MailService } from './mail/mail.service';
import { PlansService } from './plans/plans.service';

/** Servicios transversales disponibles en toda la app. */
@Global()
@Module({
  providers: [AuditService, AlertService, MailService, PlansService],
  exports: [AuditService, AlertService, MailService, PlansService],
})
export class CoreModule {}
