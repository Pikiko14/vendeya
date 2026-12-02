import { Body, Controller, Delete, Get, HttpCode, Injectable, Logger, Param, ParseUUIDPipe, Patch, Post, Put, Query, Res, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Worker } from 'bullmq';
import type { Response } from 'express';
import { RequireFeature, Roles } from '../common/decorators';
import { QUEUES, QueueService, type redisConnection } from '../common/queues';
import { uploadOptions } from '../products/products.controller';
import type { WorkerExtension } from '../worker/worker-extensions';
import { AccountingPostingService } from './accounting-posting.service';
import { AccountingReportsService } from './accounting-reports.service';
import { AccountingSetupService } from './accounting-setup.service';
import { AccountingVouchersService } from './accounting-vouchers.service';
import { READ_ROLES, REOPEN_ROLES, WRITE_ROLES } from './accounting.util';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/**
 * Contabilidad (planes Pro y Distribuidor). Montos en pesos enteros. Ver docs/contabilidad.md.
 * Lectura: dueño, administrador, contador y solo lectura. Escritura: dueño, administrador y contador.
 * Cajero, vendedor, bodeguero y agente de chat no tienen acceso.
 */
@ApiTags('accounting')
@RequireFeature('accounting')
@Controller('accounting')
export class AccountingController {
  constructor(
    private readonly setup: AccountingSetupService,
    private readonly vouchers: AccountingVouchersService,
    private readonly posting: AccountingPostingService,
    private readonly reports: AccountingReportsService,
  ) {}

  private file(res: Response, out: { buffer: Buffer; name: string }) {
    res.set({ 'Content-Type': XLSX, 'Content-Disposition': `attachment; filename="${out.name.replace(/[^\w.-]/g, '_')}.xlsx"` });
    return new StreamableFile(out.buffer);
  }

  // ───── Configuración ─────
  @Roles(...READ_ROLES)
  @Get('settings')
  settings() {
    return this.setup.settingsView();
  }

  @Roles(...WRITE_ROLES)
  @Post('setup')
  @HttpCode(200)
  async runSetup(@Body() body: unknown) {
    const view = await this.setup.setup(body);
    // Lo que ya pasó desde la fecha de inicio se contabiliza solo (idempotente): el comercio no tiene
    // que saber que existe la contabilización retroactiva para ver su mes completo.
    const startDate = (view as { startDate?: string | null }).startDate;
    const { queued } = startDate ? await this.posting.backfill({ from: startDate }) : { queued: 0 };
    return { ...view, backfillQueued: queued };
  }

  /** La preferencia "Modo contador" también la guarda el usuario de solo lectura (solo cambia su vista). */
  @Roles(...READ_ROLES)
  @Patch('settings')
  async patchSettings(@Body() body: unknown) {
    return this.setup.patchSettings(body);
  }

  @Roles(...READ_ROLES)
  @Get('summary')
  summary(@Query('month') month?: string) {
    return this.reports.summary(month);
  }

  // ───── Plan de cuentas ─────
  @Roles(...READ_ROLES)
  @Get('accounts')
  accounts(@Query() q: Record<string, string>) {
    return this.setup.accounts(q);
  }

  @Roles(...WRITE_ROLES)
  @Post('accounts')
  createAccount(@Body() body: unknown) {
    return this.setup.createAccount(body);
  }

  @Roles(...WRITE_ROLES)
  @Patch('accounts/:id')
  updateAccount(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.setup.updateAccount(id, body);
  }

  @Roles(...WRITE_ROLES)
  @Delete('accounts/:id')
  deleteAccount(@Param('id', ParseUUIDPipe) id: string) {
    return this.setup.deleteAccount(id);
  }

  // ───── Terceros ─────
  @Roles(...READ_ROLES)
  @Get('third-parties')
  thirdParties(@Query() q: Record<string, string>) {
    return this.setup.thirdParties(q);
  }

  @Roles(...WRITE_ROLES)
  @Post('third-parties')
  createThirdParty(@Body() body: unknown) {
    return this.setup.createThirdParty(body);
  }

  @Roles(...WRITE_ROLES)
  @Patch('third-parties/:id')
  updateThirdParty(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.setup.updateThirdParty(id, body);
  }

  // ───── Centros de costo ─────
  @Roles(...READ_ROLES)
  @Get('cost-centers')
  costCenters() {
    return this.setup.costCenters();
  }

  @Roles(...WRITE_ROLES)
  @Post('cost-centers')
  createCostCenter(@Body() body: unknown) {
    return this.setup.createCostCenter(body);
  }

  @Roles(...WRITE_ROLES)
  @Patch('cost-centers/:id')
  updateCostCenter(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.setup.updateCostCenter(id, body);
  }

  // ───── Comprobantes ─────
  @Roles(...READ_ROLES)
  @Get('vouchers')
  listVouchers(@Query() q: Record<string, string>) {
    return this.vouchers.list(q);
  }

  @Roles(...READ_ROLES)
  @Get('vouchers/:id')
  voucher(@Param('id', ParseUUIDPipe) id: string) {
    return this.vouchers.get(id);
  }

  @Roles(...WRITE_ROLES)
  @Post('vouchers')
  createVoucher(@Body() body: unknown) {
    return this.vouchers.create(body);
  }

  @Roles(...WRITE_ROLES)
  @Patch('vouchers/:id')
  updateVoucher(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.vouchers.update(id, body);
  }

  @Roles(...WRITE_ROLES)
  @Post('vouchers/:id/post')
  @HttpCode(200)
  postVoucher(@Param('id', ParseUUIDPipe) id: string) {
    return this.vouchers.post(id);
  }

  @Roles(...WRITE_ROLES)
  @Post('vouchers/:id/reverse')
  @HttpCode(200)
  reverseVoucher(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.vouchers.reverse(id, body);
  }

  @Roles(...WRITE_ROLES)
  @Delete('vouchers/:id')
  deleteVoucher(@Param('id', ParseUUIDPipe) id: string) {
    return this.vouchers.remove(id);
  }

  @Roles(...WRITE_ROLES)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('vouchers/:id/attachments')
  @UseInterceptors(FileInterceptor('file', uploadOptions(5 * 1024 * 1024)))
  attach(@Param('id', ParseUUIDPipe) id: string, @UploadedFile() file?: Express.Multer.File) {
    return this.vouchers.attach(id, file);
  }

  // ───── Periodos ─────
  @Roles(...READ_ROLES)
  @Get('periods')
  periods(@Query('year') year?: string) {
    return this.vouchers.periods(year);
  }

  @Roles(...WRITE_ROLES)
  @Post('periods/:period/close')
  @HttpCode(200)
  closePeriod(@Param('period') period: string) {
    return this.vouchers.close(period);
  }

  @Roles(...REOPEN_ROLES)
  @Post('periods/:period/reopen')
  @HttpCode(200)
  reopenPeriod(@Param('period') period: string, @Body() body: unknown) {
    return this.vouchers.reopen(period, body);
  }

  // ───── Reglas ─────
  @Roles(...READ_ROLES)
  @Get('rules')
  rules() {
    return this.setup.rules();
  }

  @Roles(...WRITE_ROLES)
  @Put('rules')
  putRules(@Body() body: unknown) {
    return this.setup.putRules(body);
  }

  // ───── Contabilización automática ─────
  @Roles(...READ_ROLES)
  @Get('pending')
  pending() {
    return this.posting.pending();
  }

  @Roles(...WRITE_ROLES)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post('pending/:id/retry')
  @HttpCode(200)
  retry(@Param('id', ParseUUIDPipe) id: string) {
    return this.posting.retry(id);
  }

  @Roles(...WRITE_ROLES)
  @Throttle({ default: { limit: 5, ttl: 3_600_000 } })
  @Post('backfill')
  @HttpCode(200)
  backfill(@Body() body: unknown) {
    return this.posting.backfill(body);
  }

  /** Avanzado: reclasificar los ajustes de inventario de un mes abierto (reverso + nuevo, nunca edición). */
  @Roles('OWNER', 'ACCOUNTANT')
  @Throttle({ default: { limit: 10, ttl: 3_600_000 } })
  @Post('reclassify-adjustments')
  @HttpCode(200)
  reclassify(@Body() body: unknown) {
    return this.posting.reclassifyAdjustments(body);
  }

  // ───── Informes ─────
  @Roles(...READ_ROLES)
  @Get('reports/journal')
  async journal(@Res({ passthrough: true }) res: Response, @Query() q: Record<string, string>) {
    return q.format === 'xlsx' ? this.file(res, await this.reports.journalXlsx(q)) : this.reports.journal(q);
  }

  @Roles(...READ_ROLES)
  @Get('reports/ledger')
  async ledger(@Res({ passthrough: true }) res: Response, @Query() q: Record<string, string>) {
    return q.format === 'xlsx' ? this.file(res, await this.reports.ledgerXlsx(q)) : this.reports.ledger(q);
  }

  @Roles(...READ_ROLES)
  @Get('reports/third-party')
  async thirdPartyReport(@Res({ passthrough: true }) res: Response, @Query() q: Record<string, string>) {
    return q.format === 'xlsx' ? this.file(res, await this.reports.thirdPartyXlsx(q)) : this.reports.thirdParty(q);
  }

  @Roles(...READ_ROLES)
  @Get('reports/trial-balance')
  async trialBalance(@Res({ passthrough: true }) res: Response, @Query() q: Record<string, string>) {
    return q.format === 'xlsx' ? this.file(res, await this.reports.trialBalanceXlsx(q)) : this.reports.trialBalance(q);
  }

  @Roles(...READ_ROLES)
  @Throttle({ default: { limit: 30, ttl: 3_600_000 } })
  @Get('export/vouchers.csv')
  async csv(@Res({ passthrough: true }) res: Response, @Query() q: Record<string, string>) {
    const out = await this.reports.vouchersCsv(q);
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${out.name}.csv"` });
    return new StreamableFile(Buffer.from(`﻿${out.csv}`, 'utf8'));
  }
}

/** Consumidor de la cola `accounting` y barrido periódico (trabajo repetible en la misma cola). */
@Injectable()
export class AccountingWorkerExtension implements WorkerExtension {
  private readonly logger = new Logger('AccountingWorker');

  constructor(
    private readonly posting: AccountingPostingService,
    private readonly queues: QueueService,
  ) {}

  workers(connection: ReturnType<typeof redisConnection>) {
    void this.queues
      .queue(QUEUES.accounting)
      .add('sweep', {}, { repeat: { every: 10 * 60_000 }, jobId: 'accounting-sweep', removeOnComplete: 100, removeOnFail: 100 })
      .catch((e: Error) => this.logger.warn(`No se pudo programar el barrido contable: ${e.message}`));
    return [new Worker(QUEUES.accounting, async (job) => this.posting.handleJob(job.name, job.data as Record<string, unknown>), { connection, concurrency: 3 })];
  }
}
