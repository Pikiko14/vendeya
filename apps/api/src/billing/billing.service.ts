import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import { requireMerchantId, runAsMerchant } from '../common/context';
import { RedisService } from '../common/redis.service';
import { env } from '../config/env';
import { AiGatewayService } from '../ai/ai-gateway.service';
import { planCacheKey, PlansService } from '../plans/plans.service';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Suscripciones: cobro por pasarela colombiana detrás de PaymentGatewayPort (simulada en el MVP).
 * Pago anual = 10 meses (2 meses gratis). Los mensajes de WhatsApp Cloud los paga el comercio a Meta.
 */
@Injectable()
export class BillingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly plans: PlansService,
    private readonly audit: AuditService,
    private readonly redis: RedisService,
    private readonly ai: AiGatewayService,
  ) {}

  publicPlans() {
    return this.redis.cached('public-plans', 300, () =>
      this.prisma.system.plan.findMany({
        where: { active: true },
        orderBy: { sortOrder: 'asc' },
        select: { code: true, name: true, priceMonthly: true, priceYearly: true, maxLocations: true, maxSkus: true, maxUsers: true, maxPriceLists: true, maxWhatsappNumbers: true, campaignRecipientsMonthly: true, aiCreditsMonthly: true, features: true },
      }),
    );
  }

  async current() {
    const sub = await this.prisma.db.subscription.findFirstOrThrow({ include: { plan: true, invoices: { orderBy: { createdAt: 'desc' }, take: 24 } } });
    const effective = await this.plans.current();
    const [locations, skus, users] = await Promise.all([
      this.prisma.db.location.count({ where: { deletedAt: null } }),
      this.prisma.db.variant.count({ where: { deletedAt: null } }),
      this.prisma.db.membership.count({ where: { active: true } }),
    ]);
    return { subscription: sub, effective, usage: { locations, skus, users } };
  }

  /** Inicia el cobro de un plan (factura pendiente + URL de checkout). */
  async checkout(planCode: string, cycle: 'MONTHLY' | 'YEARLY') {
    const plan = await this.prisma.system.plan.findFirst({ where: { code: planCode, active: true } });
    if (!plan) throw new BadRequestException('Plan inválido');
    const sub = await this.prisma.db.subscription.findFirstOrThrow();
    if (plan.priceMonthly === 0) return this.apply(sub.id, plan.id, cycle, 'FREE-DOWNGRADE');
    const amount = cycle === 'YEARLY' ? plan.priceYearly : plan.priceMonthly;
    const ref = `VYSUB-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const inv = await this.prisma.db.subscriptionInvoice.create({
      data: { subscriptionId: sub.id, concept: `Plan ${plan.name} (${cycle === 'YEARLY' ? 'anual' : 'mensual'})|${plan.id}|${cycle}`, amount, gatewayRef: ref } as never,
    });
    await this.audit.log('billing.checkout', 'SubscriptionInvoice', inv.id, null, { plan: plan.code, cycle, amount });
    return { invoiceId: inv.id, reference: ref, amount, checkoutUrl: `${env().PANEL_URL}/plan/pago-simulado?ref=${ref}`, mode: env().PAYMENTS_MODE };
  }

  /** Confirmación de pago (webhook firmado o simulación en desarrollo). Idempotente por referencia. */
  async markPaid(reference: string) {
    const inv = await this.prisma.system.subscriptionInvoice.findUnique({ where: { gatewayRef: reference } });
    if (!inv) throw new NotFoundException('Factura no encontrada');
    if (inv.status === 'PAID') return { ok: true, duplicate: true };
    const [, planId, cycle] = inv.concept.split('|');
    await this.prisma.system.subscriptionInvoice.update({ where: { id: inv.id }, data: { status: 'PAID', paidAt: new Date() } });
    return runAsMerchant(inv.merchantId, () => this.apply(inv.subscriptionId, planId, cycle as 'MONTHLY' | 'YEARLY', reference));
  }

  private async apply(subscriptionId: string, planId: string, cycle: 'MONTHLY' | 'YEARLY', reference: string) {
    const merchantId = requireMerchantId();
    const before = await this.prisma.system.subscription.findUniqueOrThrow({ where: { id: subscriptionId }, include: { plan: true } });
    const plan = await this.prisma.system.plan.findUniqueOrThrow({ where: { id: planId } });
    const start = before.currentPeriodEnd > new Date() && before.planId === planId ? before.currentPeriodEnd : new Date();
    const end = new Date(start);
    if (plan.priceMonthly === 0) end.setUTCFullYear(end.getUTCFullYear() + 10);
    else if (cycle === 'YEARLY') end.setUTCFullYear(end.getUTCFullYear() + 1);
    else end.setUTCMonth(end.getUTCMonth() + 1);
    await this.prisma.system.subscription.update({ where: { id: subscriptionId }, data: { planId, billingCycle: cycle, status: 'ACTIVE', currentPeriodEnd: end, gatewayRef: reference } });
    await this.redis.del(planCacheKey(merchantId), 'public-plans');
    // Créditos de IA al pasar a Distribuidor (una vez por mes).
    if (plan.features.includes('ai') && plan.aiCreditsMonthly > 0) {
      const month = new Date().toISOString().slice(0, 7);
      const already = await this.prisma.system.creditLedger.findFirst({ where: { merchantId, reason: 'MONTHLY_GRANT', reference: month } });
      if (!already) await this.ai.grant(merchantId, plan.aiCreditsMonthly, 'MONTHLY_GRANT', month);
    }
    await this.audit.log('billing.plan_change', 'Subscription', subscriptionId, { plan: before.plan.code }, { plan: plan.code, cycle, until: end });
    return { ok: true, plan: plan.code, currentPeriodEnd: end };
  }

  async simulatePayment(reference: string) {
    if (env().PAYMENTS_MODE !== 'simulated' || env().NODE_ENV === 'production') throw new ForbiddenException('Solo en modo simulado');
    const inv = await this.prisma.db.subscriptionInvoice.findFirst({ where: { gatewayRef: reference } });
    if (!inv) throw new NotFoundException('Factura no encontrada');
    return this.markPaid(reference);
  }

  /** Webhook de la pasarela de suscripciones (firma HMAC). */
  async webhook(raw: Buffer | undefined, signature: string | undefined) {
    const secret = env().WOMPI_EVENTS_SECRET ?? env().INTERNAL_QUEUE_SECRET;
    if (!raw || !signature) return { ok: false };
    const expected = createHmac('sha256', secret).update(raw).digest('hex');
    if (signature.length !== expected.length || !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return { ok: false, invalid: true };
    const body = JSON.parse(raw.toString('utf8')) as { reference?: string; status?: string };
    if (body.status === 'APPROVED' && body.reference) await this.markPaid(body.reference);
    return { ok: true };
  }
}
