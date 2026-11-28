import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { RequireFeature, Roles } from '../common/decorators';
import { PageQueryDto } from '../common/pagination';
import {
  AdjustmentDto,
  CountCreateDto,
  CountItemsDto,
  EntryDto,
  MinStockDto,
  MovementQueryDto,
  StockQueryDto,
  SupplierDto,
  TransferDto,
} from './inventory.dto';
import { InventoryService } from './inventory.service';

const STOCK = ['OWNER', 'ADMIN', 'WAREHOUSE'] as const;

@ApiTags('inventory')
@Controller('inventory')
export class InventoryController {
  constructor(private readonly svc: InventoryService) {}

  @Get('stock')
  stock(@Query() q: StockQueryDto) {
    return this.svc.stock(q);
  }

  @Roles(...STOCK)
  @Put('stock/:variantId/:locationId/min')
  min(@Param('variantId', ParseUUIDPipe) v: string, @Param('locationId', ParseUUIDPipe) l: string, @Body() dto: MinStockDto) {
    return this.svc.setMinStock(v, l, dto.minStock);
  }

  @Get('movements')
  movements(@Query() q: MovementQueryDto) {
    return this.svc.movements(q);
  }

  @Get('lookup')
  lookup(@Query('code') code: string) {
    if (!code || !/^[0-9A-Za-z._-]{2,40}$/.test(code)) throw new BadRequestException('Código inválido');
    return this.svc.lookup(code);
  }

  @Get('alerts')
  alerts() {
    return this.svc.alerts();
  }

  @Get('expiring')
  expiring(@Query('days') days?: string) {
    const d = Math.min(Math.max(Number(days) || 30, 1), 365);
    return this.svc.expiringLots(d);
  }

  @Roles('OWNER', 'ADMIN')
  @Get('reconcile')
  reconcile() {
    return this.svc.reconcile();
  }

  // Proveedores
  @Get('suppliers')
  suppliers() {
    return this.svc.suppliers();
  }

  @Roles(...STOCK)
  @Post('suppliers')
  createSupplier(@Body() dto: SupplierDto) {
    return this.svc.createSupplier(dto);
  }

  @Roles(...STOCK)
  @Patch('suppliers/:id')
  updateSupplier(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SupplierDto) {
    return this.svc.updateSupplier(id, dto);
  }

  @Roles('OWNER', 'ADMIN')
  @Delete('suppliers/:id')
  @HttpCode(204)
  deleteSupplier(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.deleteSupplier(id);
  }

  // Entradas
  @Get('entries')
  entries(@Query() q: PageQueryDto) {
    return this.svc.entries(q);
  }

  @Get('entries/:id')
  entry(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.getEntry(id);
  }

  @Roles(...STOCK)
  @Post('entries')
  createEntry(@Body() dto: EntryDto) {
    return this.svc.createEntry(dto);
  }

  // Ajustes
  @Get('adjustments')
  adjustments(@Query('status') status?: string) {
    return this.svc.adjustments(status && ['PENDING', 'APPROVED', 'REJECTED'].includes(status) ? status : undefined);
  }

  @Roles(...STOCK)
  @Post('adjustments')
  adjust(@Body() dto: AdjustmentDto) {
    return this.svc.createAdjustment(dto);
  }

  @Roles('OWNER', 'ADMIN')
  @Post('adjustments/:id/approve')
  approve(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.decideAdjustment(id, true);
  }

  @Roles('OWNER', 'ADMIN')
  @Post('adjustments/:id/reject')
  reject(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.decideAdjustment(id, false);
  }

  // Traslados (Pro+)
  @RequireFeature('transfers')
  @Get('transfers')
  transfers(@Query('status') status?: string) {
    return this.svc.transfers(status && ['IN_TRANSIT', 'RECEIVED', 'CANCELLED'].includes(status) ? status : undefined);
  }

  @RequireFeature('transfers')
  @Get('transfers/:id')
  transfer(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.getTransfer(id);
  }

  @Roles(...STOCK)
  @RequireFeature('transfers')
  @Post('transfers')
  createTransfer(@Body() dto: TransferDto) {
    return this.svc.createTransfer(dto);
  }

  @Roles(...STOCK)
  @RequireFeature('transfers')
  @Post('transfers/:id/receive')
  receive(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.receiveTransfer(id);
  }

  @Roles(...STOCK)
  @RequireFeature('transfers')
  @Post('transfers/:id/cancel')
  cancel(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.cancelTransfer(id);
  }

  // Conteos (Pro+)
  @RequireFeature('stockCounts')
  @Get('counts')
  counts() {
    return this.svc.counts();
  }

  @RequireFeature('stockCounts')
  @Get('counts/:id')
  count(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.getCount(id);
  }

  @Roles(...STOCK)
  @RequireFeature('stockCounts')
  @Post('counts')
  createCount(@Body() dto: CountCreateDto) {
    return this.svc.createCount(dto);
  }

  @Roles(...STOCK)
  @RequireFeature('stockCounts')
  @Put('counts/:id/items')
  countItems(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CountItemsDto) {
    return this.svc.setCountItems(id, dto);
  }

  @Roles(...STOCK)
  @RequireFeature('stockCounts')
  @Post('counts/:id/close')
  closeCount(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.closeCount(id);
  }
}
