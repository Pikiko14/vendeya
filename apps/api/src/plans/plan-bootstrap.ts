import type { PrismaClient } from '@prisma/client';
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
}
