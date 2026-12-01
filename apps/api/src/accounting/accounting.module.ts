import { Module } from '@nestjs/common';
import { AccountingCoreService } from './accounting-core.service';
import { AccountingPostingService } from './accounting-posting.service';
import { AccountingReportsService } from './accounting-reports.service';
import { AccountingSetupService } from './accounting-setup.service';
import { AccountingVouchersService } from './accounting-vouchers.service';
import { AccountingController, AccountingWorkerExtension } from './accounting.controller';

/** Contabilidad — Fase 1 (planes Pro y Distribuidor): PUC, comprobantes, contabilización automática e informes. Ver docs/contabilidad.md. */
@Module({
  controllers: [AccountingController],
  providers: [AccountingCoreService, AccountingSetupService, AccountingVouchersService, AccountingPostingService, AccountingReportsService, AccountingWorkerExtension],
  exports: [AccountingPostingService, AccountingWorkerExtension],
})
export class AccountingModule {}
