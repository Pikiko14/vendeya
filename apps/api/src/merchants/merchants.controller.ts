import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Roles } from '../common/decorators';
import {
  ClosureDto,
  LocationDto,
  MerchantSettingsDto,
  PaymentGatewayDto,
  PaymentMethodsDto,
  SchedulesDto,
  UpdateLocationDto,
  UpdateMerchantDto,
  UpdateZoneDto,
  ZoneDto,
} from './merchants.dto';
import { MerchantsService } from './merchants.service';

@ApiTags('merchant')
@Controller()
export class MerchantsController {
  constructor(private readonly svc: MerchantsService) {}

  @Get('merchant')
  get() {
    return this.svc.get();
  }

  @Roles('OWNER', 'ADMIN')
  @Patch('merchant')
  update(@Body() dto: UpdateMerchantDto) {
    return this.svc.update(dto);
  }

  @Roles('OWNER', 'ADMIN')
  @Put('merchant/payment-methods')
  paymentMethods(@Body() dto: PaymentMethodsDto) {
    return this.svc.setPaymentMethods(dto);
  }

  @Roles('OWNER', 'ADMIN')
  @Put('merchant/settings')
  settings(@Body() dto: MerchantSettingsDto) {
    return this.svc.setSettings(dto);
  }

  @Roles('OWNER')
  @Put('merchant/payment-gateway')
  gateway(@Body() dto: PaymentGatewayDto) {
    return this.svc.setPaymentGateway(dto);
  }

  @Get('holidays')
  holidays(@Query('year', new ParseIntPipe({ optional: true })) year?: number) {
    const y = year && year > 2000 && year < 2100 ? year : new Date().getFullYear();
    return this.svc.holidays(y);
  }

  // Sedes
  @Get('locations')
  locations() {
    return this.svc.listLocations();
  }

  @Get('locations/:id')
  location(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.getLocation(id);
  }

  @Roles('OWNER', 'ADMIN')
  @Post('locations')
  createLocation(@Body() dto: LocationDto) {
    return this.svc.createLocation(dto);
  }

  @Roles('OWNER', 'ADMIN')
  @Patch('locations/:id')
  updateLocation(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateLocationDto) {
    return this.svc.updateLocation(id, dto);
  }

  @Roles('OWNER', 'ADMIN')
  @Delete('locations/:id')
  @HttpCode(204)
  deleteLocation(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.deleteLocation(id);
  }

  @Roles('OWNER', 'ADMIN')
  @Put('locations/:id/schedules')
  schedules(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SchedulesDto) {
    return this.svc.setSchedules(id, dto);
  }

  @Roles('OWNER', 'ADMIN')
  @Post('locations/:id/closures')
  addClosure(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ClosureDto) {
    return this.svc.addClosure(id, dto);
  }

  @Roles('OWNER', 'ADMIN')
  @Delete('locations/:id/closures/:closureId')
  @HttpCode(204)
  removeClosure(@Param('id', ParseUUIDPipe) id: string, @Param('closureId', ParseUUIDPipe) closureId: string) {
    return this.svc.removeClosure(id, closureId);
  }

  // Zonas de entrega
  @Get('zones')
  zones() {
    return this.svc.listZones();
  }

  @Roles('OWNER', 'ADMIN')
  @Post('zones')
  createZone(@Body() dto: ZoneDto) {
    return this.svc.createZone(dto);
  }

  @Roles('OWNER', 'ADMIN')
  @Patch('zones/:id')
  updateZone(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateZoneDto) {
    return this.svc.updateZone(id, dto);
  }

  @Roles('OWNER', 'ADMIN')
  @Delete('zones/:id')
  @HttpCode(204)
  deleteZone(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.deleteZone(id);
  }
}
