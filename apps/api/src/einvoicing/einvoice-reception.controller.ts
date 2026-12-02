import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post, Query, UploadedFile, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { RequireFeature, Roles } from '../common/decorators';
import { EInvoiceReceptionService } from './einvoice-reception.service';
import { RECEPTION_LIMITS } from './reception-parser';
import { SupportDocumentsService } from './support-documents.service';

/** Lectura: dueño, administrador, contador y solo lectura. */
const READ = ['OWNER', 'ADMIN', 'ACCOUNTANT', 'READONLY'] as const;
/** Escritura (cargar facturas, eventos RADIAN, documento soporte): dueño, administrador y contador. */
const WRITE = ['OWNER', 'ADMIN', 'ACCOUNTANT'] as const;

/** Tope de multer = el del ZIP (5 MB); el XML suelto se limita a 2 MB en el parser. */
const single = { limits: { fileSize: RECEPTION_LIMITS.zipBytes, files: 1, fields: 5, parts: 6 } };
const MAX_BULK = 10;
const bulk = { limits: { fileSize: RECEPTION_LIMITS.zipBytes, files: MAX_BULK, fields: 5, parts: MAX_BULK + 5 } };

/**
 * Facturas electrónicas RECIBIDAS de proveedores (compras) y eventos RADIAN.
 * Plan: la recepción la valida el servicio (Facturación electrónica O Contabilidad); los eventos RADIAN
 * exigen Facturación electrónica (se transmiten a la DIAN por el proveedor tecnológico).
 */
@ApiTags('einvoicing')
@Controller('einvoicing/received')
export class EInvoiceReceptionController {
  constructor(private readonly reception: EInvoiceReceptionService) {}

  @Roles(...WRITE)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post('upload')
  @UseInterceptors(FileInterceptor('file', single))
  upload(@UploadedFile() file?: Express.Multer.File) {
    return this.reception.upload(file);
  }

  @Roles(...WRITE)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('upload/bulk')
  @HttpCode(200)
  @UseInterceptors(FilesInterceptor('files', MAX_BULK, bulk))
  uploadBulk(@UploadedFiles() files?: Express.Multer.File[]) {
    return this.reception.uploadMany(files);
  }

  @Roles(...READ)
  @Get()
  list(@Query() q: Record<string, string>) {
    return this.reception.list(q);
  }

  @Roles(...READ)
  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.reception.detail(id);
  }

  @Roles(...READ)
  @Get(':id/original')
  original(@Param('id', ParseUUIDPipe) id: string) {
    return this.reception.originalUrl(id);
  }

  @Roles(...WRITE)
  @RequireFeature('eInvoicing')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post(':id/events')
  event(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.reception.sendEvent(id, body);
  }
}

/** Documento soporte en adquisiciones a no obligados a facturar y nota de ajuste (plan: Facturación electrónica). */
@ApiTags('einvoicing')
@RequireFeature('eInvoicing')
@Controller('einvoicing/support-documents')
export class SupportDocumentsController {
  constructor(private readonly support: SupportDocumentsService) {}

  @Roles(...READ)
  @Get('readiness')
  readiness() {
    return this.support.readiness();
  }

  @Roles(...WRITE)
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Post()
  create(@Body() body: unknown, @Headers('idempotency-key') key?: string) {
    return this.support.create(body, key);
  }

  @Roles(...READ)
  @Get()
  list(@Query() q: Record<string, string>) {
    return this.support.list(q);
  }

  @Roles(...READ)
  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.support.detail(id);
  }

  @Roles(...READ)
  @Get(':id/pdf')
  pdf(@Param('id', ParseUUIDPipe) id: string) {
    return this.support.pdfUrl(id);
  }

  @Roles(...READ)
  @Get(':id/xml')
  xml(@Param('id', ParseUUIDPipe) id: string) {
    return this.support.xmlUrl(id);
  }

  @Roles(...WRITE)
  @Post(':id/retry')
  retry(@Param('id', ParseUUIDPipe) id: string) {
    return this.support.retry(id);
  }

  @Roles(...WRITE)
  @Post(':id/adjustment-notes')
  adjustment(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @Headers('idempotency-key') key?: string) {
    return this.support.adjustmentNote(id, body, key);
  }
}
