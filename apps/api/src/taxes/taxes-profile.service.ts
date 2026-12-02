import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { IVA_PERIODICITIES, nitCheckDigit, periodicityConfirmSchema, suggestIvaPeriodicity, taxProfileSchema, type IvaPeriodicity, type PeriodicitySuggestion } from '@vendeya/shared';
import { dayStart } from '../accounting/accounting.util';
import { AuditService } from '../audit/audit.service';
import { ctx, requireMerchantId } from '../common/context';
import { PrismaService } from '../prisma/prisma.service';
import { TaxParamsService } from './taxes-params.service';

export type ResolvedTaxProfile = {
  personType: 'NATURAL' | 'JURIDICA' | null;
  nit: string | null;
  dv: number | null;
  name: string;
  address: string | null;
  city: string | null;
  email: string | null;
  granContribuyente: boolean;
  responsableIva: boolean;
  withholdingAgent: boolean;
  reteIvaAgent: boolean;
  /** Periodicidad que se usa: la confirmada por el contador o, si no hay, la sugerida. */
  periodicity: IvaPeriodicity | null;
  periodicityConfirmed: boolean;
  periodicityYear: number | null;
  autoCertificates: boolean;
  notifyEmails: string[];
  complete: boolean;
  missing: string[];
  /** De dónde salió cada dato: TAX_PROFILE (Impuestos), EINVOICING (Facturación), PURCHASES (Compras), MERCHANT. */
  sources: Record<string, string>;
};

type Party = { personType?: string; idType?: string; idNumber?: string; dv?: number; name?: string; address?: string; cityCode?: string; email?: string; regime?: string; responsibilities?: string[] };

/** Perfil tributario: datos propios de Impuestos con respaldo en Facturación electrónica y Compras. */
@Injectable()
export class TaxProfileService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly params: TaxParamsService,
    private readonly audit: AuditService,
  ) {}

  async resolved(): Promise<ResolvedTaxProfile> {
    const [tp, fiscal, purchase, merchant] = await Promise.all([
      this.prisma.db.taxProfile.findFirst(),
      this.prisma.db.fiscalProfile.findFirst(),
      this.prisma.db.purchaseSettings.findFirst(),
      this.prisma.db.merchant.findFirst({ select: { name: true, legalId: true, legalIdType: true, city: true, email: true } }),
    ]);
    const party = (fiscal?.party ?? {}) as Party;
    const sources: Record<string, string> = {};
    const pick = <T>(field: string, ...opts: Array<[T | null | undefined, string]>): T | null => {
      for (const [v, src] of opts) if (v !== null && v !== undefined && v !== '') {
        sources[field] = src;
        return v;
      }
      return null;
    };
    const partyNit = party.idType === 'NIT' ? party.idNumber : undefined;
    const nit = pick<string>('nit', [tp?.nit, 'TAX_PROFILE'], [partyNit, 'EINVOICING'], [merchant?.legalIdType === 'NIT' ? merchant?.legalId?.replace(/\D/g, '') : undefined, 'MERCHANT']);
    const personType = pick<'NATURAL' | 'JURIDICA'>('personType', [tp?.personType as 'NATURAL' | 'JURIDICA' | null, 'TAX_PROFILE'], [party.personType as 'NATURAL' | 'JURIDICA' | undefined, 'EINVOICING']);
    const responsibilities = fiscal?.responsibilities?.length ? fiscal.responsibilities : (party.responsibilities ?? []);
    const gran = pick<boolean>('granContribuyente', [tp?.granContribuyente, 'TAX_PROFILE'], [fiscal ? responsibilities.includes('O-13') : null, 'EINVOICING']) ?? false;
    const regime = fiscal?.regime ?? party.regime;
    const resp = pick<boolean>('responsableIva', [tp?.responsableIva, 'TAX_PROFILE'], [fiscal ? regime === 'RESPONSABLE_IVA' : null, 'EINVOICING'], [purchase?.ivaDeductible, 'PURCHASES']) ?? true;
    const city = pick<string>('city', [tp?.withholdingCity, 'TAX_PROFILE'], [merchant?.city, 'MERCHANT']);
    const missing: string[] = [];
    if (!nit) missing.push('nit');
    if (!personType) missing.push('personType');
    let periodicity = (tp?.ivaPeriodicity as IvaPeriodicity | null) ?? null;
    const confirmed = !!periodicity;
    if (!periodicity && resp) periodicity = (await this.suggestion()).periodicity;
    return {
      personType,
      nit,
      dv: nit ? nitCheckDigit(nit) : null,
      name: party.name ?? merchant?.name ?? 'Comercio',
      address: party.address ?? null,
      city,
      email: party.email ?? merchant?.email ?? null,
      granContribuyente: gran,
      responsableIva: resp,
      withholdingAgent: purchase?.withholdingAgent ?? false,
      reteIvaAgent: purchase?.reteIvaAgent ?? false,
      periodicity: resp ? periodicity : null,
      periodicityConfirmed: confirmed,
      periodicityYear: tp?.periodicityYear ?? null,
      autoCertificates: tp?.autoCertificates ?? true,
      notifyEmails: tp?.notifyEmails ?? [],
      complete: missing.length === 0,
      missing,
      sources,
    };
  }

  /** Ingresos brutos de un año según la contabilidad (cuentas 41 sin 4175 devoluciones). */
  async grossIncome(year: number) {
    const m = requireMerchantId();
    const gte = dayStart(`${year}-01-01`);
    const lt = dayStart(`${year + 1}-01-01`);
    const [[row], settings] = await Promise.all([
      this.prisma.tx((tx) =>
        tx.$queryRaw<Array<{ t: bigint | null }>>`
          SELECT coalesce(sum(e.credit - e.debit), 0)::bigint AS t
          FROM "AccountingEntry" e JOIN "AccountingVoucher" v ON v.id = e."voucherId" JOIN "AccountingAccount" a ON a.id = e."accountId"
          WHERE e."merchantId" = ${m}::uuid AND v.status = 'POSTED' AND e.date >= ${gte} AND e.date < ${lt}
            AND a.code LIKE '41%' AND a.code NOT LIKE '4175%'`,
      ),
      this.prisma.db.accountingSettings.findFirst({ select: { startDate: true } }),
    ]);
    const complete = !!settings?.startDate && settings.startDate <= gte;
    return { year, amount: Number(row?.t ?? 0), complete };
  }

  /** Periodicidad sugerida para un año: ingresos del año anterior vs. umbral (UVT del año anterior). */
  async suggestion(yearParam?: number, override?: number): Promise<PeriodicitySuggestion & { year: number; uvt: number | null; thresholdUvt: number | null; incomeComplete: boolean; incomeSource: 'ACCOUNTING' | 'ACCOUNTANT'; verified: boolean }> {
    const year = yearParam ?? Number(new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 4));
    const [cfg, uvt, income, tp, fiscal] = await Promise.all([
      this.params.yearConfig(year),
      this.params.uvt(year - 1),
      this.grossIncome(year - 1),
      this.prisma.db.taxProfile.findFirst(),
      this.prisma.db.fiscalProfile.findFirst({ select: { responsibilities: true } }),
    ]);
    const gran = tp?.granContribuyente ?? fiscal?.responsibilities?.includes('O-13') ?? false;
    const thresholdUvt = cfg?.ivaBimonthlyThresholdUvt ?? null;
    const grossIncomePrevYear = override ?? income.amount;
    const s = thresholdUvt && uvt ? suggestIvaPeriodicity({ grossIncomePrevYear, uvtPrevYear: uvt, thresholdUvt, granContribuyente: gran }) : { periodicity: gran ? 'BIMESTRAL' : 'CUATRIMESTRAL', reason: 'Faltan la UVT o el umbral del año: se sugiere según si eres gran contribuyente. Confírmalo con tu contador.', thresholdPesos: 0, grossIncome: grossIncomePrevYear } as PeriodicitySuggestion;
    return { ...s, year, uvt, thresholdUvt, incomeComplete: override !== undefined || income.complete, incomeSource: override !== undefined ? 'ACCOUNTANT' : 'ACCOUNTING', verified: !!cfg?.verified };
  }

  async view() {
    const [p, suggestion] = await Promise.all([this.resolved(), this.suggestion()]);
    const row = await this.prisma.db.taxProfile.findFirst();
    return {
      ...p,
      periodicityLabel: p.periodicity ? IVA_PERIODICITIES[p.periodicity].friendly : null,
      periodicityConfirmedAt: row?.periodicityConfirmedAt ?? null,
      periodicityBasis: row?.periodicityBasis ?? null,
      suggestion,
      stored: row
        ? { personType: row.personType, nit: row.nit, granContribuyente: row.granContribuyente, responsableIva: row.responsableIva, withholdingCity: row.withholdingCity, notifyEmails: row.notifyEmails, autoCertificates: row.autoCertificates }
        : null,
    };
  }

  async update(body: unknown) {
    const dto = taxProfileSchema.parse(body);
    const before = await this.prisma.db.taxProfile.findFirst();
    await this.prisma.db.taxProfile.upsert({ where: { merchantId: requireMerchantId() }, create: { ...dto } as never, update: { ...dto } });
    await this.audit.log('taxes.profile', 'TaxProfile', requireMerchantId(), before, dto);
    return this.view();
  }

  /** El contador confirma (o cambia) la periodicidad del IVA. Auditado con la base del cálculo. */
  async confirmPeriodicity(body: unknown) {
    const dto = periodicityConfirmSchema.parse(body);
    const s = await this.suggestion(dto.year, dto.previousYearGrossIncome);
    const before = await this.prisma.db.taxProfile.findFirst();
    const basis = { suggested: s.periodicity, grossIncome: s.grossIncome, uvt: s.uvt, thresholdUvt: s.thresholdUvt, thresholdPesos: s.thresholdPesos, incomeSource: s.incomeSource, reason: dto.reason ?? null, suggestionReason: s.reason } as Prisma.InputJsonValue;
    const data = { ivaPeriodicity: dto.periodicity, periodicityYear: s.year, periodicityConfirmedAt: new Date(), periodicityConfirmedById: ctx().userId ?? null, periodicityBasis: basis };
    await this.prisma.db.taxProfile.upsert({ where: { merchantId: requireMerchantId() }, create: data as never, update: data });
    await this.audit.log('taxes.periodicity', 'TaxProfile', requireMerchantId(), before ? { ivaPeriodicity: before.ivaPeriodicity, periodicityYear: before.periodicityYear } : null, { ...data, differsFromSuggestion: dto.periodicity !== s.periodicity });
    return this.view();
  }
}
