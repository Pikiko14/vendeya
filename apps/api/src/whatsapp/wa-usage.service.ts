import { Injectable, Logger } from '@nestjs/common';
import { requireMerchantId } from '../common/context';
import { AlertService } from '../audit/audit.service';
import { PlansService } from '../plans/plans.service';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Medidor de consumo de WhatsApp Cloud: mensajes de servicio del mes vs. 1.000 gratis por número,
 * plantillas por categoría y costo estimado con la tarifa COP configurable en el panel de plataforma.
 */
@Injectable()
export class WaUsageService {
  private readonly logger = new Logger(WaUsageService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly plans: PlansService,
    private readonly alerts: AlertService,
  ) {}

  month(at = new Date()) {
    return new Date(at.getTime() - 5 * 3600_000).toISOString().slice(0, 7);
  }

  async record(channelId: string, kind: 'service' | 'utility' | 'marketing' | 'referral', count = 1) {
    const merchantId = requireMerchantId();
    const month = this.month();
    const field = { service: 'serviceMessages', utility: 'templatesUtility', marketing: 'templatesMarketing', referral: 'referralConversations' }[kind];
    const row = await this.prisma.db.waUsageMonthly.upsert({
      where: { channelId_month: { channelId, month } },
      create: { channelId, month, [field]: count } as never,
      update: { [field]: { increment: count } },
    });
    const t = await this.plans.platformSetting('waTariffs');
    const billableService = Math.max(row.serviceMessages - t.freeServicePerMonth, 0);
    const cost = billableService * t.serviceCOP + row.templatesUtility * t.utilityCOP + row.templatesMarketing * t.marketingCOP;
    await this.prisma.db.waUsageMonthly.update({ where: { id: row.id }, data: { estimatedCostCOP: cost } });
    if (!row.alert80SentAt && row.serviceMessages >= t.freeServicePerMonth * 0.8) {
      await this.prisma.db.waUsageMonthly.update({ where: { id: row.id }, data: { alert80SentAt: new Date() } });
      await this.alerts.raise('whatsapp.free_tier_80', 'LOW', { channelId, month, used: row.serviceMessages }, merchantId);
    }
  }

  async summary() {
    const month = this.month();
    const [rows, tariffs, channels] = await Promise.all([
      this.prisma.db.waUsageMonthly.findMany({ where: { month } }),
      this.plans.platformSetting('waTariffs'),
      this.prisma.db.channel.findMany({ where: { type: 'WHATSAPP', deletedAt: null }, select: { id: true, name: true, provider: true, phoneNumber: true } }),
    ]);
    return {
      month,
      tariffs,
      channels: channels.map((c) => {
        const r = rows.find((x) => x.channelId === c.id);
        const used = r?.serviceMessages ?? 0;
        return {
          ...c,
          serviceMessages: used,
          freeServicePerMonth: tariffs.freeServicePerMonth,
          freePercentUsed: Math.round((used / tariffs.freeServicePerMonth) * 100),
          templatesUtility: r?.templatesUtility ?? 0,
          templatesMarketing: r?.templatesMarketing ?? 0,
          referralConversations: r?.referralConversations ?? 0,
          estimatedCostCOP: r?.estimatedCostCOP ?? 0,
          alert80: !!r?.alert80SentAt,
        };
      }),
    };
  }
}
