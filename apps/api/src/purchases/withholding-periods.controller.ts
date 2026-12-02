import { BadRequestException, Body, Controller, Get, NotFoundException, Param, ParseIntPipe, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { storedWithholdingPeriods, WITHHOLDING_PERIODS, withholdingPeriodsSchema } from '@vendeya/shared';
import { AuditService } from '../audit/audit.service';
import { PlatformAdmin } from '../common/decorators';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Plataforma: línea de tiempo de bases y tarifas de retención de Compras por año (vigencias por fecha,
 * p. ej. el Decreto 0572 de 2025 y su suspensión). Se guarda en FiscalYearParams.withholdingConcepts como
 * `{ periods: [...] }`; los periodos reemplazan a la semilla del código desde su primera fecha del año.
 */
@ApiTags('platform')
@PlatformAdmin()
@Controller('platform/withholding-periods')
export class PlatformWithholdingPeriodsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  @Get(':year')
  async get(@Param('year', ParseIntPipe) year: number) {
    const row = await this.prisma.system.fiscalYearParams.findUnique({ where: { year } });
    const stored = row ? storedWithholdingPeriods(year, row.withholdingConcepts) : null;
    return { year, custom: !!stored, periods: stored ?? WITHHOLDING_PERIODS.filter((p) => p.from.startsWith(`${year}-`)) };
  }

  /** `{ periods: [{ from: 'AAAA-MM-DD', label, source, verified, concepts: [...] }] }` (todos del año de la ruta). */
  @Put(':year')
  async put(@Param('year', ParseIntPipe) year: number, @Body() body: unknown) {
    const dto = withholdingPeriodsSchema.parse(body);
    if (dto.periods.some((p) => !p.from.startsWith(`${year}-`))) throw new BadRequestException({ message: `Los periodos deben ser del año ${year}`, code: 'PERIOD_YEAR_MISMATCH' });
    const row = await this.prisma.system.fiscalYearParams.findUnique({ where: { year } });
    if (!row) throw new NotFoundException({ message: `Primero crea los parámetros del año ${year} (UVT) en /platform/fiscal-years`, code: 'FISCAL_YEAR_NOT_FOUND' });
    const value = { periods: [...dto.periods].sort((a, b) => a.from.localeCompare(b.from)) };
    await this.prisma.system.fiscalYearParams.update({ where: { year }, data: { withholdingConcepts: value as never } });
    await this.audit.log('platform.withholding_periods', 'FiscalYearParams', String(year), row.withholdingConcepts, value);
    return this.get(year);
  }
}
