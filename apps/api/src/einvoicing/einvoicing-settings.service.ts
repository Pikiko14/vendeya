import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { FiscalProfile, NumberingResolution } from '@prisma/client';
import { computeInvoice, ENABLEMENT_STEPS, fiscalPartySchema, fiscalYearParamsSchema, nitCheckDigit, numberingResolutionSchema, type EnablementStep, type FiscalParty } from '@vendeya/shared';
import { randomUUID } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import { ctx, requireMerchantId } from '../common/context';
import { CryptoService } from '../common/crypto.service';
import { FiscalProfileService } from '../fiscal/fiscal-profile.service';
import { QUEUES, QueueService } from '../common/queues';
import { env } from '../config/env';
import { PlansService } from '../plans/plans.service';
import { PrismaService } from '../prisma/prisma.service';
import { markEnablementStep } from './einvoicing-enablement.util';
import { EInvoicingProviderPort, ProviderContext, ProviderCredentials, ProviderWebhookEvent } from './einvoicing.port';
import { enablementSchema, enablementStepSchema, providerSchema, settingsSchema } from './einvoicing.schemas';
import { LiveEInvoicingProvider } from './live.provider';
import { SimulatedEInvoicingProvider } from './simulated.provider';
import type { Environment, PartySnapshot, SoftwareInfo, UblDocument } from './ubl';

/** Fecha de hoy en Colombia (YYYY-MM-DD). */
export const bogotaToday = (now = new Date()) => new Date(now.getTime() - 5 * 3600_000).toISOString().slice(0, 10);
export const dateOnly = (d: Date) => d.toISOString().slice(0, 10);
const DAY = 86_400_000;

/** Software y proveedor por defecto del modo simulado (valores de demostración, no válidos ante la DIAN). */
const SIM_SOFTWARE: SoftwareInfo = { providerNit: '900373115', softwareId: 'a1b2c3d4-sim-vendeya-0001', softwarePin: '12345', technicalKey: null };

/** Proveedores: el simulado entrega los acuses por la cola (mismo endpoint de webhook, firmado). */
@Injectable()
export class EInvoicingProviders {
  readonly simulated: SimulatedEInvoicingProvider;

  constructor(private readonly queues: QueueService) {
    this.simulated = new SimulatedEInvoicingProvider((event) => this.queueSimulatedAck(event));
  }

  private async queueSimulatedAck(event: ProviderWebhookEvent) {
    await this.queues.add(QUEUES.einvoicing, 'simulated-webhook', { event }, { delay: env().EINVOICING_SIM_DELAY_MS, attempts: 6, backoff: { type: 'exponential', delay: 2000 }, jobId: `ack-${event.eventId}` });
  }

  for(profile: Pick<FiscalProfile, 'providerMode' | 'providerName'> | null): EInvoicingProviderPort {
    if (profile?.providerMode === 'live') return new LiveEInvoicingProvider(profile.providerName);
    return this.simulated;
  }
}

export type ResolutionView = ReturnType<EInvoicingSettingsService['resolutionView']>;

@Injectable()
export class EInvoicingSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
    private readonly plans: PlansService,
    readonly providers: EInvoicingProviders,
    private readonly fiscal: FiscalProfileService,
  ) {}

  /** Verificación de plan en el servicio (además del guard del controlador). */
  assertPlan() {
    return this.plans.assertFeature('eInvoicing');
  }

  hasPlan() {
    return this.plans.hasFeature('eInvoicing');
  }

  /**
   * Perfil de facturación: la configuración del proveedor (FiscalProfile) con los datos del emisor tomados de los
   * datos fiscales unificados (party, régimen, responsabilidades, municipio y correo). Las columnas fiscales
   * anteriores de FiscalProfile ya no se leen.
   */
  async profile(): Promise<FiscalProfile | null> {
    const [row, b] = await Promise.all([this.prisma.db.fiscalProfile.findFirst(), this.fiscal.business()]);
    const party = this.fiscal.einvoicingParty(b);
    if (!row && !party) return null;
    const base = row ?? (await this.ensureRow());
    return {
      ...base,
      party: (party ?? null) as never,
      regime: b.einvoicingRegime,
      responsibilities: b.responsibilities,
      cityCode: b.cityCode,
      billingEmail: b.billingEmail,
    };
  }

  private async ensureRow() {
    const p = await this.prisma.db.fiscalProfile.findFirst();
    if (p) return p;
    try {
      return await this.prisma.db.fiscalProfile.create({ data: { responsibilities: [] } as never });
    } catch {
      return (await this.prisma.db.fiscalProfile.findFirst())!;
    }
  }

  /** Requisitos para emitir desde el POS: perfil fiscal, resolución activa vigente del tipo y proveedor. */
  posReadinessIssues(profile: FiscalProfile | null, activeResolutions: NumberingResolution[], type: 'POS' | 'INVOICE') {
    const issues: string[] = [];
    const party = this.sellerParty(profile);
    if (!party) issues.push('Completa los datos fiscales del comercio.');
    else if (!party.cityCode || !party.address) issues.push('Completa la dirección y el municipio (DANE) del comercio.');
    const r = activeResolutions.find((x) => x.documentType === type);
    const label = type === 'POS' ? 'documento equivalente POS' : 'facturación electrónica';
    const today = bogotaToday();
    if (!r) issues.push(`Registra y activa una resolución de numeración de ${label}.`);
    else {
      if (dateOnly(r.validTo) < today) issues.push(`La resolución de ${label} está vencida.`);
      if (dateOnly(r.validFrom) > today) issues.push(`La resolución de ${label} aún no está vigente.`);
      if (r.nextNumber > r.rangeTo) issues.push(`La resolución de ${label} agotó su rango.`);
      if (type === 'INVOICE' && !r.technicalKeyEnc) issues.push('Falta la clave técnica de la resolución de facturación.');
    }
    if (!this.providerConfigured(profile)) issues.push('Configura las credenciales del proveedor tecnológico.');
    return issues;
  }

  async ensureProfile() {
    await this.ensureRow();
    return (await this.profile())!;
  }

  credentials(profile: FiscalProfile | null): ProviderCredentials {
    if (!profile?.providerConfigEnc) return {};
    try {
      return JSON.parse(this.crypto.decrypt(profile.providerConfigEnc) ?? '{}') as ProviderCredentials;
    } catch {
      return {};
    }
  }

  providerConfigured(profile: FiscalProfile | null) {
    if (!profile || profile.providerMode !== 'live') return true;
    const c = this.credentials(profile);
    return !!(c.apiKey && c.apiSecret && c.softwareId && c.softwarePin);
  }

  /** Contexto del proveedor para un documento (clave técnica descifrada solo en memoria). */
  providerContext(profile: FiscalProfile | null, technicalKeyEnc: string | null, attempt = 1): ProviderContext {
    const creds = this.credentials(profile);
    const simulated = profile?.providerMode !== 'live';
    return {
      merchantId: requireMerchantId(),
      environment: (profile?.environment ?? 'HABILITACION') as Environment,
      credentials: creds,
      attempt,
      software: {
        // TODO(proveedor real): NIT del proveedor tecnológico (o del comercio si usa software propio).
        providerNit: simulated ? SIM_SOFTWARE.providerNit : '',
        softwareId: creds.softwareId ?? (simulated ? SIM_SOFTWARE.softwareId : ''),
        softwarePin: creds.softwarePin ?? (simulated ? SIM_SOFTWARE.softwarePin : ''),
        technicalKey: this.crypto.decrypt(technicalKeyEnc) ?? (simulated ? 'fc8eac422eba16e22ffd8c6f94b3f40a6e38162c' : null),
      },
    };
  }

  sellerParty(profile: FiscalProfile | null): PartySnapshot | null {
    const parsed = fiscalPartySchema.safeParse(profile?.party ?? null);
    return parsed.success ? parsed.data : null;
  }

  // ───────────── Configuración ─────────────

  async settings() {
    const [profile, steps, resolutions] = await Promise.all([this.profile(), this.prisma.db.eInvoiceEnablementStep.findMany(), this.prisma.db.numberingResolution.findMany({ where: { active: true } })]);
    const party = this.sellerParty(profile);
    const issues = this.readinessIssues(profile, resolutions);
    return {
      party: party as FiscalParty | null,
      regime: party?.regime ?? profile?.regime ?? 'RESPONSABLE_IVA',
      responsibilities: party?.responsibilities ?? profile?.responsibilities ?? [],
      retentionYears: profile?.retentionYears ?? 10,
      retentionDefaults: { retefuenteBp: 0, reteivaBp: 0, reteicaPerMilThousandths: 0, ...((profile?.retentionDefaults as object) ?? {}) },
      provider: {
        mode: (profile?.providerMode ?? 'simulated') as 'simulated' | 'live',
        name: profile?.providerName ?? 'Proveedor simulado VendeYa',
        environment: (profile?.environment ?? 'HABILITACION') as Environment,
        configured: this.providerConfigured(profile),
      },
      enablement: ENABLEMENT_STEPS.map((step) => {
        const s = steps.find((x) => x.step === step);
        return { step, status: (s?.status ?? 'PENDING') as 'PENDING' | 'IN_PROGRESS' | 'DONE', notes: s?.notes ?? null, updatedAt: s?.updatedAt ?? null };
      }),
      ready: issues.length === 0,
      readinessIssues: issues,
      /** Datos fiscales del negocio que faltan para facturar (se completan en Configuración → Datos fiscales). */
      fiscalMissing: await this.fiscal.missing('einvoicing'),
    };
  }

  readinessIssues(profile: FiscalProfile | null, activeResolutions: NumberingResolution[]) {
    const issues: string[] = [];
    const party = this.sellerParty(profile);
    if (!party) issues.push('Completa los datos fiscales del comercio (documento, razón social, régimen y correo de facturación).');
    else {
      if (!party.cityCode) issues.push('Indica el municipio del comercio (código DANE de 5 dígitos).');
      if (!party.address) issues.push('Indica la dirección fiscal del comercio.');
    }
    const inv = activeResolutions.find((r) => r.documentType === 'INVOICE');
    const today = bogotaToday();
    if (!inv) issues.push('Registra y activa una resolución de numeración de facturación electrónica.');
    else {
      if (dateOnly(inv.validTo) < today) issues.push('La resolución de numeración activa está vencida: registra una nueva.');
      if (dateOnly(inv.validFrom) > today) issues.push('La resolución de numeración activa aún no está vigente.');
      if (inv.nextNumber > inv.rangeTo) issues.push('La resolución de numeración activa agotó su rango: registra una nueva.');
      if (!inv.technicalKeyEnc) issues.push('Falta la clave técnica de la resolución de numeración.');
    }
    if (!this.providerConfigured(profile)) issues.push('Configura las credenciales del proveedor tecnológico.');
    return issues;
  }

  /**
   * Formulario anterior «Configuración fiscal» (compatibilidad por una versión): los datos del emisor se guardan en
   * los datos fiscales unificados (`PUT /fiscal/business`); aquí solo quedan la conservación y las retenciones sugeridas.
   */
  async updateSettings(body: unknown) {
    const dto = settingsSchema.parse(body);
    const before = await this.ensureProfile();
    const p = dto.party;
    if (p) {
      const fiscal: Record<string, unknown> = {
        personType: p.personType,
        idType: p.idType,
        nit: p.idNumber,
        ...(p.dv !== undefined ? { dv: p.dv } : {}),
        legalName: p.name,
        tradeName: p.tradeName ?? null,
        responsibilities: p.responsibilities,
        billingEmail: p.email,
        address: p.address ?? null,
        cityCode: p.cityCode ?? null,
        phone: p.phone ?? null,
      };
      if (p.regime === 'RESPONSABLE_IVA') fiscal.responsableIva = true;
      if (p.regime === 'NO_RESPONSABLE_IVA') fiscal.responsableIva = false;
      if (p.regime === 'SIMPLE') fiscal.taxRegime = 'SIMPLE';
      else if (p.regime && !p.responsibilities.includes('O-47')) fiscal.taxRegime = 'ORDINARIO';
      await this.fiscal.patchBusiness(fiscal, 'EINVOICING');
    }
    if (dto.retentionYears !== undefined || dto.retentionDefaults) {
      await this.prisma.db.fiscalProfile.update({
        where: { id: before.id },
        data: {
          ...(dto.retentionYears !== undefined ? { retentionYears: dto.retentionYears } : {}),
          ...(dto.retentionDefaults ? { retentionDefaults: dto.retentionDefaults } : {}),
        },
      });
    }
    // Rastro del formulario de Facturación (cada dato fiscal queda además en fiscal.business_update).
    await this.audit.log(
      'einvoicing.settings',
      'FiscalProfile',
      before.id,
      { party: before.party, retentionYears: before.retentionYears },
      { party: dto.party, retentionYears: dto.retentionYears, retentionDefaults: dto.retentionDefaults },
    );
    if (p) await this.markStep('RUT', 'DONE');
    return this.settings();
  }

  async updateProvider(body: unknown) {
    const dto = providerSchema.parse(body);
    const before = await this.ensureProfile();
    const current = this.credentials(before);
    const next: ProviderCredentials = { ...current };
    for (const k of ['apiKey', 'apiSecret', 'softwareId', 'softwarePin', 'testSetId'] as const) if (dto[k] !== undefined) next[k] = dto[k];
    if (dto.mode === 'live') {
      const missing = (['apiKey', 'apiSecret', 'softwareId', 'softwarePin'] as const).filter((k) => !next[k]);
      if (missing.length) throw new BadRequestException(`Para el proveedor real faltan: ${missing.join(', ')}`);
    }
    const name = dto.name ?? (dto.mode === 'simulated' ? 'Proveedor simulado VendeYa' : before.providerMode === 'live' ? before.providerName : 'Proveedor tecnológico');
    await this.prisma.db.fiscalProfile.update({
      where: { id: before.id },
      data: { providerMode: dto.mode, environment: dto.environment, providerName: name, providerConfigEnc: Object.keys(next).length ? this.crypto.encrypt(JSON.stringify(next)) : null },
    });
    // Solo se auditan los nombres de los campos cambiados, nunca los valores.
    await this.audit.log(
      'einvoicing.provider',
      'FiscalProfile',
      before.id,
      { mode: before.providerMode, environment: before.environment },
      { mode: dto.mode, environment: dto.environment, name, changedFields: (['apiKey', 'apiSecret', 'softwareId', 'softwarePin', 'testSetId'] as const).filter((k) => dto[k] !== undefined) },
    );
    await this.markStep('PROVIDER', 'DONE');
    return this.settings();
  }

  private markStep(step: EnablementStep, status: 'PENDING' | 'IN_PROGRESS' | 'DONE', notes?: string) {
    return markEnablementStep(this.prisma, step, status, notes);
  }

  async updateEnablement(stepRaw: string, body: unknown) {
    const step = enablementStepSchema.safeParse(stepRaw);
    if (!step.success) throw new NotFoundException('Paso de habilitación inválido');
    const dto = enablementSchema.parse(body);
    await this.markStep(step.data, dto.status, dto.notes);
    await this.audit.log('einvoicing.enablement', 'EInvoiceEnablementStep', step.data, null, dto);
    return (await this.settings()).enablement;
  }

  /** Set de pruebas de habilitación: factura, nota crédito y nota débito de ejemplo contra el proveedor. */
  async runTestSet() {
    await this.assertPlan();
    const profile = await this.profile();
    const seller = this.sellerParty(profile);
    if (!seller) throw new ConflictException({ message: 'Completa primero los datos fiscales del comercio', code: 'EINVOICING_NOT_READY' });
    const calc = computeInvoice([
      { description: 'Producto de prueba gravado', quantity: 2, unitPriceGross: 119_000_00, taxCode: 'IVA_19' },
      { description: 'Producto de prueba excluido', quantity: 1, unitPriceGross: 10_000_00, taxCode: 'EXCLUIDO' },
    ]);
    const customer: PartySnapshot = { personType: 'JURIDICA', idType: 'NIT', idNumber: '800199436', dv: 6, name: 'Adquiriente de pruebas SAS', responsibilities: ['O-13'], email: 'pruebas@example.com', cityCode: '11001', address: 'Calle 1 # 2-3', regime: 'RESPONSABLE_IVA' };
    const base = (type: UblDocument['type'], n: number): UblDocument => ({
      id: randomUUID(),
      type,
      environment: 'HABILITACION',
      prefix: 'SETT',
      number: n,
      fullNumber: `SETT${n}`,
      issueDate: new Date(),
      dueDate: null,
      customer,
      seller,
      lines: calc.lines,
      taxSubtotals: calc.taxSubtotals,
      withholdings: [],
      lineExtension: calc.lineExtension,
      taxExclusive: calc.taxExclusive,
      taxTotal: calc.taxTotal,
      ivaTotal: calc.ivaTotal,
      incTotal: calc.incTotal,
      payable: calc.payable,
      paymentMeans: 'CASH',
      notes: 'Set de pruebas de habilitación',
      orderIds: [],
      resolution: { resolutionNumber: '18760000001', prefix: 'SETT', rangeFrom: 1, rangeTo: 5000000, validFrom: '2019-01-19', validTo: '2030-01-19', internal: false },
      reasonCode: type === 'INVOICE' ? null : '2',
      reasonDescription: type === 'INVOICE' ? null : 'Prueba de habilitación',
      related: type === 'INVOICE' ? null : { fullNumber: 'SETT1', cufe: 'pendiente', issueDate: new Date() },
    });
    const provider = this.providers.for(profile);
    const result = await provider.sendTestSet([base('INVOICE', 1), base('CREDIT_NOTE', 2), base('DEBIT_NOTE', 3)], this.providerContext(profile, null));
    const ok = result.rejected === 0;
    await this.markStep('TEST_SET', ok ? 'DONE' : 'IN_PROGRESS', ok ? `Set ${result.testSetId}: ${result.accepted} documentos aceptados` : `Set ${result.testSetId}: ${result.rejected} rechazados`);
    await this.audit.log('einvoicing.test_set', 'FiscalProfile', profile?.id ?? null, null, { testSetId: result.testSetId, accepted: result.accepted, rejected: result.rejected });
    return { ...result, provider: provider.name, simulated: provider.mode === 'simulated' };
  }

  // ───────────── Resoluciones de numeración ─────────────

  resolutionView(r: NumberingResolution, today = bogotaToday()) {
    const size = r.rangeTo - r.rangeFrom + 1;
    const used = r.nextNumber - r.rangeFrom;
    return {
      id: r.id,
      documentType: r.documentType,
      resolutionNumber: r.resolutionNumber,
      prefix: r.prefix,
      rangeFrom: r.rangeFrom,
      rangeTo: r.rangeTo,
      nextNumber: r.nextNumber,
      validFrom: dateOnly(r.validFrom),
      validTo: dateOnly(r.validTo),
      active: r.active,
      internal: r.internal,
      usedPct: Math.round((used / size) * 1000) / 10,
      remaining: Math.max(0, r.rangeTo - r.nextNumber + 1),
      daysToExpire: Math.round((new Date(`${dateOnly(r.validTo)}T00:00:00Z`).getTime() - new Date(`${today}T00:00:00Z`).getTime()) / DAY),
      technicalKeyConfigured: !!r.technicalKeyEnc,
      createdAt: r.createdAt,
    };
  }

  async resolutions() {
    const rows = await this.prisma.db.numberingResolution.findMany({ orderBy: [{ active: 'desc' }, { createdAt: 'desc' }] });
    return rows.map((r) => this.resolutionView(r));
  }

  async createResolution(body: unknown) {
    const dto = numberingResolutionSchema.parse(body);
    const overlapping = await this.prisma.db.numberingResolution.findFirst({
      where: { documentType: dto.documentType, prefix: dto.prefix, rangeFrom: { lte: dto.rangeTo }, rangeTo: { gte: dto.rangeFrom } },
    });
    if (overlapping) throw new BadRequestException('El rango se cruza con otra resolución del mismo prefijo');
    const hasActive = await this.prisma.db.numberingResolution.count({ where: { documentType: dto.documentType, active: true } });
    const expired = dto.validTo < bogotaToday();
    const r = await this.prisma.db.numberingResolution.create({
      data: {
        documentType: dto.documentType,
        resolutionNumber: dto.resolutionNumber,
        prefix: dto.prefix,
        rangeFrom: dto.rangeFrom,
        rangeTo: dto.rangeTo,
        nextNumber: dto.rangeFrom,
        validFrom: new Date(`${dto.validFrom}T00:00:00Z`),
        validTo: new Date(`${dto.validTo}T00:00:00Z`),
        technicalKeyEnc: dto.technicalKey ? this.crypto.encrypt(dto.technicalKey) : null,
        active: !hasActive && !expired,
      } as never,
    });
    await this.audit.log('einvoicing.resolution.create', 'NumberingResolution', r.id, null, { ...dto, technicalKey: undefined, technicalKeyConfigured: !!dto.technicalKey });
    return this.resolutionView(r);
  }

  async activateResolution(id: string) {
    const r = await this.prisma.db.numberingResolution.findFirst({ where: { id } });
    if (!r) throw new NotFoundException('Resolución no encontrada');
    if (dateOnly(r.validTo) < bogotaToday()) throw new ConflictException({ message: 'La resolución está vencida', code: 'RESOLUTION_EXPIRED' });
    if (r.nextNumber > r.rangeTo) throw new ConflictException({ message: 'La resolución agotó su rango', code: 'RANGE_EXHAUSTED' });
    await this.prisma.tx(async (tx) => {
      await tx.numberingResolution.updateMany({ where: { documentType: r.documentType, active: true, id: { not: id } }, data: { active: false } });
      await tx.numberingResolution.update({ where: { id }, data: { active: true } });
    });
    await this.audit.log('einvoicing.resolution.activate', 'NumberingResolution', id, null, { documentType: r.documentType, resolutionNumber: r.resolutionNumber });
    return this.resolutionView({ ...r, active: true });
  }

  /**
   * Requisitos para emitir documento soporte: datos fiscales del comercio (es el adquiriente que lo
   * genera), resolución de numeración de documento soporte activa y vigente, y proveedor configurado.
   */
  supportReadinessIssues(profile: FiscalProfile | null, activeResolutions: NumberingResolution[]) {
    const issues: string[] = [];
    const party = this.sellerParty(profile);
    if (!party) issues.push('Completa los datos fiscales del comercio (documento, razón social, régimen y correo de facturación).');
    else if (!party.cityCode || !party.address) issues.push('Completa la dirección y el municipio (DANE) del comercio.');
    const r = activeResolutions.find((x) => x.documentType === 'SUPPORT_DOCUMENT');
    const today = bogotaToday();
    if (!r) issues.push('Registra y activa la resolución de numeración del documento soporte (la autoriza la DIAN, como la de facturación; prefijo sugerido DS).');
    else {
      if (dateOnly(r.validTo) < today) issues.push('La resolución del documento soporte está vencida: registra una nueva.');
      if (dateOnly(r.validFrom) > today) issues.push('La resolución del documento soporte aún no está vigente.');
      if (r.nextNumber > r.rangeTo) issues.push('La resolución del documento soporte agotó su rango: registra una nueva.');
    }
    if (!this.providerConfigured(profile)) issues.push('Configura las credenciales del proveedor tecnológico.');
    return issues;
  }

  /** Consecutivo interno de notas (no requieren autorización de numeración de la DIAN). */
  async ensureNoteNumbering(type: 'CREDIT_NOTE' | 'DEBIT_NOTE' | 'SUPPORT_ADJUSTMENT_NOTE') {
    const active = await this.prisma.db.numberingResolution.findFirst({ where: { documentType: type, active: true } });
    if (active) return;
    try {
      await this.prisma.db.numberingResolution.create({
        data: {
          documentType: type,
          resolutionNumber: 'CONSECUTIVO-INTERNO',
          prefix: type === 'CREDIT_NOTE' ? 'NC' : type === 'DEBIT_NOTE' ? 'ND' : 'NAS',
          rangeFrom: 1,
          rangeTo: 99_999_999,
          nextNumber: 1,
          validFrom: new Date(`${bogotaToday()}T00:00:00Z`),
          validTo: new Date('2099-12-31T00:00:00Z'),
          active: true,
          internal: true,
        } as never,
      });
    } catch {
      /* otra petición la creó al mismo tiempo (índice único parcial) */
    }
  }

  // ───────────── Parámetros por año ─────────────

  private yearView(r: { year: number; uvt: number; retefuenteRateBp: number; retefuenteBaseUvt: unknown; reteivaRateBp: number; reteivaBaseUvt: unknown; source: string; verified: boolean; notes: string | null; updatedAt: Date }) {
    return { ...r, retefuenteBaseUvt: Number(r.retefuenteBaseUvt), reteivaBaseUvt: Number(r.reteivaBaseUvt) };
  }

  async fiscalYears() {
    const rows = await this.prisma.system.fiscalYearParams.findMany({ orderBy: { year: 'desc' } });
    return rows.map((r) => this.yearView(r));
  }

  async paramsFor(year: number) {
    const r = await this.prisma.system.fiscalYearParams.findUnique({ where: { year } });
    return r ? this.yearView(r) : null;
  }

  /** Plataforma: edición de parámetros de un año (cliente de sistema, auditado). */
  async upsertFiscalYear(year: number, body: unknown) {
    const dto = fiscalYearParamsSchema.parse({ ...(body as object), year });
    const before = await this.prisma.system.fiscalYearParams.findUnique({ where: { year } });
    const row = await this.prisma.system.fiscalYearParams.upsert({ where: { year }, create: { ...dto, notes: (body as { notes?: string })?.notes?.slice(0, 1000) }, update: { ...dto } });
    await this.audit.log('platform.fiscal_year', 'FiscalYearParams', String(year), before ? this.yearView(before) : null, dto);
    return this.yearView(row);
  }

  // ───────────── Datos fiscales del cliente ─────────────

  async customerParty(customerId: string): Promise<FiscalParty | null> {
    const row = await this.prisma.db.customerFiscal.findFirst({ where: { customerId } });
    if (!row) return null;
    const raw = this.crypto.decrypt(row.partyEnc);
    if (!raw) return null;
    const parsed = fiscalPartySchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  }

  async getCustomerFiscal(customerId: string) {
    const c = await this.prisma.db.customer.findFirst({ where: { id: customerId, deletedAt: null }, select: { id: true, name: true, email: true } });
    if (!c) throw new NotFoundException('Cliente no encontrado');
    // Contrato del panel: el objeto fiscal (fiscalPartySchema) o null si no hay datos.
    return this.customerParty(customerId);
  }

  async putCustomerFiscal(customerId: string, body: unknown) {
    const c = await this.prisma.db.customer.findFirst({ where: { id: customerId, deletedAt: null, anonymizedAt: null }, select: { id: true } });
    if (!c) throw new NotFoundException('Cliente no encontrado');
    const party = fiscalPartySchema.parse(body);
    const full = party.idType === 'NIT' && party.dv === undefined ? { ...party, dv: nitCheckDigit(party.idNumber) } : party;
    const partyEnc = this.crypto.encrypt(JSON.stringify(full));
    await this.prisma.db.customerFiscal.upsert({
      where: { customerId },
      create: { customerId, partyEnc } as never,
      update: { partyEnc },
    });
    await this.audit.log('einvoicing.customer_fiscal', 'Customer', customerId, null, { idType: full.idType, personType: full.personType, userId: ctx().userId });
    return this.getCustomerFiscal(customerId);
  }
}
