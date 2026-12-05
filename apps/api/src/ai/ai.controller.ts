import { BadRequestException, Body, Controller, Delete, Get, Injectable, Param, ParseUUIDPipe, Post, Put, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Worker } from 'bullmq';
import { ArrayMaxSize, IsArray, IsIn, IsOptional, IsString, IsUUID, Length, Matches, MaxLength } from 'class-validator';
import { requireMerchantId, runAsMerchant } from '../common/context';
import { RequireFeature, Roles } from '../common/decorators';
import { pageArgs, paged, PageQueryDto } from '../common/pagination';
import { QUEUES, redisConnection } from '../common/queues';
import { PlansService } from '../plans/plans.service';
import { PrismaService } from '../prisma/prisma.service';
import { uploadOptions } from '../products/products.controller';
import { WorkerExtension } from '../worker/worker-extensions';
import { AiGatewayService } from './ai-gateway.service';
import { AiOwnKeyService } from './ai-own-key.service';
import { AiService } from './ai.service';
import { ProductImagesAiService } from './product-images-ai.service';

class OrderTextDto {
  @IsString() @Length(3, 2000) text: string;
}

class MarketingDto {
  @IsString() @Length(3, 300) goal: string;
  @IsOptional() @IsUUID() productId?: string;
  @IsIn(['whatsapp', 'instagram', 'facebook', 'tiktok', 'campaign']) channel: string;
  @IsOptional() @IsIn(['cercano', 'formal', 'divertido', 'premium']) tone?: string;
}

class ReceiptDto {
  @IsOptional() @IsString() @MaxLength(300) hint?: string;
}

class BulkImagesDto {
  @IsOptional() @IsArray() @ArrayMaxSize(200) @IsUUID('4', { each: true }) productIds?: string[];
}

class OwnKeyDto {
  /** El formato exacto lo revisa AiOwnKeyService (mensaje amigable). */
  @IsString() @Length(20, 260) apiKey: string;
}

class PackDto {
  @IsString() @Matches(/^[A-Z0-9_]{3,20}$/) code: string;
}

/** Capa de IA: SOLO plan Distribuidor (guard HTTP + verificación en la pasarela). */
@ApiTags('ai')
@Controller('ai')
export class AiController {
  constructor(
    private readonly ai: AiService,
    private readonly gateway: AiGatewayService,
    private readonly plans: PlansService,
    private readonly prisma: PrismaService,
    private readonly productImages: ProductImagesAiService,
    private readonly ownKeys: AiOwnKeyService,
  ) {}

  /** Foto de producto generada con IA (queda de portada, marcada como foto de referencia). */
  @RequireFeature('ai')
  @Roles('OWNER', 'ADMIN', 'WAREHOUSE')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('products/:id/image')
  productImage(@Param('id', ParseUUIDPipe) id: string) {
    return this.productImages.generate(id);
  }

  /** Genera en segundo plano las fotos de los productos sin foto (o de los indicados). */
  @RequireFeature('ai')
  @Roles('OWNER', 'ADMIN', 'WAREHOUSE')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('products/images')
  productImagesBulk(@Body() dto: BulkImagesDto) {
    return this.productImages.queueBulk(dto.productIds);
  }

  /** Estado visible para todos los planes (el panel muestra candado e invitación). */
  @Get('status')
  async status() {
    const allowed = await this.plans.hasFeature('ai');
    const since = new Date(Date.now() - 30 * 86_400_000);
    const usage = allowed
      ? await this.prisma.db.aiUsageLog.groupBy({ by: ['feature'], where: { createdAt: { gte: since } }, _count: { _all: true }, _sum: { credits: true } })
      : [];
    return {
      allowed,
      upgradeTo: allowed ? null : 'DISTRIBUTOR',
      balance: allowed ? await this.gateway.balance() : 0,
      provider: this.gateway.provider.name,
      usageLast30Days: usage.map((u) => ({ feature: u.feature, calls: u._count._all, credits: u._sum.credits ?? 0 })),
      packs: allowed ? await this.plans.platformSetting('aiCreditPacks') : [],
      // Llave propia de Claude: solo la versión enmascarada (sk-ant-…XXXX), nunca la llave.
      ownKey: allowed ? await this.ownKeys.status() : null,
    };
  }

  /** Prueba (llamada de solo lectura a Anthropic) y guarda cifrada la llave propia de Claude. Solo el propietario. */
  @RequireFeature('ai')
  @Roles('OWNER')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Put('own-key')
  saveOwnKey(@Body() dto: OwnKeyDto) {
    return this.ownKeys.save(dto.apiKey);
  }

  /** Quita la llave propia: la IA vuelve a usar los créditos de VendeYa. Solo el propietario. */
  @RequireFeature('ai')
  @Roles('OWNER')
  @Delete('own-key')
  removeOwnKey() {
    return this.ownKeys.remove();
  }

  @RequireFeature('ai')
  @Roles('OWNER', 'ADMIN', 'WAREHOUSE')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('product-from-photo')
  @UseInterceptors(FileInterceptor('file', uploadOptions(5 * 1024 * 1024)))
  productFromPhoto(@UploadedFile() file?: Express.Multer.File, @Query('barcode') barcode?: string) {
    if (!file) throw new BadRequestException('Adjunta la foto');
    if (barcode && !/^\d{8,14}$/.test(barcode)) throw new BadRequestException('Código inválido');
    return this.ai.productFromPhoto(file.buffer, barcode);
  }

  @RequireFeature('ai')
  @Roles('OWNER', 'ADMIN', 'WAREHOUSE')
  @Throttle({ default: { limit: 10, ttl: 3_600_000 } })
  @Post('price-list')
  @UseInterceptors(FileInterceptor('file', uploadOptions(8 * 1024 * 1024)))
  priceList(@UploadedFile() file?: Express.Multer.File) {
    if (!file) throw new BadRequestException('Adjunta el PDF o la foto');
    return this.ai.queuePriceList(file.buffer);
  }

  @RequireFeature('ai')
  @Get('jobs/:id')
  job(@Param('id', ParseUUIDPipe) id: string) {
    return this.ai.job(id);
  }

  @RequireFeature('ai')
  @Roles('OWNER', 'ADMIN', 'SELLER', 'CHAT_AGENT')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('order-from-text')
  orderFromText(@Body() dto: OrderTextDto) {
    return this.ai.orderFromText(dto.text);
  }

  @RequireFeature('ai')
  @Roles('OWNER', 'ADMIN', 'SELLER', 'CHAT_AGENT')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('receipts/:paymentId')
  receipt(@Param('paymentId', ParseUUIDPipe) paymentId: string, @Body() dto: ReceiptDto) {
    return this.ai.readReceipt(paymentId, dto.hint);
  }

  @RequireFeature('ai')
  @Roles('OWNER', 'ADMIN')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('marketing-copy')
  marketing(@Body() dto: MarketingDto) {
    return this.ai.marketingCopy(dto);
  }

  @RequireFeature('ai')
  @Get('usage')
  async usage(@Query() q: PageQueryDto) {
    const { skip, take, page, pageSize } = pageArgs(q);
    const [items, total] = await Promise.all([
      this.prisma.db.aiUsageLog.findMany({ orderBy: { createdAt: 'desc' }, skip, take }),
      this.prisma.db.aiUsageLog.count(),
    ]);
    return paged(items.map((i) => ({ ...i, costUsd: Number(i.costUsd) })), total, page, pageSize);
  }

  /** Paquetes de créditos adicionales: solo Distribuidor (cobro por la pasarela, simulada en el MVP). */
  @RequireFeature('ai')
  @Roles('OWNER')
  @Post('credits/purchase')
  async purchase(@Body() dto: PackDto) {
    const packs = await this.plans.platformSetting('aiCreditPacks');
    const pack = packs.find((p) => p.code === dto.code);
    if (!pack) throw new BadRequestException('Paquete inválido');
    const merchantId = requireMerchantId();
    const sub = await this.prisma.db.subscription.findFirstOrThrow({ select: { id: true } });
    const ref = `AIPACK-${Date.now().toString(36)}`;
    await this.prisma.db.subscriptionInvoice.create({ data: { subscriptionId: sub.id, concept: `Créditos IA ${pack.credits}`, amount: pack.priceCOP, status: 'PAID', gatewayRef: ref, paidAt: new Date() } as never });
    await this.gateway.grant(merchantId, pack.credits, 'PURCHASE', ref);
    return { ok: true, credits: pack.credits, balance: await this.gateway.balance() };
  }
}

/** Extensión del worker: lotes de IA y recarga mensual de créditos del plan. */
@Injectable()
export class AiWorkerExtension implements WorkerExtension {
  constructor(
    private readonly ai: AiService,
    private readonly gateway: AiGatewayService,
    private readonly prisma: PrismaService,
    private readonly plans: PlansService,
    private readonly productImages: ProductImagesAiService,
  ) {}

  workers(connection: ReturnType<typeof redisConnection>) {
    return [
      new Worker(
        QUEUES.aiBatch,
        async (job) => {
          if (job.name === 'product-image') {
            const { merchantId, productId } = job.data as { merchantId: string; productId: string };
            return this.productImages.processJob(merchantId, productId);
          }
          const { merchantId, jobId, key } = job.data as { merchantId: string; jobId: string; key: string };
          await this.ai.processPriceList(merchantId, jobId, key);
        },
        { connection, concurrency: 2 },
      ),
    ];
  }

  async monthly() {
    const subs = await this.prisma.system.subscription.findMany({ where: { status: 'ACTIVE' }, include: { plan: true } });
    for (const s of subs) {
      if (!s.plan.features.includes('ai') || s.plan.aiCreditsMonthly <= 0) continue;
      const month = new Date().toISOString().slice(0, 7);
      const already = await this.prisma.system.creditLedger.findFirst({ where: { merchantId: s.merchantId, reason: 'MONTHLY_GRANT', reference: month } });
      if (!already) await this.gateway.grant(s.merchantId, s.plan.aiCreditsMonthly, 'MONTHLY_GRANT', month);
    }
  }
}

export async function grantInitialCredits(gateway: AiGatewayService, merchantId: string, credits: number) {
  await runAsMerchant(merchantId, () => gateway.grant(merchantId, credits, 'MONTHLY_GRANT', new Date().toISOString().slice(0, 7)));
}
