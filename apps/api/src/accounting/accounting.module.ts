import { Module } from '@nestjs/common';
import { AccountingCoreService } from './accounting-core.service';
import { AccountingPostingService } from './accounting-posting.service';
import { PurchasePostingPlans } from './accounting-purchases.plans';
import { TaxPostingPlans } from './accounting-taxes.plans';
import { AccountingReportsService, AccountingSummaryHooks } from './accounting-reports.service';
import { AccountingSetupService } from './accounting-setup.service';
import { AccountingVouchersService } from './accounting-vouchers.service';
import { AccountingController, AccountingWorkerExtension } from './accounting.controller';

/** Contabilidad — Fases 1 y 2 (planes Pro y Distribuidor): PUC, comprobantes, contabilización automática e informes. Ver docs/contabilidad.md. */
@Module({
  controllers: [AccountingController],
  providers: [AccountingCoreService, AccountingSetupService, AccountingVouchersService, AccountingPostingService, AccountingReportsService, AccountingWorkerExtension, PurchasePostingPlans, TaxPostingPlans, AccountingSummaryHooks],
  exports: [AccountingPostingService, AccountingWorkerExtension, AccountingCoreService, AccountingSetupService, PurchasePostingPlans, AccountingReportsService, AccountingSummaryHooks],
})
export class AccountingModule {}
