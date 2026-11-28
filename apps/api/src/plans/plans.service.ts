import { ForbiddenException, Injectable } from '@nestjs/common';
import type { PlanFeature } from '@vendeya/shared';
import { requireMerchantId } from '../common/context';
import { RedisService } from '../common/redis.service';
import { PrismaService } from '../prisma/prisma.service';
import { DEFAULT_PLATFORM_SETTINGS } from './plan-defaults';

export type EffectivePlan = {
  id: string;
  code: string;
  name: string;
  maxLocations: number;
  maxSkus: number | null;
  maxUsers: number;
  maxPriceLists: number | null;
  maxWhatsappNumbers: number;
  campaignRecipientsMonthly: number;
  aiCreditsMonthly: number;
  features: string[];
  subscriptionStatus: string;
};

export type LimitResource = 'locations' | 'skus' | 'users' | 'priceLists' | 'whatsappNumbers';

export const planCacheKey = (merchantId: string) => `plan:${merchantId}`;

@Injectable()
export class PlansService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  async planFor(merchantId: string): Promise<EffectivePlan> {
    return this.redis.cached(planCacheKey(merchantId), 60, async () => {
      const sub = await this.prisma.system.subscription.findUnique({ where: { merchantId }, include: { plan: true } });
      let plan = sub?.plan;
      // Suscripción vencida o cancelada → se degrada a Gratis (no se bloquea la operación básica).
      const expired = !sub || sub.status === 'CANCELLED' || sub.currentPeriodEnd.getTime() < Date.now() - 3 * 86_400_000;
      if (!plan || expired) plan = (await this.prisma.system.plan.findUnique({ where: { code: 'FREE' } })) ?? undefined;
      if (!plan) throw new Error('Planes no inicializados');
      return {
        id: plan.id,
        code: plan.code,
        name: plan.name,
        maxLocations: plan.maxLocations,
        maxSkus: plan.maxSkus,
        maxUsers: plan.maxUsers,
        maxPriceLists: plan.maxPriceLists,
        maxWhatsappNumbers: plan.maxWhatsappNumbers,
        campaignRecipientsMonthly: plan.campaignRecipientsMonthly,
        aiCreditsMonthly: plan.aiCreditsMonthly,
        features: plan.features,
        subscriptionStatus: expired ? 'EXPIRED' : (sub?.status ?? 'NONE'),
      };
    });
  }

  async current() {
    return this.planFor(requireMerchantId());
  }

  async hasFeature(feature: PlanFeature, merchantId = requireMerchantId()) {
    return (await this.planFor(merchantId)).features.includes(feature);
  }

  async assertFeature(feature: PlanFeature, merchantId = requireMerchantId()) {
    const plan = await this.planFor(merchantId);
    if (!plan.features.includes(feature)) {
      throw new ForbiddenException({
        message: `Tu plan ${plan.name} no incluye esta función.`,
        code: 'PLAN_FEATURE_REQUIRED',
        feature,
      });
    }
  }

  /** Verifica límites numéricos del plan antes de crear recursos. */
  async assertLimit(resource: LimitResource, adding = 1) {
    const merchantId = requireMerchantId();
    const plan = await this.planFor(merchantId);
    const db = this.prisma.db;
    const limits: Record<LimitResource, [number | null, () => Promise<number>, string]> = {
      locations: [plan.maxLocations, () => db.location.count({ where: { deletedAt: null } }), 'sedes'],
      skus: [plan.maxSkus, () => db.variant.count({ where: { deletedAt: null } }), 'productos/SKUs'],
      users: [
        plan.maxUsers,
        async () =>
          (await db.membership.count({ where: { active: true } })) +
          (await db.invitation.count({ where: { acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } } })),
        'usuarios',
      ],
      priceLists: [plan.maxPriceLists, () => db.priceList.count({ where: { deletedAt: null } }), 'listas de precios'],
      whatsappNumbers: [
        plan.maxWhatsappNumbers,
        () => db.channel.count({ where: { type: 'WHATSAPP', deletedAt: null } }),
        'números de WhatsApp',
      ],
    };
    const [max, count, label] = limits[resource];
    if (max === null) return;
    const used = await count();
    if (used + adding > max) {
      throw new ForbiddenException({
        message: `Llegaste al límite de ${label} de tu plan ${plan.name} (${max}). Mejora tu plan para agregar más.`,
        code: 'PLAN_LIMIT_REACHED',
        resource,
      });
    }
  }

  async platformSetting<K extends keyof typeof DEFAULT_PLATFORM_SETTINGS>(key: K): Promise<(typeof DEFAULT_PLATFORM_SETTINGS)[K]> {
    return this.redis.cached(`platform-setting:${key}`, 120, async () => {
      const row = await this.prisma.system.platformSetting.findUnique({ where: { key } });
      return (row?.value as (typeof DEFAULT_PLATFORM_SETTINGS)[K]) ?? DEFAULT_PLATFORM_SETTINGS[key];
    });
  }

  async invalidate(merchantId: string) {
    await this.redis.del(planCacheKey(merchantId));
  }
}
