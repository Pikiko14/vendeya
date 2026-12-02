import type { PrismaClient } from '@prisma/client';
import { MUNICIPAL_TAX_DEFAULTS, TAX_FORM_DEFAULTS, TAX_FORM_DEFAULTS_B, TAX_NATIONAL_DEFAULTS, TAX_YEAR_DEFAULTS } from '@vendeya/shared';
import { DEFAULT_PLATFORM_SETTINGS, FISCAL_YEAR_DEFAULTS, PLAN_DEFAULTS } from './plan-defaults';

/** Crea/actualiza planes y configuración de plataforma (idempotente). Solo con cliente de sistema. */
export async function bootstrapPlans(sys: PrismaClient, opts: { overwrite?: boolean } = {}) {
  for (const p of PLAN_DEFAULTS) {
    const exists = await sys.plan.findUnique({ where: { code: p.code } });
    if (!exists) await sys.plan.create({ data: { ...p, features: [...p.features] } });
    else if (opts.overwrite) await sys.plan.update({ where: { code: p.code }, data: { ...p, features: [...p.features] } });
  }
  for (const [key, value] of Object.entries(DEFAULT_PLATFORM_SETTINGS)) {
    await sys.platformSetting.upsert({ where: { key }, create: { key, value }, update: {} });
  }
  // Parámetros tributarios por año (facturación electrónica): solo se crean si faltan; nunca se pisan
  // los valores que la plataforma ya verificó/editó.
  for (const y of FISCAL_YEAR_DEFAULTS) {
    await sys.fiscalYearParams.upsert({ where: { year: y.year }, create: y, update: {} });
  }
  // Impuestos (fase 3): calendario, umbrales y formularios. Solo se crean si faltan (la plataforma los edita).
  await seedTaxParams(sys);
  await seedTaxParamsB(sys);
}

/** Siembra TaxYearParams y TaxFormDefinition desde shared (idempotente: nunca pisa lo que ya existe). */
export async function seedTaxParams(sys: PrismaClient) {
  for (const y of TAX_YEAR_DEFAULTS) {
    await sys.taxYearParams.upsert({
      where: { year: y.year },
      create: { year: y.year, ivaBimonthlyThresholdUvt: y.ivaBimonthlyThresholdUvt, alertDays: y.alertDays, calendar: y.calendar as never, source: y.source, verified: y.verified, notes: y.notes ?? null },
      update: {},
    });
  }
  for (const f of [...TAX_FORM_DEFAULTS, ...TAX_FORM_DEFAULTS_B]) {
    await sys.taxFormDefinition.upsert({
      where: { form_version: { form: f.form, version: f.version } },
      create: { form: f.form, version: f.version, validFrom: f.validFrom, name: f.name, rounding: f.rounding, casillas: f.casillas as never, source: f.source, verified: f.verified, notes: f.notes ?? null },
      update: {},
    });
  }
}

/**
 * Impuestos parte B: ciudades (ICA/ReteICA) por año y parámetros nacionales (bolsas, INC, SIMPLE). Solo se crean si
 * faltan; nunca pisan lo que la plataforma editó.
 */
export async function seedTaxParamsB(sys: PrismaClient) {
  for (const c of MUNICIPAL_TAX_DEFAULTS) {
    const { cityCode, year, name, calendar, source, verified, notes, ...rest } = c;
    await sys.municipalTaxParams.upsert({ where: { cityCode_year: { cityCode, year } }, create: { cityCode, year, name, config: rest as never, calendar: calendar as never, source, verified, notes: notes ?? null }, update: {} });
  }
  for (const n of TAX_NATIONAL_DEFAULTS) {
    const { year, calendar, source, verified, notes, ...rest } = n;
    await sys.taxNationalParams.upsert({ where: { year }, create: { year, config: rest as never, calendar: calendar as never, source, verified, notes: notes ?? null }, update: {} });
  }
}
