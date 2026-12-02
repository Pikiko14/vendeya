import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, Put, Query, Res, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { TAX_DISCLAIMER, TAX_FORM_DEFAULTS, TAX_OBLIGATIONS } from '@vendeya/shared';
import type { Response } from 'express';
import { PlatformAdmin, RequireFeature, Roles } from '../common/decorators';
import { uploadOptions } from '../products/products.controller';
import { TaxCalendarService } from './taxes-calendar.service';
import { TaxDeclarationsService } from './taxes-declarations.service';
import { XLSX_TYPE } from './taxes-docs';
import { TaxIvaService } from './taxes-iva.service';
import { TaxParamsService } from './taxes-params.service';
import { TaxProfileService } from './taxes-profile.service';
import { TaxWithholdingService } from './taxes-withholding.service';
import { READ_ROLES, WRITE_ROLES } from './taxes.util';

const fileName = (n: string) => n.replace(/[^\w.-]/g, '_');

/**
 * Impuestos (planes Pro y Distribuidor, función `accounting`). Lectura: dueño, administrador, contador y solo
 * lectura. Escritura: dueño, administrador y contador. VendeYa prepara borradores: no presenta declaraciones.
 * Ver docs/impuestos.md y el contrato impuestos-api-A.md.
 */
@ApiTags('taxes')
@RequireFeature('accounting')
@Controller('taxes')
export class TaxesController {
  constructor(
    private readonly profile: TaxProfileService,
    private readonly iva: TaxIvaService,
    private readonly withholding: TaxWithholdingService,
    private readonly declarations: TaxDeclarationsService,
    private readonly calendar: TaxCalendarService,
    private readonly params: TaxParamsService,
  ) {}

  private pdf(res: Response, out: { buffer: Buffer; name: string }) {
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${fileName(out.name)}.pdf"` });
    return new StreamableFile(out.buffer);
  }
  private xlsx(res: Response, out: { buffer: Buffer; name: string }) {
    res.set({ 'Content-Type': XLSX_TYPE, 'Content-Disposition': `attachment; filename="${fileName(out.name)}.xlsx"` });
    return new StreamableFile(out.buffer);
  }

  // ───── Inicio y configuración ─────
  @Roles(...READ_ROLES)
  @Get('home')
  home() {
    return this.calendar.home();
  }

  @Roles(...READ_ROLES)
  @Get('meta')
  meta() {
    return { disclaimer: TAX_DISCLAIMER, obligations: TAX_OBLIGATIONS };
  }

  @Roles(...READ_ROLES)
  @Get('profile')
  getProfile() {
    return this.profile.view();
  }

  @Roles(...WRITE_ROLES)
  @Put('profile')
  putProfile(@Body() body: unknown) {
    return this.profile.update(body);
  }

  @Roles(...READ_ROLES)
  @Get('profile/periodicity-suggestion')
  suggestion(@Query('year') year?: string) {
    return this.profile.suggestion(/^\d{4}$/.test(year ?? '') ? Number(year) : undefined);
  }

  @Roles(...WRITE_ROLES)
  @Post('profile/periodicity')
  @HttpCode(200)
  confirmPeriodicity(@Body() body: unknown) {
    return this.profile.confirmPeriodicity(body);
  }

  // ───── Calendario y avisos ─────
  @Roles(...READ_ROLES)
  @Get('calendar')
  cal(@Query('year') year?: string) {
    return this.calendar.calendar(year);
  }

  @Roles(...READ_ROLES)
  @Get('alerts')
  alerts() {
    return this.calendar.alerts();
  }

  // ───── IVA ─────
  @Roles(...READ_ROLES)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get('iva/:period')
  async ivaLiquidation(@Res({ passthrough: true }) res: Response, @Param('period') period: string, @Query('format') format?: string, @Query('reteIvaPeriods') rp?: string) {
    if (format === 'pdf') return this.pdf(res, await this.iva.pdfFile(period));
    if (format === 'xlsx') return this.xlsx(res, await this.iva.xlsxFile(period));
    const { settlement: _s, ...out } = await this.iva.liquidation(period, { reteIvaPeriods: rp ? rp.split(',').filter(Boolean) : undefined });
    return out;
  }

  // ───── Retención en la fuente ─────
  @Roles(...READ_ROLES)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get('withholding/:period')
  async withholdingLiquidation(@Res({ passthrough: true }) res: Response, @Param('period') period: string, @Query('format') format?: string) {
    if (format === 'pdf') return this.pdf(res, await this.withholding.pdfFile(period));
    if (format === 'xlsx') return this.xlsx(res, await this.withholding.xlsxFile(period));
    return this.withholding.liquidation(period);
  }

  // ───── Certificados ─────
  @Roles(...READ_ROLES)
  @Get('certificates')
  certificates(@Query('kind') kind = 'RETEFUENTE', @Query('period') period?: string) {
    return this.withholding.certificateCandidates(kind === 'RETEIVA' ? 'RETEIVA' : 'RETEFUENTE', period ?? String(new Date().getFullYear()));
  }

  @Roles(...READ_ROLES)
  @Get('certificates/log')
  certificateLog(@Query('thirdPartyId') thirdPartyId?: string) {
    return this.withholding.certificateLog(thirdPartyId);
  }

  @Roles(...READ_ROLES)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get('certificates/:thirdPartyId')
  async certificate(@Res({ passthrough: true }) res: Response, @Param('thirdPartyId') thirdPartyId: string, @Query('kind') kind?: string, @Query('period') period?: string, @Query('format') format?: string) {
    if (format === 'pdf') return this.pdf(res, await this.withholding.certificateFile({ thirdPartyId, kind, period }));
    return this.withholding.certificate({ thirdPartyId, kind, period });
  }

  @Roles(...WRITE_ROLES)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('certificates/send')
  @HttpCode(200)
  sendCertificate(@Body() body: unknown) {
    return this.withholding.sendCertificate(body);
  }

  // ───── Retenciones que te practicaron ─────
  @Roles(...READ_ROLES)
  @Get('withholdings-suffered')
  async suffered(@Res({ passthrough: true }) res: Response, @Query('period') period?: string, @Query('format') format?: string) {
    if (format === 'xlsx') return this.xlsx(res, await this.withholding.sufferedXlsx(period));
    return this.withholding.suffered(period);
  }

  // ───── Declaraciones ─────
  @Roles(...READ_ROLES)
  @Get('declarations')
  list(@Query() q: Record<string, string>) {
    return this.declarations.list(q);
  }

  @Roles(...READ_ROLES)
  @Get('declarations/:obligation/:period')
  get(@Param('obligation') obligation: string, @Param('period') period: string) {
    return this.declarations.get(obligation, period);
  }

  @Roles(...WRITE_ROLES)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('declarations/:obligation/:period/file')
  @HttpCode(200)
  file(@Param('obligation') obligation: string, @Param('period') period: string, @Body() body: unknown) {
    return this.declarations.file(obligation, period, body);
  }

  @Roles(...WRITE_ROLES)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('declarations/:obligation/:period/pay')
  @HttpCode(200)
  pay(@Param('obligation') obligation: string, @Param('period') period: string, @Body() body: unknown) {
    return this.declarations.pay(obligation, period, body);
  }

  @Roles(...WRITE_ROLES)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('declarations/:obligation/:period/repost')
  @HttpCode(200)
  repost(@Param('obligation') obligation: string, @Param('period') period: string) {
    return this.declarations.repost(obligation, period);
  }

  @Roles(...WRITE_ROLES)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('declarations/:obligation/:period/attachments')
  @UseInterceptors(FileInterceptor('file', uploadOptions(5 * 1024 * 1024)))
  attach(@Param('obligation') obligation: string, @Param('period') period: string, @Body('kind') kind: string | undefined, @UploadedFile() file?: Express.Multer.File) {
    return this.declarations.attach(obligation, period, kind, file);
  }

  @Roles(...READ_ROLES)
  @Get('declarations/:obligation/:period/attachments/:attachmentId')
  attachment(@Param('obligation') obligation: string, @Param('period') period: string, @Param('attachmentId') attachmentId: string) {
    return this.declarations.attachmentUrl(obligation, period, attachmentId);
  }

  // ───── Formularios (definición vigente, solo lectura) ─────
  @Roles(...READ_ROLES)
  @Get('forms')
  forms() {
    return this.params.forms();
  }
}

/** Plataforma: parámetros anuales (umbral, días de aviso, calendario) y formularios 300/350. Auditado. */
@ApiTags('platform')
@PlatformAdmin()
@Controller('platform/tax-params')
export class PlatformTaxParamsController {
  constructor(private readonly params: TaxParamsService) {}

  @Get()
  list() {
    return this.params.listYears();
  }

  @Get('forms')
  async forms() {
    return { forms: await this.params.forms(), defaults: TAX_FORM_DEFAULTS.map((f) => ({ form: f.form, version: f.version })) };
  }

  @Put('forms/:form/:version')
  putForm(@Param('form') form: string, @Param('version') version: string, @Body() body: unknown) {
    return this.params.putForm(form, version, body);
  }

  @Get(':year')
  get(@Param('year', ParseIntPipe) year: number) {
    return this.params.getYear(year);
  }

  @Put(':year')
  put(@Param('year', ParseIntPipe) year: number, @Body() body: unknown) {
    return this.params.putYear(year, body);
  }
}
