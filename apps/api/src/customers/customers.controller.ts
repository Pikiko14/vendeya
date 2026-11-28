import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Res, StreamableFile } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { Roles } from '../common/decorators';
import { ConsentDto, CustomerDto, CustomerQueryDto, CustomersService, UpdateCustomerDto } from './customers.service';

@ApiTags('customers')
@Controller('customers')
export class CustomersController {
  constructor(private readonly svc: CustomersService) {}

  @Get()
  list(@Query() q: CustomerQueryDto) {
    return this.svc.list(q);
  }

  @Roles('OWNER', 'ADMIN')
  @Throttle({ default: { limit: 10, ttl: 3_600_000 } })
  @Get('export')
  async exportExcel(@Query('full') full: string | undefined, @Res({ passthrough: true }) res: Response) {
    res.set({ 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': 'attachment; filename="clientes.xlsx"' });
    return new StreamableFile(await this.svc.exportExcel(full === 'true'));
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.get(id);
  }

  @Roles('OWNER', 'ADMIN', 'SELLER', 'CHAT_AGENT')
  @Post()
  create(@Body() dto: CustomerDto) {
    return this.svc.create(dto);
  }

  @Roles('OWNER', 'ADMIN', 'SELLER', 'CHAT_AGENT')
  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateCustomerDto) {
    return this.svc.update(id, dto);
  }

  @Roles('OWNER', 'ADMIN')
  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.remove(id);
  }

  @Roles('OWNER', 'ADMIN', 'SELLER', 'CHAT_AGENT')
  @Post(':id/consents')
  consent(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ConsentDto) {
    return this.svc.setConsent(id, dto);
  }

  /** Ley 1581 — derecho de consulta. */
  @Roles('OWNER', 'ADMIN')
  @Throttle({ default: { limit: 20, ttl: 3_600_000 } })
  @Get(':id/data-export')
  exportData(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.exportData(id);
  }

  /** Ley 1581 — derecho de supresión. */
  @Roles('OWNER', 'ADMIN')
  @Post(':id/anonymize')
  anonymize(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.anonymize(id);
  }
}
