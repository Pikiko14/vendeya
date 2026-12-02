import { Module } from '@nestjs/common';
import { AccountingModule } from '../accounting/accounting.module';
import { TaxCalendarService, TaxesWorkerExtension } from './taxes-calendar.service';
import { TaxDeclarationsService } from './taxes-declarations.service';
import { TaxIvaService } from './taxes-iva.service';
import { TaxLedgerService } from './taxes-ledger.service';
import { TaxParamsService } from './taxes-params.service';
import { TaxProfileService } from './taxes-profile.service';
import { TaxWithholdingService } from './taxes-withholding.service';
import { PlatformTaxParamsController, TaxesController } from './taxes.controller';

/**
 * Impuestos — contabilidad fase 3 (función de plan `accounting`): IVA (formulario 300), retención en la fuente
 * (formulario 350), certificados, retenciones sufridas, calendario tributario con avisos y registro de
 * declaraciones con su contabilización. Ver docs/impuestos.md.
 */
@Module({
  imports: [AccountingModule],
  controllers: [TaxesController, PlatformTaxParamsController],
  providers: [TaxParamsService, TaxProfileService, TaxLedgerService, TaxIvaService, TaxWithholdingService, TaxDeclarationsService, TaxCalendarService, TaxesWorkerExtension],
  exports: [TaxCalendarService, TaxesWorkerExtension],
})
export class TaxesModule {}
