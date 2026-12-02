import { Module } from '@nestjs/common';
import { AccountingModule } from '../accounting/accounting.module';
import { PayablesService } from './payables.service';
import { PettyCashService } from './petty-cash.service';
import { PurchasesController } from './purchases.controller';
import { PurchasesService } from './purchases.service';
import { PlatformWithholdingPeriodsController } from './withholding-periods.controller';

/**
 * Compras y gastos — contabilidad fase 2 (función de plan `accounting`): facturas de compra, gastos,
 * notas crédito de proveedor, cuentas por pagar, pagos, antigüedad y caja menor. Ver docs/contabilidad.md.
 */
@Module({
  imports: [AccountingModule],
  controllers: [PurchasesController, PlatformWithholdingPeriodsController],
  providers: [PurchasesService, PayablesService, PettyCashService],
  exports: [PurchasesService],
})
export class PurchasesModule {}
