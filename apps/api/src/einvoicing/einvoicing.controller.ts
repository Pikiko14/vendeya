import { Body, Controller, Delete, Get, Headers, HttpCode, Injectable, NotFoundException, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Put, Query, Req, Res, StreamableFile } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import { Worker } from 'bullmq';
import type { Request, Response } from 'express';
import { runAsMerchant } from '../common/context';
import { PlatformAdmin, Public, RequireFeature, Roles } from '../common/decorators';
import { QUEUES, type redisConnection } from '../common/queues';
import { env } from '../config/env';
import { StorageService } from '../storage/storage.service';
import { WorkerExtension } from '../worker/worker-extensions';
import { EInvoicingDeliveryService } from './einvoicing-delivery.service';
import { EInvoicingReportsService } from './einvoicing-reports.service';
import { EInvoicingSettingsService } from './einvoicing-settings.service';
import type { ProviderWebhookEvent } from './einvoicing.port';
import { sendSchema } from './einvoicing.schemas';
import { EInvoicingService } from './einvoicing.service';
import { signWebhook } from './simulated.provider';

/** Lectura: dueño, administrador, contador y solo lectura. */
const READ = ['OWNER', 'ADMIN', 'ACCOUNTANT', 'READONLY'] as const;
/** Emisión, notas y envío: dueño, administrador y contador. */
const EMIT = ['OWNER', 'ADMIN', 'ACCOUNTANT'] as const;
/** Configuración fiscal y resoluciones: dueño y administrador. */
const CONFIG = ['OWNER', 'ADMIN'] as const;

@ApiTags('einvoicing')
@RequireFeature('eInvoicing')
@Controller('einvoicing')
export class EInvoicingController {
  constructor(
    private readonly settings: EInvoicingSettingsService,
    private readonly docs: EInvoicingService,
    private readonly delivery: EInvoicingDeliveryService,
    private readonly reports: EInvoicingReportsService,
  ) {}

  // ───── Configuración ─────
  @Roles(...READ)
  @Get('settings')
  getSettings() {
    return this.settings.settings();
  }

  @Roles(...CONFIG)
  @Put('settings')
  putSettings(@Body() body: unknown) {
    return this.settings.updateSettings(body);
  }

  /** Credenciales del proveedor: solo el propietario. */
  @Roles('OWNER')
  @Put('settings/provider')
  putProvider(@Body() body: unknown) {
    return this.settings.updateProvider(body);
  }

  @Roles(...CONFIG)
  @Patch('enablement/:step')
  enablement(@Param('step') step: string, @Body() body: unknown) {
    return this.settings.updateEnablement(step, body);
  }

  @Roles(...CONFIG)
  @Throttle({ default: { limit: 10, ttl: 3_600_000 } })
  @Post('enablement/test-set')
  testSet() {
    return this.settings.runTestSet();
  }

  @Roles(...READ)
  @Get('resolutions')
  resolutions() {
    return this.settings.resolutions();
  }

  @Roles(...CONFIG)
  @Post('resolutions')
  createResolution(@Body() body: unknown) {
    return this.settings.createResolution(body);
  }

  @Roles(...CONFIG)
  @Post('resolutions/:id/activate')
  activate(@Param('id', ParseUUIDPipe) id: string) {
    return this.settings.activateResolution(id);
  }

  @Roles(...READ)
  @Get('fiscal-years')
  fiscalYears() {
    return this.settings.fiscalYears();
  }

  // ───── Datos fiscales del cliente ─────
  @Roles(...READ, 'SELLER')
  @Get('customers/:id/fiscal')
  customerFiscal(@Param('id', ParseUUIDPipe) id: string) {
    return this.settings.getCustomerFiscal(id);
  }

  @Roles(...EMIT)
  @Put('customers/:id/fiscal')
  putCustomerFiscal(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.settings.putCustomerFiscal(id, body);
  }

  // ───── Documentos ─────
  @Roles(...EMIT)
  @Post('invoices/preview')
  @HttpCode(200)
  preview(@Body() body: unknown) {
    return this.docs.preview(body);
  }

  @Roles(...EMIT)
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Post('invoices')
  emit(@Body() body: unknown, @Headers('idempotency-key') key?: string) {
    return this.docs.emit(body, key);
  }

  @Roles(...READ)
  @Get('invoices')
  list(@Query() q: Record<string, string>) {
    return this.docs.list(q);
  }

  @Roles(...READ)
  @Get('invoices/:id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.docs.detail(id);
  }

  /** Los documentos emitidos son inmutables: cualquier intento de edición o borrado responde 409. */
  @Roles(...EMIT)
  @Patch('invoices/:id')
  edit(@Param('id', ParseUUIDPipe) _id: string) {
    return this.docs.rejectEdit();
  }

  @Roles(...EMIT)
  @Put('invoices/:id')
  replace(@Param('id', ParseUUIDPipe) _id: string) {
    return this.docs.rejectEdit();
  }

  @Roles(...EMIT)
  @Delete('invoices/:id')
  remove(@Param('id', ParseUUIDPipe) _id: string) {
    return this.docs.rejectEdit();
  }

  @Roles(...EMIT)
  @Post('invoices/:id/retry')
  retry(@Param('id', ParseUUIDPipe) id: string) {
    return this.docs.retry(id);
  }

  @Roles(...READ)
  @Get('invoices/:id/pdf')
  pdf(@Param('id', ParseUUIDPipe) id: string) {
    return this.delivery.pdfUrl(id);
  }

  @Roles(...READ)
  @Get('invoices/:id/xml')
  xml(@Param('id', ParseUUIDPipe) id: string) {
    return this.delivery.xmlUrl(id);
  }

  @Roles(...EMIT)
  @Throttle({ default: { limit: 30, ttl: 3_600_000 } })
  @Post('invoices/:id/send')
  @HttpCode(200)
  async send(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    await this.settings.assertPlan();
    const dto = sendSchema.parse(body ?? {});
    return this.delivery.send(id, dto);
  }

  @Roles(...EMIT)
  @Post('invoices/:id/credit-notes')
  creditNote(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @Headers('idempotency-key') key?: string) {
    return this.docs.creditNote(id, body, key);
  }

  @Roles(...EMIT)
  @Post('invoices/:id/debit-notes')
  debitNote(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @Headers('idempotency-key') key?: string) {
    return this.docs.debitNote(id, body, key);
  }

  // ───── Reportes ─────
  @Roles(...READ)
  @Get('reports')
  report(@Query('from') from?: string, @Query('to') to?: string) {
    return this.reports.summary(from, to);
  }

  @Roles(...EMIT)
  @Throttle({ default: { limit: 20, ttl: 3_600_000 } })
  @Get('reports/export')
  async export(@Res({ passthrough: true }) res: Response, @Query('from') from?: string, @Query('to') to?: string) {
    const { buffer, f, t } = await this.reports.exportExcel(from, to);
    res.set({ 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="facturacion-${f}-${t}.xlsx"` });
    return new StreamableFile(buffer);
  }
}

/** Webhook del proveedor tecnológico (público; firma HMAC-SHA256 + timestamp, anti-replay, idempotente). */
@ApiTags('webhooks')
@Public()
@SkipThrottle()
@Controller('webhooks/einvoicing')
export class EInvoicingWebhookController {
  constructor(private readonly docs: EInvoicingService) {}

  @Post()
  @HttpCode(200)
  handle(@Req() req: Request & { rawBody?: Buffer }) {
    return this.docs.handleWebhook(req.rawBody, req.headers);
  }
}

/** Enlace firmado de corta duración (WhatsApp/Chat) → redirige a la URL firmada del PDF. */
@ApiTags('public')
@Public()
@Controller('public/einvoices')
export class PublicEInvoiceLinkController {
  constructor(
    private readonly delivery: EInvoicingDeliveryService,
    private readonly storage: StorageService,
  ) {}

  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Get(':token')
  async open(@Param('token') token: string, @Res() res: Response) {
    const ref = this.delivery.verifyLink(token);
    if (!ref) throw new NotFoundException('Enlace inválido o vencido');
    const url = await runAsMerchant(ref.merchantId, async () => {
      if (ref.kind === 'xml') return (await this.delivery.xmlUrl(ref.documentId)).url;
      const key = await this.delivery.ensurePdf(ref.documentId);
      return this.storage.signedUrl(key, 'private');
    });
    res.redirect(302, url!);
  }
}

/** Plataforma: parámetros tributarios por año (UVT, bases y tarifas de retención). */
@ApiTags('platform')
@PlatformAdmin()
@Controller('platform/fiscal-years')
export class PlatformFiscalYearsController {
  constructor(private readonly settings: EInvoicingSettingsService) {}

  @Get()
  list() {
    return this.settings.fiscalYears();
  }

  @Put(':year')
  put(@Param('year', ParseIntPipe) year: number, @Body() body: unknown) {
    return this.settings.upsertFiscalYear(year, body);
  }
}

/** Worker: envío al proveedor (reintentos con backoff exponencial), acuses simulados y tareas programadas. */
@Injectable()
export class EInvoicingWorkerExtension implements WorkerExtension {
  constructor(private readonly docs: EInvoicingService) {}

  workers(connection: ReturnType<typeof redisConnection>) {
    return [
      new Worker(
        QUEUES.einvoicing,
        async (job) => {
          if (job.name === 'send') {
            const { merchantId, documentId } = job.data as { merchantId: string; documentId: string };
            return this.docs.processSend(merchantId, documentId, { attemptsMade: job.attemptsMade, maxAttempts: job.opts.attempts ?? 1 });
          }
          if (job.name === 'simulated-webhook') {
            // El acuse simulado entra por el MISMO camino que un webhook real (firma verificada).
            const body = JSON.stringify((job.data as { event: ProviderWebhookEvent }).event);
            return this.docs.handleWebhook(Buffer.from(body), signWebhook(env().EINVOICING_WEBHOOK_SECRET, body));
          }
          return undefined;
        },
        { connection, concurrency: 5 },
      ),
    ];
  }

  /** Diario (2:30 a. m., con candado distribuido): alertas de numeración por agotarse o vencer. */
  async nightly() {
    await this.docs.resolutionAlerts();
  }

  /** Cada 5 minutos: reencola documentos en contingencia y concilia acuses perdidos. */
  async every5min() {
    await this.docs.sweep();
  }
}
