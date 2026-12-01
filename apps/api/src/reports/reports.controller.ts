import { BadRequestException, Controller, Get, Injectable, Query, Res, StreamableFile } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { Roles } from '../common/decorators';
import { WorkerExtension } from '../worker/worker-extensions';
import { ReportsService } from './reports.service';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DIMS = ['TOTAL', 'LOCATION', 'CHANNEL', 'PRODUCT', 'SELLER'];

function range(from?: string, to?: string) {
  const t = to && DATE.test(to) ? to : new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);
  const f = from && DATE.test(from) ? from : new Date(new Date(`${t}T00:00:00Z`).getTime() - 29 * 86_400_000).toISOString().slice(0, 10);
  if (f > t) throw new BadRequestException('Rango de fechas inválido');
  if (new Date(t).getTime() - new Date(f).getTime() > 400 * 86_400_000) throw new BadRequestException('Máximo 400 días');
  return { f, t };
}

@ApiTags('reports')
@Roles('OWNER', 'ADMIN', 'READONLY', 'SELLER', 'ACCOUNTANT')
@Controller('reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('dashboard')
  dashboard() {
    return this.reports.dashboard();
  }

  @Get('sales')
  sales(@Query('from') from?: string, @Query('to') to?: string, @Query('by') by = 'TOTAL') {
    const { f, t } = range(from, to);
    if (!DIMS.includes(by)) throw new BadRequestException('Agrupación inválida');
    return this.reports.sales(f, t, by);
  }

  @Get('no-movement')
  noMovement(@Query('days') days?: string) {
    return this.reports.noMovement(Math.min(Math.max(Number(days) || 30, 7), 365));
  }

  @Get('valuation')
  valuation() {
    return this.reports.valuation();
  }

  @Get('funnel')
  funnel(@Query('from') from?: string, @Query('to') to?: string) {
    const { f, t } = range(from, to);
    return this.reports.funnel(f, t);
  }

  @Get('campaigns')
  campaigns() {
    return this.reports.campaigns();
  }

  @Roles('OWNER', 'ADMIN', 'ACCOUNTANT')
  @Throttle({ default: { limit: 20, ttl: 3_600_000 } })
  @Get('export')
  async export(@Res({ passthrough: true }) res: Response, @Query('report') report = 'sales', @Query('from') from?: string, @Query('to') to?: string, @Query('by') by = 'TOTAL') {
    const { f, t } = range(from, to);
    let rows: Array<Record<string, unknown>>;
    if (report === 'sales') rows = (await this.reports.sales(f, t, DIMS.includes(by) ? by : 'TOTAL')) as Array<Record<string, unknown>>;
    else if (report === 'valuation') rows = (await this.reports.valuation()).locations;
    else if (report === 'no-movement') rows = await this.reports.noMovement(30);
    else throw new BadRequestException('Reporte inválido');
    res.set({ 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="reporte-${report}-${f}-${t}.xlsx"` });
    return new StreamableFile(await this.reports.exportExcel(report, rows));
  }
}

@Injectable()
export class ReportsWorkerExtension implements WorkerExtension {
  constructor(private readonly reports: ReportsService) {}
  workers() {
    return [];
  }
  async nightly() {
    await this.reports.nightlyAll();
  }
}
