import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import { LIMITS, normalizeColombianPhone, type OrderStatus } from '@vendeya/shared';
import type { Request, Response } from 'express';
import { runAsMerchant } from '../common/context';
import { Public, RequireFeature, Roles } from '../common/decorators';
import { RedisService } from '../common/redis.service';
import { TurnstileService } from '../common/turnstile.service';
import { AlertService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { uploadOptions } from '../products/products.controller';
import { PublicCatalogService } from '../store/public-catalog.service';
import { CreateOrderDto, OrderQueryDto, PanelQuoteDto, PaymentDto, PublicOrderDto, QuoteDto, TransitionDto } from './orders.dto';
import { OrderPricingService } from './order-pricing.service';
import { OrdersService } from './orders.service';
import { PaymentsService } from './payments.service';
import { PdfService } from './pdf.service';

const SELL = ['OWNER', 'ADMIN', 'SELLER', 'CHAT_AGENT'] as const;
const IDEMPOTENCY = /^[A-Za-z0-9-]{16,64}$/;

@ApiTags('orders')
@Controller('orders')
export class OrdersController {
  constructor(
    private readonly orders: OrdersService,
    private readonly payments: PaymentsService,
    private readonly pdf: PdfService,
    private readonly prisma: PrismaService,
  ) {}

  @Get()
  list(@Query() q: OrderQueryDto) {
    return this.orders.list(q);
  }

  @Roles(...SELL)
  @Post('quote')
  async quote(@Body() dto: PanelQuoteDto) {
    let priceListId = dto.priceListId ?? null;
    if (!priceListId && dto.customerId) {
      priceListId = (await this.prisma.db.customer.findFirst({ where: { id: dto.customerId }, select: { priceListId: true } }))?.priceListId ?? null;
    }
    return this.orders.quote(dto.items, dto.delivery, 'B2B', priceListId);
  }

  @Roles(...SELL, 'WAREHOUSE')
  @Post()
  create(@Body() dto: CreateOrderDto, @Headers('idempotency-key') key?: string) {
    if (key && !IDEMPOTENCY.test(key)) throw new BadRequestException('Idempotency-Key inválida');
    return this.orders.createFromPanel(dto, key ? `panel:${key}` : undefined).then((r) => r.order);
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.orders.get(id);
  }

  @Roles(...SELL, 'WAREHOUSE')
  @Post(':id/status')
  transition(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TransitionDto) {
    return this.orders.transition(id, dto.status as OrderStatus, dto.note);
  }

  @Roles(...SELL)
  @Post(':id/repeat')
  repeat(@Param('id', ParseUUIDPipe) id: string) {
    return this.orders.repeat(id).then((r) => r.order);
  }

  @Roles(...SELL)
  @Post(':id/payments')
  @UseInterceptors(FileInterceptor('proof', uploadOptions(5 * 1024 * 1024)))
  addPayment(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PaymentDto, @UploadedFile() proof?: Express.Multer.File) {
    return this.payments.add(id, dto, proof?.buffer);
  }

  @Roles('OWNER', 'ADMIN', 'SELLER', 'CHAT_AGENT')
  @Post('payments/:paymentId/confirm')
  confirmPayment(@Param('paymentId', ParseUUIDPipe) paymentId: string) {
    return this.payments.confirm(paymentId);
  }

  @Roles('OWNER', 'ADMIN', 'SELLER', 'CHAT_AGENT')
  @Post('payments/:paymentId/reject')
  rejectPayment(@Param('paymentId', ParseUUIDPipe) paymentId: string) {
    return this.payments.reject(paymentId);
  }

  @Get('payments/:paymentId/proof')
  proof(@Param('paymentId', ParseUUIDPipe) paymentId: string) {
    return this.payments.proofUrl(paymentId);
  }

  @Roles('OWNER', 'ADMIN', 'SELLER')
  @RequireFeature('onlinePayments')
  @Post(':id/checkout')
  checkout(@Param('id', ParseUUIDPipe) id: string) {
    return this.payments.checkout(id, `${process.env.STOREFRONT_URL ?? ''}/pedido`);
  }

  @Get(':id/receipt.pdf')
  async receipt(@Param('id', ParseUUIDPipe) id: string, @Res({ passthrough: true }) res: Response) {
    const o = await this.orders.get(id);
    const m = await this.prisma.db.merchant.findFirstOrThrow({ select: { name: true, legalId: true } });
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="pedido-${o.number}.pdf"` });
    return new StreamableFile(await this.pdf.render(m, o));
  }
}

/** Pedidos públicos del catálogo: captcha, idempotencia, rate limit por IP y por celular. */
@ApiTags('public')
@Public()
@Controller('public')
export class PublicOrdersController {
  constructor(
    private readonly catalog: PublicCatalogService,
    private readonly orders: OrdersService,
    private readonly payments: PaymentsService,
    private readonly turnstile: TurnstileService,
    private readonly redis: RedisService,
    private readonly alerts: AlertService,
    private readonly prisma: PrismaService,
  ) {}

  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post('stores/:slug/cart/quote')
  @HttpCode(200)
  quote(@Param('slug') slug: string, @Body() dto: QuoteDto) {
    return this.catalog.withStore(slug, async () => OrderPricingService.publicView(await this.orders.quote(dto.items, dto.delivery, 'CATALOG')));
  }

  @Throttle({ default: { limit: 10, ttl: 600_000 } })
  @Post('stores/:slug/orders')
  async create(@Param('slug') slug: string, @Body() dto: PublicOrderDto, @Req() req: Request, @Headers('idempotency-key') key?: string) {
    if (!key || !IDEMPOTENCY.test(key)) throw new BadRequestException('Falta el encabezado Idempotency-Key');
    if (!(await this.turnstile.verify(dto.captchaToken, req.ip))) {
      await this.alerts.track('orders.captcha_failed', req.ip ?? '-', 20, 600);
      throw new ForbiddenException({ message: 'No pudimos verificar que eres una persona. Recarga la página.', code: 'CAPTCHA_FAILED' });
    }
    const phone = normalizeColombianPhone(dto.customer.phone);
    if (!phone) throw new BadRequestException('Celular inválido');
    if (dto.paymentMethod === 'ONLINE') throw new BadRequestException('El pago en línea se inicia después de crear el pedido');
    return this.catalog.withStore(slug, async (ref) => {
      // Límite por celular (además del límite por IP del throttler).
      const perPhone = await this.redis.hit(`order-phone:${ref.id}:${phone}`, 3600);
      if (perPhone > 5) throw new ForbiddenException({ message: 'Demasiados pedidos desde este celular. Intenta más tarde.', code: 'RATE_LIMITED' });
      const m = await this.prisma.db.merchant.findFirstOrThrow({ select: { paymentMethods: true } });
      const enabled = (m.paymentMethods as Array<{ code: string; enabled: boolean }>).some((p) => p.code === dto.paymentMethod && p.enabled);
      if (!enabled) throw new BadRequestException('Método de pago no disponible');
      const { order, replayed } = await this.orders.create({
        items: dto.items,
        customer: { name: dto.customer.name, phone },
        delivery: dto.delivery,
        channel: 'CATALOG',
        paymentMethod: dto.paymentMethod,
        notes: dto.notes,
        idempotencyKey: `pub:${key}`,
        consents: { dataPolicy: dto.consents.dataPolicy, marketing: !!dto.consents.marketing, source: 'CATALOG', ip: req.ip },
        availabilityChannel: 'CATALOG',
        maxPendingPerPhone: LIMITS.maxPendingOrdersPerPhone,
      });
      return { token: order.publicToken, number: order.number, total: order.total, status: order.status, reservationExpiresAt: order.reservationExpiresAt, replayed };
    });
  }

  private async byToken(token: string) {
    if (!/^[A-Za-z0-9_-]{20,40}$/.test(token)) throw new NotFoundException('Pedido no encontrado');
    const o = await this.prisma.system.order.findUnique({ where: { publicToken: token }, select: { id: true, merchantId: true } });
    if (!o) throw new NotFoundException('Pedido no encontrado');
    return o;
  }

  /** Estado del pedido por token opaco (sin datos personales completos). */
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get('orders/:token')
  async status(@Param('token') token: string) {
    const ref = await this.byToken(token);
    return runAsMerchant(ref.merchantId, async () => {
      const o = await this.orders.get(ref.id, false);
      const m = await this.prisma.db.merchant.findFirstOrThrow({ select: { name: true, slug: true, whatsappPhone: true, paymentMethods: true } });
      const method = (m.paymentMethods as Array<{ code: string; accountName?: string; accountKey?: string; instructions?: string }>).find((p) => p.code === o.paymentMethod);
      return {
        number: o.number,
        status: o.status,
        createdAt: o.createdAt,
        store: { name: m.name, slug: m.slug, whatsappPhone: m.whatsappPhone },
        customerName: o.customer?.name?.split(' ')[0] ?? null,
        deliveryType: o.deliveryType,
        items: o.items.map((i) => ({ productName: i.productName, variantTitle: i.variantTitle, saleUnitName: i.saleUnitName, quantity: i.quantity, unitPrice: i.unitPrice, total: i.total })),
        subtotal: o.subtotal,
        deliveryCost: o.deliveryCost,
        total: o.total,
        paidTotal: o.paidTotal,
        paymentStatus: o.paymentStatus,
        paymentMethod: o.paymentMethod,
        paymentInstructions: method ? { accountName: method.accountName, accountKey: method.accountKey, instructions: method.instructions } : null,
        reservationExpiresAt: o.reservationExpiresAt,
        history: o.history.map((h) => ({ status: h.toStatus, at: h.createdAt })),
        proofUploaded: o.payments.some((p) => !!p.proofKey),
      };
    });
  }

  @Throttle({ default: { limit: 5, ttl: 600_000 } })
  @Post('orders/:token/payment-proof')
  @UseInterceptors(FileInterceptor('file', uploadOptions(5 * 1024 * 1024)))
  async proof(@Param('token') token: string, @UploadedFile() file?: Express.Multer.File) {
    if (!file) throw new BadRequestException('Adjunta la foto del comprobante');
    const ref = await this.byToken(token);
    return runAsMerchant(ref.merchantId, async () => {
      const o = await this.orders.get(ref.id, false);
      if (o.payments.filter((p) => p.proofKey).length >= 3) throw new BadRequestException('Ya recibimos tus comprobantes');
      await this.payments.add(ref.id, { method: o.paymentMethod ?? 'TRANSFER', amount: o.total - o.paidTotal || o.total, reference: 'Comprobante del cliente' }, file.buffer);
      return { ok: true };
    });
  }
}

/** Webhooks de pasarelas de pago (firma verificada, idempotente). */
@ApiTags('webhooks')
@Public()
@SkipThrottle()
@Controller('webhooks/payments')
export class PaymentWebhookController {
  constructor(private readonly payments: PaymentsService) {}

  @Post(':provider')
  @HttpCode(200)
  async event(@Param('provider') provider: string, @Req() req: Request & { rawBody?: Buffer }) {
    if (!['wompi', 'simulated', 'epayco'].includes(provider)) throw new NotFoundException();
    const res = await this.payments.handleGatewayEvent(req.rawBody, req.headers as Record<string, string>);
    if (res.invalidSignature) throw new ForbiddenException('Firma inválida');
    return { received: true };
  }
}
