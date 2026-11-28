import { Global, Module } from '@nestjs/common';
import { BillingController } from './billing/billing.controller';
import { BillingService } from './billing/billing.service';
import { CampaignClickController, CampaignsController, CampaignsWorkerExtension } from './campaigns/campaigns.controller';
import { CampaignsService } from './campaigns/campaigns.service';
import { PlatformController } from './platform/platform.controller';
import { ReportsController, ReportsWorkerExtension } from './reports/reports.controller';
import { ReportsService } from './reports/reports.service';

/** Fase 8: campañas, planes y suscripciones, panel de plataforma, reportes y medidores. */
@Global()
@Module({
  controllers: [CampaignsController, CampaignClickController, BillingController, PlatformController, ReportsController],
  providers: [CampaignsService, CampaignsWorkerExtension, BillingService, ReportsService, ReportsWorkerExtension],
  exports: [CampaignsService, BillingService, ReportsService, CampaignsWorkerExtension, ReportsWorkerExtension],
})
export class Phase8Module {}
