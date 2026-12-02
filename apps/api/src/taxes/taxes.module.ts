import { Module } from '@nestjs/common';
import { AccountingModule } from '../accounting/accounting.module';
import { TaxCalendarService, TaxesWorkerExtension } from './taxes-calendar.service';
import { TaxDeclarationsService } from './taxes-declarations.service';
import { TaxIncService } from './taxes-inc.service';
import { TaxIvaService } from './taxes-iva.service';
import { TaxLocalService } from './taxes-local.service';
import { TaxObligationsBService } from './taxes-obligations-b.service';
import { TaxLedgerService } from './taxes-ledger.service';
import { TaxParamsService } from './taxes-params.service';
import { TaxProfileService } from './taxes-profile.service';
import { TaxSimpleService } from './taxes-simple.service';
import { TaxWithholdingService } from './taxes-withholding.service';
import { PlatformTaxLocalController, PlatformTaxParamsController, TaxesController } from './taxes.controller';

/**
 * Impuestos — contabilidad fase 3 (función de plan `accounting`): IVA (formulario 300), retención en la fuente
 * (formulario 350), certificados, retenciones sufridas, calendario tributario con avisos y registro de
 * declaraciones con su contabilización. Parte B: ICA y ReteICA por municipio, impuesto al consumo y bolsas (310) y
 * Régimen SIMPLE (2593 y 260). Ver docs/impuestos.md.
 */
@Module({
  imports: [AccountingModule],
  controllers: [TaxesController, PlatformTaxParamsController, PlatformTaxLocalController],
  providers: [TaxParamsService, TaxProfileService, TaxLedgerService, TaxIvaService, TaxWithholdingService, TaxDeclarationsService, TaxLocalService, TaxIncService, TaxSimpleService, TaxObligationsBService, TaxCalendarService, TaxesWorkerExtension],
  exports: [TaxCalendarService, TaxesWorkerExtension],
})
export class TaxesModule {}
