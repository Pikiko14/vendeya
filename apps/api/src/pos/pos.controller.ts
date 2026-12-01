import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query, Res, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { uploadOptions } from '../products/products.controller';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { RequireFeature, Roles } from '../common/decorators';
import { PosReportsService } from './pos-reports.service';
import { PosSalesService } from './pos-sales.service';
import { PosSessionsService } from './pos-sessions.service';
import { PosSupervisorService } from './pos-supervisor.service';
import { PosSyncService } from './pos-sync.service';
import { ADMIN_ROLES, REPORT_ROLES, SELL_ROLES } from './pos.schemas';
import { PosService } from './pos.service';

/**
 * Punto de venta (planes Pro y Distribuidor). Dinero en pesos enteros. Ver docs/pos.md.
 * El cajero (CASHIER) solo entra a estos endpoints y solo a las cajas de sus sedes.
 */
@ApiTags('pos')
@RequireFeature('pos')
@Controller('pos')
export class PosController {
  constructor(
    private readonly pos: PosService,
    private readonly sessions: PosSessionsService,
    private readonly sales: PosSalesService,
    private readonly supervisor: PosSupervisorService,
    private readonly syncer: PosSyncService,
    private readonly reports: PosReportsService,
  ) {}

  // ───── Cajas y configuración ─────
  @Roles(...SELL_ROLES, 'ACCOUNTANT', 'READONLY')
  @Get('registers')
  registers() {
    return this.pos.listRegisters();
  }

  @Roles(...ADMIN_ROLES)
  @Post('registers')
  createRegister(@Body() body: unknown) {
    return this.pos.createRegister(body);
  }

  @Roles(...ADMIN_ROLES)
  @Patch('registers/:id')
  updateRegister(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.pos.updateRegister(id, body);
  }

  @Roles(...SELL_ROLES, 'ACCOUNTANT', 'READONLY')
  @Get('settings')
  settings() {
    return this.pos.settingsView();
  }

  @Roles(...ADMIN_ROLES)
  @Put('settings')
  updateSettings(@Body() body: unknown) {
    return this.pos.updateSettings(body);
  }

  /** Igual que PUT: actualización parcial (lo usa el panel). */
  @Roles(...ADMIN_ROLES)
  @Patch('settings')
  patchSettings(@Body() body: unknown) {
    return this.pos.updateSettings(body);
  }

  @Roles(...SELL_ROLES)
  @Get('catalog')
  catalog(@Query('locationId', ParseUUIDPipe) locationId: string) {
    return this.pos.catalog(locationId);
  }

  @Roles(...SELL_ROLES)
  @Get('customers')
  customers(@Query('q') q?: string) {
    return this.pos.customers(q);
  }

  @Roles(...SELL_ROLES)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post('customers')
  createCustomer(@Body() body: unknown) {
    return this.pos.createCustomer(body);
  }

  // ───── Turnos ─────
  /** Foto del comprobante de un movimiento de caja (en línea). */
  @Roles(...SELL_ROLES)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('uploads')
  @UseInterceptors(FileInterceptor('file', uploadOptions(5 * 1024 * 1024)))
  uploadReceipt(@UploadedFile() file?: Express.Multer.File) {
    return this.pos.uploadReceipt(file?.buffer);
  }

  @Roles(...SELL_ROLES)
  @Post('sessions/open')
  open(@Body() body: unknown) {
    return this.sessions.open(body);
  }

  @Roles(...SELL_ROLES)
  @Get('sessions/current')
  current(@Query('deviceId') deviceId?: string) {
    return this.sessions.current(deviceId && /^[a-zA-Z0-9-]{8,64}$/.test(deviceId) ? deviceId : undefined);
  }

  @Roles(...SELL_ROLES)
  @Post('sessions/:clientId/movements')
  movement(@Param('clientId', ParseUUIDPipe) clientId: string, @Body() body: unknown) {
    return this.sessions.movement(clientId, body);
  }

  @Roles(...SELL_ROLES)
  @Post('sessions/:clientId/close')
  @HttpCode(200)
  close(@Param('clientId', ParseUUIDPipe) clientId: string, @Body() body: unknown) {
    return this.sessions.close(clientId, body);
  }

  /** Turnos (lectura): el cajero/vendedor ve solo los suyos; supervisores, contador y solo lectura, todos. */
  @Roles(...SELL_ROLES, 'ACCOUNTANT', 'READONLY')
  @Get('sessions')
  listSessions(@Query() q: Record<string, string>) {
    return this.sessions.list(q);
  }

  @Roles(...SELL_ROLES, 'ACCOUNTANT', 'READONLY')
  /** Ventas del turno (panel del POS): búsqueda y filtro por medio de pago; netos sin anuladas. */
  @Roles(...SELL_ROLES, 'ACCOUNTANT', 'READONLY')
  @Get('sessions/:clientId/sales')
  sessionSales(@Param('clientId', ParseUUIDPipe) clientId: string, @Query() q: Record<string, unknown>) {
    return this.sales.sessionSales(clientId, q);
  }

  @Get('sessions/:id')
  session(@Param('id', ParseUUIDPipe) id: string) {
    return this.sessions.detail(id);
  }

  @Roles(...SELL_ROLES, 'ACCOUNTANT', 'READONLY')
  @Get('sessions/:id/z-report')
  zReport(@Param('id', ParseUUIDPipe) id: string) {
    return this.sessions.zReport(id);
  }

  // ───── Ventas ─────
  @Roles(...SELL_ROLES)
  @Throttle({ default: { limit: 300, ttl: 60_000 } })
  @Post('sales')
  sale(@Body() body: unknown) {
    return this.sales.create(body);
  }

  @Roles(...SELL_ROLES, 'ACCOUNTANT', 'READONLY')
  @Get('sales/:id/receipt')
  receipt(@Param('id', ParseUUIDPipe) id: string) {
    return this.sales.receipt(id);
  }

  @Roles(...SELL_ROLES)
  @Post('sales/:id/void')
  @HttpCode(200)
  void(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.sales.void(id, body);
  }

  @Roles(...SELL_ROLES)
  @Throttle({ default: { limit: 30, ttl: 3_600_000 } })
  @Post('sales/:id/send')
  @HttpCode(200)
  send(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.sales.send(id, body);
  }

  // ───── Sincronización offline ─────
  @Roles(...SELL_ROLES)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post('sync')
  @HttpCode(200)
  sync(@Body() body: unknown) {
    return this.syncer.sync(body);
  }

  // ───── Supervisor ─────
  @Roles(...ADMIN_ROLES)
  @Post('supervisor/pin')
  @HttpCode(200)
  setPin(@Body() body: unknown) {
    return this.supervisor.setPin(body);
  }

  @Roles(...SELL_ROLES)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('supervisor/approve')
  @HttpCode(200)
  approve(@Body() body: unknown) {
    return this.supervisor.approve(body);
  }

  // ───── Reportes ─────
  @Roles(...REPORT_ROLES)
  @Get('reports')
  report(@Query() q: Record<string, string>) {
    return this.reports.summary(q);
  }

  @Roles(...REPORT_ROLES)
  @Throttle({ default: { limit: 20, ttl: 3_600_000 } })
  @Get('reports/export')
  async export(@Res({ passthrough: true }) res: Response, @Query() q: Record<string, string>) {
    const { buffer, from, to } = await this.reports.exportExcel(q);
    res.set({ 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="pos-${from}-${to}.xlsx"` });
    return new StreamableFile(buffer);
  }
}
