import { Injectable } from '@nestjs/common';
import { FISCAL_PANEL_ROUTES, IVA_PERIODICITIES, nitCheckDigit, taxProfileSchema, type IvaPeriodicity } from '@vendeya/shared';
import { AuditService } from '../audit/audit.service';
import { requireMerchantId } from '../common/context';
import { FiscalProfileService, matchCityCode } from '../fiscal/fiscal-profile.service';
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
  /** De dónde salió cada dato en los datos fiscales unificados (EINVOICING, TAXES, PURCHASES, USER…) o MERCHANT (registro del comercio). */
  sources: Record<string, string>;
};

/**
 * Perfil tributario: vista de Impuestos sobre los datos fiscales unificados (FiscalProfileService). Aquí solo quedan
 * los ajustes operativos de Impuestos (correos de aviso y certificados automáticos en TaxProfile). Los cambios de
 * NIT, tipo de persona, gran contribuyente, responsable de IVA y ciudad van a los datos unificados.
 */
@Injectable()
export class TaxProfileService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly params: TaxParamsService,
    private readonly audit: AuditService,
    private readonly fiscal: FiscalProfileService,
  ) {}

  async resolved(): Promise<ResolvedTaxProfile> {
    const [b, tp, merchant] = await Promise.all([
      this.fiscal.business(),
      this.prisma.db.taxProfile.findFirst({ select: { notifyEmails: true, autoCertificates: true } }),
      this.prisma.db.merchant.findFirst({ select: { name: true, legalId: true, legalIdType: true, city: true, email: true } }),
    ]);
    const sources: Record<string, string> = {};
    const from = (field: string, v: unknown) => {
      if (v !== null && v !== undefined && v !== '') sources[field] = b.sources[field] ?? 'FISCAL';
    };
    const merchantNit = merchant?.legalIdType === 'NIT' ? merchant?.legalId?.split('-')[0]?.replace(/\D/g, '') || null : null;
    let nit = b.idType && b.idType !== 'NIT' ? null : b.nit;
    from('nit', nit);
    if (!nit && merchantNit) {
      nit = merchantNit;
      sources.nit = 'MERCHANT';
    }
    from('personType', b.personType);
    from('granContribuyente', b.granContribuyente || null);
    from('responsableIva', b.responsableIva);
    let city = b.cityName;
    from('city', city);
    if (!city && merchant?.city) {
      city = merchant.city;
      sources.city = 'MERCHANT';
    }
    const missing: string[] = [];
    if (!nit) missing.push('nit');
    if (!b.personType) missing.push('personType');
    const resp = b.effectiveResponsableIva;
    let periodicity = b.ivaPeriodicity;
    const confirmed = !!periodicity;
    if (!periodicity && resp) periodicity = (await this.suggestion()).periodicity;
    return {
      personType: b.personType,
      nit,
      dv: nit ? nitCheckDigit(nit) : null,
      name: b.legalName ?? merchant?.name ?? 'Comercio',
      address: b.address,
      city,
      email: b.billingEmail ?? merchant?.email ?? null,
      granContribuyente: b.granContribuyente,
      responsableIva: resp,
      withholdingAgent: b.withholdingAgent,
      reteIvaAgent: b.reteIvaAgent,
      periodicity: resp ? periodicity : null,
      periodicityConfirmed: confirmed,
      periodicityYear: b.periodicityYear,
      autoCertificates: tp?.autoCertificates ?? true,
      notifyEmails: tp?.notifyEmails ?? [],
      complete: missing.length === 0,
      missing,
      sources,
    };
  }

  /** Ingresos brutos de un año según la contabilidad (cuentas 41 sin 4175 devoluciones). */
  grossIncome(year: number) {
    return this.fiscal.grossIncome(year);
  }

  /** Periodicidad sugerida para un año (la lógica vive en los datos fiscales unificados). */
  suggestion(yearParam?: number, override?: number) {
    return this.fiscal.suggestion(yearParam, override);
  }

  async view() {
    const [p, suggestion, b] = await Promise.all([this.resolved(), this.suggestion(), this.fiscal.business()]);
    const row = await this.prisma.db.taxProfile.findFirst();
    return {
      ...p,
      periodicityLabel: p.periodicity ? IVA_PERIODICITIES[p.periodicity].friendly : null,
      periodicityConfirmedAt: b.periodicityConfirmedAt,
      periodicityBasis: b.periodicityBasis,
      suggestion,
      /** Los datos fiscales se editan en Configuración → Datos fiscales (`PUT /fiscal/business`). */
      fiscalEditUrl: FISCAL_PANEL_ROUTES.business,
      stored: {
        personType: b.personType,
        nit: b.idType && b.idType !== 'NIT' ? null : b.nit,
        granContribuyente: b.granContribuyente,
        responsableIva: b.responsableIva,
        withholdingCity: b.cityName,
        notifyEmails: row?.notifyEmails ?? [],
        autoCertificates: row?.autoCertificates ?? true,
      },
    };
  }

  /**
   * Formulario anterior del perfil (compatibilidad por una versión): los datos fiscales pasan a los datos unificados;
   * los correos de aviso y los certificados automáticos se quedan en Impuestos.
   */
  async update(body: unknown) {
    const dto = taxProfileSchema.parse(body);
    const { notifyEmails, autoCertificates, personType, nit, granContribuyente, responsableIva, withholdingCity } = dto;
    const fiscal: Record<string, unknown> = {};
    if (personType !== undefined) fiscal.personType = personType;
    if (nit !== undefined) Object.assign(fiscal, { nit, idType: 'NIT' });
    if (responsableIva !== undefined) fiscal.responsableIva = responsableIva;
    if (granContribuyente !== undefined) {
      const b = await this.fiscal.business();
      const resp = b.responsibilities.filter((r) => r !== 'O-13');
      fiscal.responsibilities = granContribuyente ? [...resp, 'O-13'] : resp;
    }
    if (withholdingCity !== undefined) {
      fiscal.cityName = withholdingCity;
      const code = matchCityCode(withholdingCity);
      if (code) fiscal.cityCode = code;
    }
    const before = await this.prisma.db.taxProfile.findFirst({ select: { notifyEmails: true, autoCertificates: true } });
    if (Object.keys(fiscal).length) await this.fiscal.patchBusiness(fiscal, 'TAXES');
    const ops: Record<string, unknown> = {};
    if (notifyEmails !== undefined) ops.notifyEmails = notifyEmails;
    if (autoCertificates !== undefined) ops.autoCertificates = autoCertificates;
    if (Object.keys(ops).length) await this.prisma.db.taxProfile.upsert({ where: { merchantId: requireMerchantId() }, create: ops as never, update: ops });
    // Rastro del formulario de Impuestos (el cambio de cada dato fiscal queda además en fiscal.business_update).
    await this.audit.log('taxes.profile', 'TaxProfile', requireMerchantId(), before, { ...dto, fiscalFields: Object.keys(fiscal) });
    return this.view();
  }

  /** El contador confirma (o cambia) la periodicidad del IVA: se guarda en los datos fiscales unificados. Auditado. */
  async confirmPeriodicity(body: unknown) {
    await this.fiscal.confirmPeriodicity(body, 'taxes.periodicity');
    return this.view();
  }
}
