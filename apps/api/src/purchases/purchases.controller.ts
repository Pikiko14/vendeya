import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query, Res, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { RequireFeature, Roles } from '../common/decorators';
import { uploadOptions } from '../products/products.controller';
import { PayablesService } from './payables.service';
import { PettyCashService } from './petty-cash.service';
import { PurchasesService } from './purchases.service';
import { PETTY_ROLES, READ_ROLES, RECEIVE_ROLES, VIEW_ROLES, WRITE_ROLES } from './purchases.util';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/**
 * Compras y gastos (contabilidad fase 2, planes con la función `accounting`). Montos en pesos enteros.
 * Registran y pagan: dueño, administrador y contador. Consultan: además solo lectura. El bodeguero ve las
 * compras sin costos y confirma la recepción. Caja menor: además su responsable. Ver docs/contabilidad.md.
 */
@ApiTags('purchases')
@RequireFeature('accounting')
@Controller('purchases')
export class PurchasesController {
  constructor(
    private readonly purchases: PurchasesService,
    private readonly payables: PayablesService,
    private readonly petty: PettyCashService,
  ) {}

  // ───── Configuración ─────
  @Roles(...READ_ROLES)
  @Get('settings')
  settings() {
    return this.purchases.settingsView();
  }

  @Roles(...WRITE_ROLES)
  @Put('settings')
  putSettings(@Body() body: unknown) {
    return this.purchases.patchSettings(body);
  }

  /** Unidades de compra de los productos: `?variantIds=uuid,uuid` → [{variantId, productId, baseUnitName, units:[{id,name,factor,isDefault}]}]. */
  @Roles(...WRITE_ROLES)
  @Get('units')
  units(@Query('variantIds') variantIds?: string) {
    return this.purchases.units(variantIds);
  }

  /** Personas activas del equipo (para elegir el responsable de una caja menor): {id, name, role}, sin correos ni teléfonos. */
  @Roles(...WRITE_ROLES)
  @Get('team')
  team() {
    return this.petty.team();
  }

  // ───── Facturas de compra ─────
  @Roles(...VIEW_ROLES)
  @Get('invoices')
  invoices(@Query() q: Record<string, string>) {
    return this.purchases.list(q);
  }

  @Roles(...WRITE_ROLES)
  @Post('invoices/preview')
  @HttpCode(200)
  preview(@Body() body: unknown) {
    return this.purchases.preview(body);
  }

  @Roles(...WRITE_ROLES)
  @Post('invoices')
  createInvoice(@Body() body: unknown) {
    return this.purchases.createInvoice(body);
  }

  @Roles(...READ_ROLES)
  @Get('unlinked-entries')
  unlinkedEntries() {
    return this.purchases.unlinkedEntries();
  }

  @Roles(...WRITE_ROLES)
  @Post('invoices/from-entry/:entryId')
  convert(@Param('entryId', ParseUUIDPipe) entryId: string, @Body() body: unknown) {
    return this.purchases.convertEntry(entryId, body);
  }

  @Roles(...VIEW_ROLES)
  @Get('invoices/:id')
  invoice(@Param('id', ParseUUIDPipe) id: string) {
    return this.purchases.get(id);
  }

  @Roles(...RECEIVE_ROLES)
  @Post('invoices/:id/receive')
  @HttpCode(200)
  receive(@Param('id', ParseUUIDPipe) id: string) {
    return this.purchases.receive(id);
  }

  @Roles(...WRITE_ROLES)
  @Post('invoices/:id/void')
  @HttpCode(200)
  void(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.purchases.void(id, body);
  }

  @Roles(...WRITE_ROLES)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('invoices/:id/attachments')
  @UseInterceptors(FileInterceptor('file', uploadOptions(5 * 1024 * 1024)))
  attach(@Param('id', ParseUUIDPipe) id: string, @UploadedFile() file?: Express.Multer.File) {
    return this.purchases.attach(id, file);
  }

  // ───── Notas crédito / devoluciones ─────
  @Roles(...READ_ROLES)
  @Get('credit-notes')
  creditNotes(@Query() q: Record<string, string>) {
    return this.purchases.creditNotes(q);
  }

  @Roles(...WRITE_ROLES)
  @Post('credit-notes')
  createCreditNote(@Body() body: unknown) {
    return this.purchases.createCreditNote(body);
  }

  @Roles(...READ_ROLES)
  @Get('credit-notes/:id')
  creditNote(@Param('id', ParseUUIDPipe) id: string) {
    return this.purchases.creditNoteView(id);
  }

  // ───── Gastos ─────
  @Roles(...READ_ROLES)
  @Get('expenses')
  expenses(@Query() q: Record<string, string>) {
    return this.purchases.expenses(q);
  }

  @Roles(...WRITE_ROLES)
  @Post('expenses')
  createExpense(@Body() body: unknown) {
    return this.purchases.createExpense(body);
  }

  /** Borrador desde la foto del recibo (solo con la función `ai` del plan). Nunca registra. */
  @Roles(...WRITE_ROLES)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('expenses/ai-draft')
  @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', uploadOptions(5 * 1024 * 1024)))
  expenseDraft(@UploadedFile() file?: Express.Multer.File) {
    return this.purchases.expenseDraftFromPhoto(file);
  }

  // ───── Cuentas por pagar y pagos ─────
  @Roles(...READ_ROLES)
  @Get('payables')
  payablesList(@Query() q: Record<string, string>) {
    return this.payables.payables(q);
  }

  @Roles(...READ_ROLES)
  @Get('payables/:thirdPartyId')
  payablesSupplier(@Param('thirdPartyId', ParseUUIDPipe) id: string) {
    return this.payables.supplier(id);
  }

  @Roles(...READ_ROLES)
  @Get('payments')
  paymentsList(@Query() q: Record<string, string>) {
    return this.payables.payments(q);
  }

  @Roles(...WRITE_ROLES)
  @Post('payments')
  pay(@Body() body: unknown) {
    return this.payables.pay(body);
  }

  @Roles(...READ_ROLES)
  @Get('payments/:id')
  payment(@Param('id', ParseUUIDPipe) id: string) {
    return this.payables.payment(id);
  }

  @Roles(...WRITE_ROLES)
  @Post('payments/:id/void')
  @HttpCode(200)
  voidPayment(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.payables.voidPayment(id, body);
  }

  @Roles(...READ_ROLES)
  @Get('aging')
  async aging(@Res({ passthrough: true }) res: Response, @Query() q: Record<string, string>) {
    if (q.format !== 'xlsx') return this.payables.aging(q);
    const out = await this.payables.agingXlsx(q);
    res.set({ 'Content-Type': XLSX, 'Content-Disposition': `attachment; filename="${out.name.replace(/[^\w.-]/g, '_')}.xlsx"` });
    return new StreamableFile(out.buffer);
  }

  // ───── Caja menor ─────
  @Roles(...PETTY_ROLES)
  @Get('petty-cash/funds')
  funds() {
    return this.petty.funds();
  }

  @Roles(...WRITE_ROLES)
  @Post('petty-cash/funds')
  createFund(@Body() body: unknown) {
    return this.petty.createFund(body);
  }

  @Roles(...PETTY_ROLES)
  @Get('petty-cash/funds/:id')
  fund(@Param('id', ParseUUIDPipe) id: string) {
    return this.petty.fund(id);
  }

  @Roles(...WRITE_ROLES)
  @Patch('petty-cash/funds/:id')
  updateFund(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.petty.updateFund(id, body);
  }

  @Roles(...PETTY_ROLES)
  @Post('petty-cash/funds/:id/expenses')
  addPettyExpense(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.petty.addExpense(id, body);
  }

  @Roles(...WRITE_ROLES)
  @Post('petty-cash/funds/:id/reimburse')
  @HttpCode(200)
  reimburse(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.petty.reimburse(id, body);
  }

  @Roles(...PETTY_ROLES)
  @Post('petty-cash/funds/:id/count')
  @HttpCode(200)
  countFund(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.petty.count(id, body);
  }

  @Roles(...PETTY_ROLES)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('petty-cash/movements/:id/attachments')
  @UseInterceptors(FileInterceptor('file', uploadOptions(5 * 1024 * 1024)))
  attachPetty(@Param('id', ParseUUIDPipe) id: string, @UploadedFile() file?: Express.Multer.File) {
    return this.petty.attach(id, file);
  }
}
