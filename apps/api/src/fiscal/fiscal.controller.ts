import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { FISCAL_MODULES, ROLES, type FiscalModule } from '@vendeya/shared';
import { Roles } from '../common/decorators';
import { WRITE_ROLES } from '../accounting/accounting.util';
import { FiscalProfileService } from './fiscal-profile.service';

/**
 * Datos fiscales unificados del negocio y de sus sedes. Lectura: cualquier miembro del comercio (el cajero solo el resumen). Escritura: dueño,
 * administrador y contador (auditado). Sin función de plan: los usa la facturación, la contabilidad y el POS.
 * Ver docs/facturacion.md, docs/contabilidad.md, docs/impuestos.md y el contrato fiscal-unificado-api.md.
 */
@ApiTags('fiscal')
@Controller('fiscal')
export class FiscalController {
  constructor(private readonly fiscal: FiscalProfileService) {}

  @Get('business')
  business() {
    return this.fiscal.businessView();
  }

  @Roles(...WRITE_ROLES)
  @Put('business')
  putBusiness(@Body() body: unknown) {
    return this.fiscal.updateBusiness(body, 'USER');
  }

  /** Confirmación de la periodicidad del IVA (sugerida por ingresos del año anterior). */
  @Get('business/periodicity')
  periodicity(@Query('year') year?: string) {
    return this.fiscal.suggestion(/^\d{4}$/.test(year ?? '') ? Number(year) : undefined);
  }

  @Roles(...WRITE_ROLES)
  @Post('business/periodicity')
  @HttpCode(200)
  async confirmPeriodicity(@Body() body: unknown) {
    await this.fiscal.confirmPeriodicity(body);
    return this.fiscal.businessView();
  }

  @Get('locations')
  locations() {
    return this.fiscal.locations();
  }

  @Get('locations/:id')
  location(@Param('id', ParseUUIDPipe) id: string) {
    return this.fiscal.location(id);
  }

  @Roles(...WRITE_ROLES)
  @Put('locations/:id')
  putLocation(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.fiscal.updateLocation(id, body, 'USER');
  }

  /** Resumen de solo lectura (también para el cajero: el POS muestra los datos del emisor). */
  @Roles(...ROLES)
  @Get('summary')
  summary() {
    return this.fiscal.summary();
  }

  @Get('missing')
  async missing(@Query('module') module?: string) {
    const m = (FISCAL_MODULES as readonly string[]).includes(module ?? '') ? (module as FiscalModule) : undefined;
    return { module: m ?? null, items: await this.fiscal.missing(m) };
  }

  @Get('conflicts')
  conflicts() {
    return this.fiscal.conflicts();
  }

  @Roles(...WRITE_ROLES)
  @Post('conflicts/review')
  @HttpCode(200)
  review(@Body() body: unknown) {
    return this.fiscal.reviewConflicts(body);
  }

  @Roles(...WRITE_ROLES)
  @Post('wizard/complete')
  @HttpCode(200)
  wizard() {
    return this.fiscal.completeWizard();
  }

  /** Actividades CIIU de los municipios cargados (búsqueda por código o texto; con la tarifa si se indica la ciudad). */
  @Get('ciiu')
  ciiu(@Query('q') q?: string, @Query('cityCode') cityCode?: string) {
    return this.fiscal.ciiu(q?.slice(0, 60), cityCode);
  }

  /** Tarifa de ICA sugerida por municipio y actividad. */
  @Get('ica-rate')
  icaRate(@Query('cityCode') cityCode?: string, @Query('ciiu') ciiu?: string) {
    return this.fiscal.suggestedIcaRate(/^\d{5}$/.test(cityCode ?? '') ? cityCode! : null, ciiu && /^[0-9A-Z]{3,6}$/i.test(ciiu) ? ciiu.toUpperCase() : null, null, null);
  }
}
