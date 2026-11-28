import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { formatCOP, LIMITS } from '@vendeya/shared';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDate, IsInt, IsObject, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { AuditService } from '../audit/audit.service';
import { ctx, requireMerchantId, runAsMerchant } from '../common/context';
import { QUEUES, QueueService } from '../common/queues';
import { env } from '../config/env';
import { PlansService } from '../plans/plans.service';
import { PrismaService } from '../prisma/prisma.service';
import { ChannelSenderService } from '../chat/channel-sender.service';
import { WaUsageService } from '../whatsapp/wa-usage.service';

export class LastPurchaseDto {
  @IsOptional() @IsInt() @Min(0) @Max(3650) minDays?: number;
  @IsOptional() @IsInt() @Min(0) @Max(3650) maxDays?: number;
}

export class SegmentDto {
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) @MaxLength(30, { each: true }) tags?: string[];
  @IsOptional() @ValidateNested() @Type(() => LastPurchaseDto) lastPurchase?: LastPurchaseDto;
  @IsOptional() @IsArray() @ArrayMaxSize(50) @IsUUID('4', { each: true }) productIds?: string[];
  @IsOptional() @IsUUID() locationId?: string;
  @IsOptional() @IsUUID() zoneId?: string;
  @IsOptional() @IsUUID() priceListId?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(7) @IsInt({ each: true }) @Min(0, { each: true }) @Max(6, { each: true }) visitDays?: number[];
}

export class CampaignDto {
  @IsString() @Length(3, 80) name: string;
  @IsUUID() channelId: string;
  @IsUUID() templateId: string;
  @ValidateNested() @Type(() => SegmentDto) segment: SegmentDto;
  /** Variables de la plantilla: {"1": "{nombre}", "2": "20% en café"} ({nombre} se reemplaza por destinatario). */
  @IsObject() variables: Record<string, string>;
  @IsOptional() @IsString() @Matches(/^[a-z0-9-]{0,80}$/) productSlug?: string;
  @Type(() => Number) @IsInt() @Min(0) @Max(100_000_000) budgetCap: number;
  @IsOptional() @Type(() => Date) @IsDate() scheduledAt?: Date;
}

export class ConfirmDto {
  @IsBoolean() confirm: boolean;
  @Type(() => Number) @IsInt() @Min(0) acknowledgedCost: number;
}

type Recipient = { customerId: string; phone: string; name: string };

/**
 * Campañas por WhatsApp: SOLO planes Pro/Distribuidor y SOLO con Cloud API (bloqueadas en el
 * backend para Gratis, Emprendedor y cualquier canal Baileys). Solo contactos con opt-in de
 * marketing vigente; costo estimado, tope de presupuesto, límite mensual y confirmación.
 */
@Injectable()
export class CampaignsService {
  private readonly logger = new Logger(CampaignsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly plans: PlansService,
    private readonly queues: QueueService,
    private readonly audit: AuditService,
    private readonly sender: ChannelSenderService,
    private readonly usage: WaUsageService,
  ) {}

  private async assertChannel(channelId: string) {
    const ch = await this.prisma.db.channel.findFirst({ where: { id: channelId, deletedAt: null } });
    if (!ch) throw new BadRequestException('Canal inválido');
    if (ch.provider !== 'CLOUD') throw new ForbiddenException({ message: 'Las campañas solo funcionan con WhatsApp Cloud API (no con conexión por QR)', code: 'CAMPAIGNS_REQUIRE_CLOUD' });
    if (ch.status !== 'CONNECTED') throw new BadRequestException('El número de WhatsApp no está conectado');
    return ch;
  }

  private async assertTemplate(templateId: string, variables: Record<string, string>) {
    const t = await this.prisma.db.template.findFirst({ where: { id: templateId, deletedAt: null } });
    if (!t) throw new BadRequestException('Plantilla inválida');
    if (t.category !== 'MARKETING' || t.status !== 'APPROVED') throw new BadRequestException('Usa una plantilla de marketing aprobada por Meta');
    for (const v of t.variables) if (!variables[v]) throw new BadRequestException(`Falta la variable {{${v}}}`);
    return t;
  }

  /** Destinatarios válidos: opt-in de marketing vigente (último consentimiento = otorgado). */
  async recipients(seg: SegmentDto): Promise<Recipient[]> {
    const merchantId = requireMerchantId();
    const plan = await this.plans.planFor(merchantId);
    if (seg.visitDays?.length && plan.code !== 'DISTRIBUTOR') throw new ForbiddenException('El segmento por días de visita es del plan Distribuidor');
    const where: Prisma.CustomerWhereInput = { deletedAt: null, anonymizedAt: null, phone: { startsWith: '57' } };
    if (seg.tags?.length) where.tags = { hasSome: seg.tags };
    if (seg.priceListId) where.priceListId = seg.priceListId;
    if (seg.locationId) where.locationId = seg.locationId;
    if (seg.visitDays?.length) where.visitDays = { hasSome: seg.visitDays };
    const now = Date.now();
    if (seg.lastPurchase?.minDays !== undefined || seg.lastPurchase?.maxDays !== undefined) {
      where.lastOrderAt = {
        ...(seg.lastPurchase.maxDays !== undefined ? { gte: new Date(now - seg.lastPurchase.maxDays * 86_400_000) } : {}),
        ...(seg.lastPurchase.minDays !== undefined ? { lte: new Date(now - seg.lastPurchase.minDays * 86_400_000) } : {}),
      };
    }
    if (seg.zoneId) {
      const z = await this.prisma.db.deliveryZone.findFirst({ where: { id: seg.zoneId } });
      if (z?.neighborhoods.length) where.neighborhood = { in: z.neighborhoods, mode: 'insensitive' };
    }
    let customers = await this.prisma.db.customer.findMany({ where, select: { id: true, phone: true, name: true }, take: LIMITS.maxCampaignRecipientsPerSend * 2 });
    if (seg.productIds?.length) {
      const buyers = await this.prisma.db.order.findMany({
        where: { customerId: { in: customers.map((c) => c.id) }, status: { notIn: ['CANCELLED', 'DRAFT'] }, items: { some: { variant: { productId: { in: seg.productIds } } } } as never },
        select: { customerId: true },
        distinct: ['customerId'],
      });
      const set = new Set(buyers.map((b) => b.customerId));
      customers = customers.filter((c) => set.has(c.id));
    }
    if (!customers.length) return [];
    const consents = await this.prisma.db.consent.findMany({
      where: { customerId: { in: customers.map((c) => c.id) }, type: 'MARKETING' },
      orderBy: { createdAt: 'asc' },
      select: { customerId: true, granted: true },
    });
    const latest = new Map<string, boolean>();
    for (const c of consents) latest.set(c.customerId, c.granted);
    return customers.filter((c) => latest.get(c.id) === true).map((c) => ({ customerId: c.id, phone: c.phone, name: c.name }));
  }

  private async monthlyUsed() {
    const start = new Date();
    start.setUTCDate(1);
    start.setUTCHours(5, 0, 0, 0);
    return this.prisma.db.campaignRecipient.count({ where: { campaign: { confirmedAt: { gte: start } } } as never });
  }

  async preview(seg: SegmentDto) {
    await this.plans.assertFeature('campaigns');
    const [list, tariffs, plan, used] = await Promise.all([this.recipients(seg), this.plans.platformSetting('waTariffs'), this.plans.current(), this.monthlyUsed()]);
    return {
      recipients: list.length,
      estimatedCostCOP: list.length * tariffs.marketingCOP,
      tariffCOP: tariffs.marketingCOP,
      monthlyLimit: plan.campaignRecipientsMonthly,
      monthlyRemaining: Math.max(plan.campaignRecipientsMonthly - used, 0),
      sample: list.slice(0, 5).map((r) => ({ name: r.name, phone: `***${r.phone.slice(-4)}` })),
      recommendation: 'Alternativa: los anuncios "Clic a WhatsApp" de Meta abren conversaciones de servicio sin costo de plantilla de marketing.',
    };
  }

  async create(dto: CampaignDto) {
    await this.plans.assertFeature('campaigns');
    await this.assertChannel(dto.channelId);
    await this.assertTemplate(dto.templateId, dto.variables);
    const pv = await this.preview(dto.segment);
    const c = await this.prisma.db.campaign.create({
      data: {
        name: dto.name,
        channelId: dto.channelId,
        templateId: dto.templateId,
        segment: { ...dto.segment, productSlug: dto.productSlug ?? null } as never,
        variables: dto.variables as never,
        budgetCap: dto.budgetCap,
        scheduledAt: dto.scheduledAt ?? null,
        estimatedCost: pv.estimatedCostCOP,
        recipientsCount: pv.recipients,
      } as never,
    });
    await this.audit.log('campaign.create', 'Campaign', c.id, null, { name: dto.name, recipients: pv.recipients, estimatedCost: pv.estimatedCostCOP });
    return { ...c, preview: pv };
  }

  async list() {
    return this.prisma.db.campaign.findMany({ orderBy: { createdAt: 'desc' }, take: 100 });
  }

  async get(id: string) {
    const c = await this.prisma.db.campaign.findFirst({ where: { id } });
    if (!c) throw new NotFoundException('Campaña no encontrada');
    return c;
  }

  /** Confirmación del comercio con costo reconocido, tope de presupuesto y límite mensual del plan. */
  async confirm(id: string, dto: ConfirmDto) {
    await this.plans.assertFeature('campaigns');
    if (!dto.confirm) throw new BadRequestException('Debes confirmar el envío');
    const c = await this.get(id);
    if (c.status !== 'DRAFT') throw new BadRequestException('La campaña ya fue confirmada');
    await this.assertChannel(c.channelId);
    await this.assertTemplate(c.templateId, c.variables as Record<string, string>);
    const list = await this.recipients(c.segment as SegmentDto);
    if (!list.length) throw new BadRequestException('No hay destinatarios con autorización de marketing en este segmento');
    if (list.length > LIMITS.maxCampaignRecipientsPerSend) throw new BadRequestException(`Máximo ${LIMITS.maxCampaignRecipientsPerSend} destinatarios por envío`);
    const tariffs = await this.plans.platformSetting('waTariffs');
    const cost = list.length * tariffs.marketingCOP;
    if (dto.acknowledgedCost < cost) throw new BadRequestException(`El costo estimado actualizado es ${formatCOP(cost)}. Revísalo y confirma de nuevo.`);
    if (c.budgetCap && cost > c.budgetCap) throw new BadRequestException(`El costo estimado (${formatCOP(cost)}) supera tu tope de presupuesto (${formatCOP(c.budgetCap)})`);
    const plan = await this.plans.current();
    const used = await this.monthlyUsed();
    if (used + list.length > plan.campaignRecipientsMonthly) {
      throw new ForbiddenException({ message: `Tu plan ${plan.name} permite ${plan.campaignRecipientsMonthly} destinatarios al mes (te quedan ${Math.max(plan.campaignRecipientsMonthly - used, 0)})`, code: 'PLAN_LIMIT_REACHED' });
    }
    const merchantId = requireMerchantId();
    await this.prisma.tx(async (tx) => {
      const claimed = await tx.campaign.updateMany({ where: { id, status: 'DRAFT' }, data: { status: 'SCHEDULED', confirmedById: ctx().userId, confirmedAt: new Date(), estimatedCost: cost, recipientsCount: list.length } });
      if (claimed.count !== 1) throw new BadRequestException('La campaña ya fue confirmada');
      await tx.campaignRecipient.createMany({ data: list.map((r) => ({ merchantId, campaignId: id, customerId: r.customerId, phone: r.phone, name: r.name })) as never, skipDuplicates: true });
    });
    const delay = c.scheduledAt ? Math.max(c.scheduledAt.getTime() - Date.now(), 0) : 0;
    await this.queues.add(QUEUES.campaigns, 'send', { merchantId, campaignId: id }, { delay, attempts: 1, jobId: `campaign-${id}-0` });
    await this.audit.log('campaign.confirm', 'Campaign', id, null, { recipients: list.length, cost, scheduledAt: c.scheduledAt });
    return this.get(id);
  }

  async cancel(id: string) {
    const r = await this.prisma.db.campaign.updateMany({ where: { id, status: { in: ['DRAFT', 'SCHEDULED', 'SENDING'] } }, data: { status: 'CANCELLED' } });
    if (!r.count) throw new BadRequestException('La campaña no se puede cancelar');
    await this.audit.log('campaign.cancel', 'Campaign', id);
    return this.get(id);
  }

  /**
   * Envío escalonado (worker): lotes de 40 con límite de velocidad y reintentos controlados.
   * Devuelve true si quedan destinatarios pendientes.
   */
  async sendBatch(merchantId: string, campaignId: string, batchSize = 40): Promise<boolean> {
    return runAsMerchant(merchantId, async () => {
      const c = await this.prisma.db.campaign.findFirst({ where: { id: campaignId } });
      if (!c || !['SCHEDULED', 'SENDING'].includes(c.status)) return false;
      if (c.status === 'SCHEDULED') await this.prisma.db.campaign.update({ where: { id: c.id }, data: { status: 'SENDING' } });
      const channel = await this.prisma.db.channel.findFirst({ where: { id: c.channelId } });
      const template = await this.prisma.db.template.findFirst({ where: { id: c.templateId } });
      if (!channel || channel.provider !== 'CLOUD' || !template || template.status !== 'APPROVED') {
        await this.prisma.db.campaign.update({ where: { id: c.id }, data: { status: 'CANCELLED' } });
        return false;
      }
      const creds = this.sender.cloudCreds(channel);
      const vars = c.variables as Record<string, string>;
      const batch = await this.prisma.db.campaignRecipient.findMany({ where: { campaignId, status: 'PENDING', attempts: { lt: 3 } }, take: batchSize });
      for (const r of batch) {
        // Re-verificación del opt-in justo antes de enviar (pudo darse de baja).
        const last = await this.prisma.db.consent.findFirst({ where: { customerId: r.customerId, type: 'MARKETING' }, orderBy: { createdAt: 'desc' } });
        if (!last?.granted) {
          await this.prisma.db.campaignRecipient.update({ where: { id: r.id }, data: { status: 'OPTED_OUT' } });
          continue;
        }
        const variables = template.variables.map((k) => (vars[k] ?? '').replace('{nombre}', (r.name ?? '').split(' ')[0] || 'cliente').slice(0, 200));
        try {
          const res = await this.sender.meta.sendTemplate(creds, r.phone, {
            name: template.name,
            language: template.language,
            variables,
            // Botón de la plantilla: https://<dominio>/api/public/c/{{1}} → registra el clic y redirige a la tienda.
            buttonUrlSuffix: r.id,
          });
          await this.prisma.db.campaignRecipient.update({ where: { id: r.id }, data: { status: 'SENT', metaMessageId: res.messageId, sentAt: new Date(), attempts: { increment: 1 } } });
          await this.usage.record(channel.id, 'marketing');
        } catch (e) {
          const attempts = r.attempts + 1;
          await this.prisma.db.campaignRecipient.update({
            where: { id: r.id },
            data: { attempts, error: (e as Error).message.slice(0, 200), status: attempts >= 3 ? 'FAILED' : 'PENDING' },
          });
        }
      }
      const pending = await this.prisma.db.campaignRecipient.count({ where: { campaignId, status: 'PENDING', attempts: { lt: 3 } } });
      if (!pending) await this.prisma.db.campaign.update({ where: { id: c.id }, data: { status: 'SENT', sentAt: new Date() } });
      return pending > 0;
    });
  }

  /** Resultados: entregados, leídos, respuestas, clics, bajas y pedidos atribuidos (7 días). */
  async results(id: string) {
    const c = await this.get(id);
    const byStatus = await this.prisma.db.campaignRecipient.groupBy({ by: ['status'], where: { campaignId: id }, _count: { _all: true } });
    const count = (s: string) => byStatus.find((b) => b.status === s)?._count._all ?? 0;
    const [replies, clicks] = await Promise.all([
      this.prisma.db.campaignRecipient.count({ where: { campaignId: id, repliedAt: { not: null } } }),
      this.prisma.db.campaignRecipient.count({ where: { campaignId: id, clickedAt: { not: null } } }),
    ]);
    const from = c.sentAt ?? c.confirmedAt ?? c.createdAt;
    const to = new Date(from.getTime() + 7 * 86_400_000);
    const customers = (await this.prisma.db.campaignRecipient.findMany({ where: { campaignId: id, status: { in: ['SENT', 'DELIVERED', 'READ'] } }, select: { customerId: true } })).map((r) => r.customerId);
    const attributed = await this.prisma.db.order.aggregate({
      where: { customerId: { in: customers }, createdAt: { gte: from, lte: to }, status: { notIn: ['CANCELLED', 'DRAFT'] } },
      _count: { _all: true },
      _sum: { total: true },
    });
    const sent = count('SENT') + count('DELIVERED') + count('READ');
    return {
      campaign: c,
      sent,
      delivered: count('DELIVERED') + count('READ'),
      read: count('READ'),
      failed: count('FAILED'),
      optedOut: count('OPTED_OUT'),
      pending: count('PENDING'),
      replies,
      clicks,
      attributedOrders: attributed._count._all,
      attributedRevenue: attributed._sum.total ?? 0,
      attributionWindowDays: 7,
    };
  }

  /** Registro de clic desde el botón de la plantilla (sin datos personales en la URL). */
  async trackClick(recipientId: string) {
    const r = await this.prisma.system.campaignRecipient.findUnique({ where: { id: recipientId }, select: { id: true, merchantId: true, clickedAt: true } });
    if (!r) return null;
    if (!r.clickedAt) await this.prisma.system.campaignRecipient.update({ where: { id: r.id }, data: { clickedAt: new Date() } });
    const m = await this.prisma.system.merchant.findUniqueOrThrow({ where: { id: r.merchantId }, select: { slug: true } });
    const c = await this.prisma.system.campaignRecipient.findUniqueOrThrow({ where: { id: r.id }, select: { campaign: { select: { segment: true } } } });
    const slug = (c.campaign.segment as { productSlug?: string | null }).productSlug;
    return `${env().STOREFRONT_URL}/t/${m.slug}${slug ? `/p/${slug}` : ''}?utm_source=whatsapp&utm_campaign=vendeya`;
  }
}
