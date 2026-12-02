import { Injectable } from '@nestjs/common';
import type { TaxFormDefinition as TaxFormRow, TaxYearParams } from '@prisma/client';
import { dueDateFor, formForPeriod, parseTaxPeriod, TAX_MESSAGES, taxFormDefinitionSchema, taxYearConfigSchema, type TaxCalendarEntry, type TaxFormDefinition, type TaxObligation, type TaxYearConfig } from '@vendeya/shared';
import { AuditService } from '../audit/audit.service';
import { seedTaxParams } from '../plans/plan-bootstrap';
import { PrismaService } from '../prisma/prisma.service';
import { taxBad, taxNotFound } from './taxes.util';

const toConfig = (r: TaxYearParams): TaxYearConfig => ({
  year: r.year,
  ivaBimonthlyThresholdUvt: Number(r.ivaBimonthlyThresholdUvt),
  alertDays: r.alertDays,
  calendar: (r.calendar ?? []) as TaxCalendarEntry[],
  source: r.source,
  verified: r.verified,
  notes: r.notes,
});

const toForm = (r: TaxFormRow): TaxFormDefinition & { updatedAt: Date } => ({
  form: r.form as '300' | '350',
  version: r.version,
  validFrom: r.validFrom,
  name: r.name,
  source: r.source,
  verified: r.verified,
  notes: r.notes,
  rounding: r.rounding,
  casillas: r.casillas as TaxFormDefinition['casillas'],
  updatedAt: r.updatedAt,
});

/**
 * Parámetros de impuestos por año y formularios (tablas globales). Si faltan, se siembran desde shared
 * (TAX_YEAR_DEFAULTS / TAX_FORM_DEFAULTS); la plataforma los edita con auditoría y nunca se pisan.
 */
@Injectable()
export class TaxParamsService {
  private seeded = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private async ensureSeeded() {
    if (this.seeded) return;
    await seedTaxParams(this.prisma.system);
    this.seeded = true;
  }

  async yearConfig(year: number): Promise<TaxYearConfig | null> {
    await this.ensureSeeded();
    const r = await this.prisma.system.taxYearParams.findUnique({ where: { year } });
    return r ? toConfig(r) : null;
  }

  async forms() {
    await this.ensureSeeded();
    return (await this.prisma.system.taxFormDefinition.findMany({ orderBy: [{ form: 'asc' }, { validFrom: 'asc' }] })).map(toForm);
  }

  /** Versión del formulario vigente para el primer mes del periodo (404 FORM_NOT_FOUND si no hay). */
  async formFor(form: '300' | '350', firstMonth: string) {
    const def = formForPeriod(await this.forms(), form, firstMonth);
    if (!def) taxNotFound(TAX_MESSAGES.FORM_NOT_FOUND, 'FORM_NOT_FOUND');
    return def;
  }

  /** UVT del año (FiscalYearParams, editable en /platform/fiscal-years). */
  async uvt(year: number): Promise<number | null> {
    const r = await this.prisma.system.fiscalYearParams.findUnique({ where: { year }, select: { uvt: true } });
    return r?.uvt ?? null;
  }

  /** Vencimiento de un periodo para el NIT del comercio según el calendario del año del periodo. */
  async dueDate(obligation: TaxObligation, periodKey: string, p: { nit: string | null; granContribuyente: boolean }) {
    const period = parseTaxPeriod(periodKey);
    if (!period || !p.nit) return null;
    const kind = obligation === 'RETENCION' ? 'RETENCION' : period.kind === 'BIMESTER' ? 'IVA_BIMESTRAL' : 'IVA_CUATRIMESTRAL';
    return dueDateFor(await this.yearConfig(period.year), kind, periodKey, p.nit, p.granContribuyente);
  }

  // ───── Plataforma ─────

  async listYears() {
    await this.ensureSeeded();
    return (await this.prisma.system.taxYearParams.findMany({ orderBy: { year: 'asc' } })).map((r) => ({ ...toConfig(r), updatedAt: r.updatedAt }));
  }

  async getYear(year: number) {
    const c = await this.yearConfig(year);
    if (!c) taxNotFound(`No hay parámetros de impuestos para ${year}`, 'TAX_YEAR_NOT_FOUND');
    return c;
  }

  /** Reemplaza los parámetros del año (umbral, días de aviso y calendario). Auditado. */
  async putYear(year: number, body: unknown) {
    if (!Number.isInteger(year) || year < 2020 || year > 2100) taxBad('Año inválido', 'INVALID_YEAR');
    const dto = taxYearConfigSchema.parse(body);
    const before = await this.prisma.system.taxYearParams.findUnique({ where: { year } });
    const data = { ivaBimonthlyThresholdUvt: dto.ivaBimonthlyThresholdUvt, alertDays: dto.alertDays, calendar: dto.calendar as never, source: dto.source, verified: dto.verified, notes: dto.notes ?? null };
    await this.prisma.system.taxYearParams.upsert({ where: { year }, create: { year, ...data }, update: data });
    await this.audit.log('platform.tax_params', 'TaxYearParams', String(year), before ? toConfig(before) : null, { year, ...dto });
    return this.getYear(year);
  }

  async putForm(form: string, version: string, body: unknown) {
    if (form !== '300' && form !== '350') taxBad('Formulario inválido (300 o 350)', 'INVALID_FORM');
    if (!/^[\w.-]{1,20}$/.test(version)) taxBad('Versión inválida', 'INVALID_VERSION');
    const dto = taxFormDefinitionSchema.parse(body);
    const before = await this.prisma.system.taxFormDefinition.findUnique({ where: { form_version: { form, version } } });
    const data = { validFrom: dto.validFrom, name: dto.name, rounding: dto.rounding, casillas: dto.casillas as never, source: dto.source, verified: dto.verified, notes: dto.notes ?? null };
    const row = await this.prisma.system.taxFormDefinition.upsert({ where: { form_version: { form, version } }, create: { form, version, ...data }, update: data });
    await this.audit.log('platform.tax_form', 'TaxFormDefinition', `${form}/${version}`, before ? toForm(before) : null, { form, version, ...dto });
    return toForm(row);
  }
}
