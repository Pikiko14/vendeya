import { BadRequestException, Body, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { PLAN_FEATURES } from '@vendeya/shared';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, Length, Max, Min } from 'class-validator';
import { z } from 'zod';
import { principalCacheKey } from '../common/access.guard';
import { AuditService } from '../audit/audit.service';
import { PlatformAdmin } from '../common/decorators';
import { PageQueryDto, pageArgs, paged } from '../common/pagination';
import { RedisService } from '../common/redis.service';
import { PrismaService } from '../prisma/prisma.service';

class MerchantStatusDto {
  @IsIn(['ACTIVE', 'SUSPENDED']) status: 'ACTIVE' | 'SUSPENDED';
  @IsOptional() @IsString() @Length(3, 200) reason?: string;
}

class MerchantPlanDto {
  @IsIn(['FREE', 'ENTREPRENEUR', 'PRO', 'DISTRIBUTOR']) planCode: string;
  @IsOptional() @IsInt() @Min(1) @Max(36) months?: number;
}

class PlanEditDto {
  @IsOptional() @IsString() @Length(2, 40) name?: string;
  @IsOptional() @IsInt() @Min(0) @Max(100_000_000) priceMonthly?: number;
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000_000) priceYearly?: number;
  @IsOptional() @IsInt() @Min(1) @Max(1000) maxLocations?: number;
  @IsOptional() @IsInt() @Min(1) @Max(10_000_000) maxSkus?: number | null;
  @IsOptional() @IsInt() @Min(1) @Max(1000) maxUsers?: number;
  @IsOptional() @IsInt() @Min(1) @Max(1000) maxPriceLists?: number | null;
  @IsOptional() @IsInt() @Min(0) @Max(100) maxWhatsappNumbers?: number;
  @IsOptional() @IsInt() @Min(0) @Max(10_000_000) campaignRecipientsMonthly?: number;
  @IsOptional() @IsInt() @Min(0) @Max(10_000_000) aiCreditsMonthly?: number;
  @IsOptional() @IsArray() @ArrayMaxSize(30) @IsIn(PLAN_FEATURES as unknown as string[], { each: true }) features?: string[];
  @IsOptional() @IsBoolean() active?: boolean;
}

const SETTINGS_SCHEMAS: Record<string, z.ZodTypeAny> = {
  waTariffs: z.object({ marketingCOP: z.number().int().min(0).max(10_000), utilityCOP: z.number().int().min(0).max(10_000), serviceCOP: z.number().int().min(0).max(10_000), freeServicePerMonth: z.number().int().min(0).max(1_000_000) }).strict(),
  aiCreditPacks: z.array(z.object({ code: z.string().regex(/^[A-Z0-9_]{3,20}$/), credits: z.number().int().min(1).max(1_000_000), priceCOP: z.number().int().min(0).max(100_000_000) }).strict()).max(10),
  aiModels: z.object({ bot: z.string().regex(/^claude-[a-z0-9-]+$/), extraction: z.string().regex(/^claude-[a-z0-9-]+$/), vision: z.string().regex(/^claude-[a-z0-9-]+$/), marketing: z.string().regex(/^claude-[a-z0-9-]+$/) }).strict(),
  aiCreditCost: z.object({ bot: z.number().int().min(0).max(100), extraction: z.number().int().min(0).max(100), vision: z.number().int().min(0).max(100), marketing: z.number().int().min(0).max(100), image: z.number().int().min(0).max(100).optional(), storeTemplate: z.number().int().min(0).max(100).optional(), storeSection: z.number().int().min(0).max(100).optional() }).strict(),
};

/**
 * Panel de plataforma (superadministrador). Usa el cliente de sistema (sin RLS) de forma explícita:
 * todas las rutas exigen isPlatformAdmin y quedan auditadas.
 */
@ApiTags('platform')
@PlatformAdmin()
@Controller('platform')
export class PlatformController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly audit: AuditService,
  ) {}

  @Get('metrics')
  async metrics() {
    const sys = this.prisma.system;
    const since = new Date(Date.now() - 30 * 86_400_000);
    const [byPlan, merchants, orders, gmv, aiCost, waCost, messages, alerts] = await Promise.all([
      sys.subscription.groupBy({ by: ['planId', 'billingCycle'], where: { status: 'ACTIVE' }, _count: { _all: true } }),
      sys.merchant.count({ where: { deletedAt: null } }),
      sys.order.count({ where: { createdAt: { gte: since } } }),
      sys.order.aggregate({ where: { createdAt: { gte: since }, status: { notIn: ['CANCELLED', 'DRAFT', 'PENDING'] } }, _sum: { total: true } }),
      sys.aiUsageLog.aggregate({ where: { createdAt: { gte: since } }, _sum: { costUsd: true, credits: true }, _count: { _all: true } }),
      sys.waUsageMonthly.aggregate({ where: { month: new Date().toISOString().slice(0, 7) }, _sum: { estimatedCostCOP: true, serviceMessages: true, templatesMarketing: true, templatesUtility: true } }),
      sys.message.count({ where: { createdAt: { gte: since } } }),
      sys.securityAlert.findMany({ orderBy: { createdAt: 'desc' }, take: 10 }),
    ]);
    const plans = await sys.plan.findMany();
    const mrr = byPlan.reduce((s, b) => {
      const p = plans.find((x) => x.id === b.planId);
      return s + (p ? (b.billingCycle === 'YEARLY' ? Math.round(p.priceYearly / 12) : p.priceMonthly) * b._count._all : 0);
    }, 0);
    return {
      merchants,
      byPlan: plans.map((p) => ({ code: p.code, name: p.name, count: byPlan.filter((b) => b.planId === p.id).reduce((s, b) => s + b._count._all, 0) })),
      mrrCOP: mrr,
      ordersLast30Days: orders,
      gmvLast30DaysCOP: gmv._sum.total ?? 0,
      messagesLast30Days: messages,
      ai: { calls: aiCost._count._all, costUsd: Number(aiCost._sum.costUsd ?? 0), credits: aiCost._sum.credits ?? 0 },
      whatsapp: waCost._sum,
      recentAlerts: alerts,
    };
  }

  @Get('merchants')
  async merchants(@Query() q: PageQueryDto) {
    const { skip, take, page, pageSize } = pageArgs(q);
    const where: Prisma.MerchantWhereInput = { deletedAt: null, ...(q.q ? { OR: [{ name: { contains: q.q, mode: 'insensitive' } }, { slug: { contains: q.q.toLowerCase() } }] } : {}) };
    const [rows, total] = await Promise.all([
      this.prisma.system.merchant.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: 'desc' },
        select: { id: true, name: true, slug: true, status: true, businessType: true, city: true, createdAt: true, subscription: { select: { status: true, billingCycle: true, currentPeriodEnd: true, plan: { select: { code: true, name: true } } } } },
      }),
      this.prisma.system.merchant.count({ where }),
    ]);
    return paged(rows, total, page, pageSize);
  }

  @Patch('merchants/:id/status')
  async setStatus(@Param('id', ParseUUIDPipe) id: string, @Body() dto: MerchantStatusDto) {
    const m = await this.prisma.system.merchant.findUnique({ where: { id } });
    if (!m) throw new NotFoundException('Comercio no encontrado');
    await this.prisma.system.merchant.update({ where: { id }, data: { status: dto.status } });
    const members = await this.prisma.system.membership.findMany({ where: { merchantId: id }, select: { userId: true } });
    await this.redis.del(...members.map((x) => principalCacheKey(x.userId, id)), `store-slug:${m.slug}`);
    await this.redis.delPrefix(`store:${id}:`);
    await this.audit.log('platform.merchant_status', 'Merchant', id, { status: m.status }, { status: dto.status, reason: dto.reason });
    return { id, status: dto.status };
  }

  /** Soporte: asigna un plan manualmente (cortesías, migraciones). */
  @Put('merchants/:id/plan')
  async setPlan(@Param('id', ParseUUIDPipe) id: string, @Body() dto: MerchantPlanDto) {
    const plan = await this.prisma.system.plan.findUnique({ where: { code: dto.planCode } });
    const sub = await this.prisma.system.subscription.findUnique({ where: { merchantId: id }, include: { plan: true } });
    if (!plan || !sub) throw new NotFoundException('No encontrado');
    const end = new Date();
    end.setUTCMonth(end.getUTCMonth() + (dto.months ?? 1));
    await this.prisma.system.subscription.update({ where: { merchantId: id }, data: { planId: plan.id, status: 'ACTIVE', currentPeriodEnd: end } });
    await this.redis.del(`plan:${id}`);
    await this.audit.log('platform.merchant_plan', 'Subscription', sub.id, { plan: sub.plan.code }, { plan: plan.code, until: end });
    return { id, plan: plan.code, currentPeriodEnd: end };
  }

  @Get('plans')
  plans() {
    return this.prisma.system.plan.findMany({ orderBy: { sortOrder: 'asc' } });
  }

  @Patch('plans/:code')
  async editPlan(@Param('code') code: string, @Body() dto: PlanEditDto) {
    const before = await this.prisma.system.plan.findUnique({ where: { code } });
    if (!before) throw new NotFoundException('Plan no encontrado');
    const after = await this.prisma.system.plan.update({ where: { code }, data: dto as Prisma.PlanUpdateInput });
    await this.redis.delPrefix('plan:');
    await this.redis.del('public-plans');
    await this.audit.log('platform.plan_edit', 'Plan', before.id, before, after);
    return after;
  }

  @Get('settings/:key')
  async setting(@Param('key') key: string) {
    if (!SETTINGS_SCHEMAS[key]) throw new NotFoundException();
    return (await this.prisma.system.platformSetting.findUnique({ where: { key } }))?.value ?? null;
  }

  @Put('settings/:key')
  async setSetting(@Param('key') key: string, @Body() body: unknown) {
    const schema = SETTINGS_SCHEMAS[key];
    if (!schema) throw new NotFoundException();
    const parsed = schema.safeParse((body as { value?: unknown })?.value ?? body);
    if (!parsed.success) throw new BadRequestException(parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`));
    const before = await this.prisma.system.platformSetting.findUnique({ where: { key } });
    await this.prisma.system.platformSetting.upsert({ where: { key }, create: { key, value: parsed.data }, update: { value: parsed.data } });
    await this.redis.del(`platform-setting:${key}`);
    await this.audit.log('platform.setting', 'PlatformSetting', key, before?.value, parsed.data);
    return parsed.data;
  }

  @Get('alerts')
  alerts(@Query() q: PageQueryDto) {
    const { skip, take } = pageArgs(q);
    return this.prisma.system.securityAlert.findMany({ orderBy: { createdAt: 'desc' }, skip, take });
  }

  /** Costos por comercio: IA (USD) y WhatsApp (COP estimado) del mes. */
  @Get('costs')
  async costs() {
    const month = new Date().toISOString().slice(0, 7);
    const since = new Date(`${month}-01T05:00:00Z`);
    const [ai, wa, merchants] = await Promise.all([
      this.prisma.system.aiUsageLog.groupBy({ by: ['merchantId'], where: { createdAt: { gte: since } }, _sum: { costUsd: true, credits: true, inputTokens: true, outputTokens: true }, _count: { _all: true } }),
      this.prisma.system.waUsageMonthly.groupBy({ by: ['merchantId'], where: { month }, _sum: { estimatedCostCOP: true, serviceMessages: true, templatesMarketing: true } }),
      this.prisma.system.merchant.findMany({ select: { id: true, name: true } }),
    ]);
    const name = (id: string) => merchants.find((m) => m.id === id)?.name ?? id;
    return {
      month,
      ai: ai.map((a) => ({ merchant: name(a.merchantId), calls: a._count._all, costUsd: Number(a._sum.costUsd ?? 0), credits: a._sum.credits, tokens: (a._sum.inputTokens ?? 0) + (a._sum.outputTokens ?? 0) })),
      whatsapp: wa.map((w) => ({ merchant: name(w.merchantId), ...w._sum })),
    };
  }
}
