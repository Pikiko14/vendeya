import { Injectable } from '@nestjs/common';
import type { MunicipalTaxParams, TaxFormDefinition as TaxFormRow, TaxNationalParams, TaxYearParams } from '@prisma/client';
import {
  dueDateFor,
  formForPeriod,
  MUNICIPALITIES,
  municipalTaxConfigSchema,
  parseTaxPeriod,
  TAX_FORMS,
  TAX_MESSAGES,
  taxCalendarEntrySchema,
  taxFormDefinitionSchema,
  taxNationalConfigSchema,
  taxYearConfigSchema,
  type MunicipalTaxConfig,
  type TaxCalendarEntry,
  type TaxFormCode,
  type TaxFormDefinition,
  type TaxNationalConfig,
  type TaxObligation,
  type TaxYearConfig,
} from '@vendeya/shared';
import { AuditService } from '../audit/audit.service';
import { seedTaxParams, seedTaxParamsB } from '../plans/plan-bootstrap';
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

const toMunicipal = (r: MunicipalTaxParams): MunicipalTaxConfig & { updatedAt: Date } => ({
  ...(r.config as Omit<MunicipalTaxConfig, 'cityCode' | 'year' | 'name' | 'calendar' | 'source' | 'verified' | 'notes'>),
  cityCode: r.cityCode,
  year: r.year,
  name: r.name,
  calendar: (r.calendar ?? []) as MunicipalTaxConfig['calendar'],
  source: r.source,
  verified: r.verified,
  notes: r.notes,
  updatedAt: r.updatedAt,
});

const toNational = (r: TaxNationalParams): TaxNationalConfig & { updatedAt: Date } => ({
  ...(r.config as Omit<TaxNationalConfig, 'year' | 'calendar' | 'source' | 'verified' | 'notes'>),
  year: r.year,
  calendar: (r.calendar ?? []) as TaxCalendarEntry[],
  source: r.source,
  verified: r.verified,
  notes: r.notes,
  updatedAt: r.updatedAt,
});

const toForm = (r: TaxFormRow): TaxFormDefinition & { updatedAt: Date } => ({
  form: r.form as TaxFormCode,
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
    await seedTaxParamsB(this.prisma.system);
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
  async formFor(form: TaxFormCode, firstMonth: string) {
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
    // INC y bolsas: mismas fechas que el IVA bimestral (calendario DIAN). SIMPLE e IVA anual: parámetros de la parte B.
    if (obligation === 'SIMPLE_ANTICIPO' || obligation === 'SIMPLE_ANUAL' || (obligation === 'IVA' && period.kind === 'YEAR')) {
      const kind = obligation === 'IVA' ? 'IVA_ANUAL' : obligation;
      return dueDateFor(await this.national(period.year), kind, periodKey, p.nit, p.granContribuyente);
    }
    const kind = obligation === 'RETENCION' ? 'RETENCION' : period.kind === 'BIMESTER' ? 'IVA_BIMESTRAL' : 'IVA_CUATRIMESTRAL';
    return dueDateFor(await this.yearConfig(period.year), kind, periodKey, p.nit, p.granContribuyente);
  }

  // ───── Parte B: municipios y parámetros nacionales ─────

  /** Parámetros de una ciudad para un año (null si no están cargados). */
  async municipal(cityCode: string, year: number): Promise<MunicipalTaxConfig | null> {
    await this.ensureSeeded();
    const r = await this.prisma.system.municipalTaxParams.findUnique({ where: { cityCode_year: { cityCode, year } } });
    return r ? toMunicipal(r) : null;
  }

  /** Ciudades cargadas (las de un año o las de todos los años). */
  async municipalities(year?: number) {
    await this.ensureSeeded();
    const rows = await this.prisma.system.municipalTaxParams.findMany({ where: year ? { year } : {}, orderBy: [{ cityCode: 'asc' }, { year: 'asc' }] });
    return rows.map((r) => {
      const c = toMunicipal(r);
      return {
        cityCode: c.cityCode,
        year: c.year,
        name: c.name,
        department: c.department,
        researched: c.researched,
        verified: c.verified,
        activities: c.ica.activities.length,
        calendarEntries: c.calendar.length,
        reteIca: c.reteIca ? { mode: c.reteIca.mode, flatPerMil: c.reteIca.flatPerMil ?? null, periodicity: c.reteIca.periodicity } : null,
        source: c.source,
        notes: c.notes ?? null,
        updatedAt: c.updatedAt,
      };
    });
  }

  /** Nombre de una ciudad (cargada o conocida). */
  async cityName(cityCode: string): Promise<string> {
    const known = MUNICIPALITIES.find((m) => m.code === cityCode);
    if (known) return known.name;
    const r = await this.prisma.system.municipalTaxParams.findFirst({ where: { cityCode }, select: { name: true } });
    return r?.name ?? `Municipio ${cityCode}`;
  }

  /** Parámetros nacionales de la parte B (bolsas, INC, SIMPLE) del año. */
  async national(year: number): Promise<TaxNationalConfig | null> {
    await this.ensureSeeded();
    const r = await this.prisma.system.taxNationalParams.findUnique({ where: { year } });
    return r ? toNational(r) : null;
  }

  async listNational() {
    await this.ensureSeeded();
    return (await this.prisma.system.taxNationalParams.findMany({ orderBy: { year: 'asc' } })).map(toNational);
  }

  /** Reemplaza los parámetros de una ciudad y año (tarifas, regímenes, calendario, formularios). Auditado. */
  async putMunicipal(cityCode: string, year: number, body: unknown) {
    if (!/^\d{5}$/.test(cityCode)) taxBad('Código DANE inválido (5 dígitos)', 'INVALID_CITY');
    if (!Number.isInteger(year) || year < 2020 || year > 2100) taxBad('Año inválido', 'INVALID_YEAR');
    const dto = municipalTaxConfigSchema.parse(body);
    const before = await this.prisma.system.municipalTaxParams.findUnique({ where: { cityCode_year: { cityCode, year } } });
    const { name, calendar, source, verified, notes, ...rest } = dto;
    const data = { name, config: rest as never, calendar: calendar as never, source, verified, notes: notes ?? null };
    await this.prisma.system.municipalTaxParams.upsert({ where: { cityCode_year: { cityCode, year } }, create: { cityCode, year, ...data }, update: data });
    await this.audit.log('platform.tax_municipal', 'MunicipalTaxParams', `${cityCode}/${year}`, before ? toMunicipal(before) : null, { cityCode, year, ...dto });
    return this.municipal(cityCode, year);
  }

  /** Reemplaza los parámetros nacionales de la parte B de un año (bolsas, INC, SIMPLE y su calendario). Auditado. */
  async putNational(year: number, body: unknown) {
    if (!Number.isInteger(year) || year < 2020 || year > 2100) taxBad('Año inválido', 'INVALID_YEAR');
    const dto = taxNationalConfigSchema.parse(body);
    const calendar = dto.calendar.map((e) => taxCalendarEntrySchema.parse(e));
    const before = await this.prisma.system.taxNationalParams.findUnique({ where: { year } });
    const { source, verified, notes, calendar: _c, ...rest } = dto;
    const data = { config: rest as never, calendar: calendar as never, source, verified, notes: notes ?? null };
    await this.prisma.system.taxNationalParams.upsert({ where: { year }, create: { year, ...data }, update: data });
    await this.audit.log('platform.tax_national', 'TaxNationalParams', String(year), before ? toNational(before) : null, { year, ...dto, calendar });
    return this.national(year);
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
    if (!(TAX_FORMS as readonly string[]).includes(form)) taxBad(`Formulario inválido (${TAX_FORMS.join(', ')})`, 'INVALID_FORM');
    if (!/^[\w.-]{1,20}$/.test(version)) taxBad('Versión inválida', 'INVALID_VERSION');
    const dto = taxFormDefinitionSchema.parse(body);
    const before = await this.prisma.system.taxFormDefinition.findUnique({ where: { form_version: { form, version } } });
    const data = { validFrom: dto.validFrom, name: dto.name, rounding: dto.rounding, casillas: dto.casillas as never, source: dto.source, verified: dto.verified, notes: dto.notes ?? null };
    const row = await this.prisma.system.taxFormDefinition.upsert({ where: { form_version: { form, version } }, create: { form, version, ...data }, update: data });
    await this.audit.log('platform.tax_form', 'TaxFormDefinition', `${form}/${version}`, before ? toForm(before) : null, { form, version, ...dto });
    return toForm(row);
  }
}
