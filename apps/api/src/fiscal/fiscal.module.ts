import { Global, Module } from '@nestjs/common';
import { TaxParamsService } from '../taxes/taxes-params.service';
import { FiscalController } from './fiscal.controller';
import { FiscalProfileService } from './fiscal-profile.service';

/**
 * Datos fiscales unificados (global): Facturación electrónica, Contabilidad, Impuestos, Compras y el POS leen el
 * negocio y las sedes desde FiscalProfileService. Los parámetros municipales (tarifas de ICA) se leen con su propia
 * instancia de TaxParamsService (sin estado más allá de la siembra idempotente).
 */
@Global()
@Module({
  controllers: [FiscalController],
  providers: [FiscalProfileService, TaxParamsService],
  exports: [FiscalProfileService],
})
export class FiscalModule {}
