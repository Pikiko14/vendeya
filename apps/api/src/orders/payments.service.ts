import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import { ctx, requireMerchantId } from '../common/context';
import { CryptoService } from '../common/crypto.service';
import { EventBus } from '../common/events';
import { env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { detectType, processImage } from '../storage/images';
import { StorageService } from '../storage/storage.service';
import { buildCheckoutUrl, verifyWompiEvent } from './wompi';

/** Puerto de pasarela de pago (Wompi/ePayco). Adaptador simulado para MVP y adaptador Wompi real. */
export interface PaymentGatewayPort {
  createCheckout(p: { reference: string; amountCOP: number; description: string; redirectUrl: string; publicKey?: string; integritySecret?: string }): Promise<{ url: string; reference: string }>;
  verifyEvent(rawBody: Buffer, headers: Record<string, string | undefined>, secret: string): { valid: boolean; reference?: string; status?: string; amountCOP?: number; transactionId?: string };
}

export class SimulatedGateway implements PaymentGatewayPort {
  async createCheckout(p: { reference: string; amountCOP: number; redirectUrl: string }) {
    return { url: `${env().APP_URL}/pago-simulado?ref=${encodeURIComponent(p.reference)}&monto=${p.amountCOP}`, reference: p.reference };
  }
  verifyEvent(rawBody: Buffer, headers: Record<string, string | undefined>, secret: string) {
    const sig = headers['x-signature'];
    const crypto = require('node:crypto') as typeof import('node:crypto');
    const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
    if (!sig || sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return { valid: false };
    const body = JSON.parse(rawBody.toString('utf8')) as { reference: string; status: string; amountCOP: number; transactionId: string };
    return { valid: true, ...body };
  }
}

/** Wompi: checkout con firma de integridad y eventos con checksum (ver ./wompi.ts). */
export class WompiGateway implements PaymentGatewayPort {
  async createCheckout(p: { reference: string; amountCOP: number; redirectUrl: string; publicKey?: string; integritySecret?: string }) {
    if (!p.publicKey || !p.integritySecret) {
      throw new BadRequestException('Configura la llave pública y el secreto de integridad de Wompi en Configuración › Pagos');
    }
    return { url: buildCheckoutUrl({ publicKey: p.publicKey, integritySecret: p.integritySecret, reference: p.reference, amountCOP: p.amountCOP, redirectUrl: p.redirectUrl }), reference: p.reference };
  }
  verifyEvent(rawBody: Buffer, _headers: Record<string, string | undefined>, secret: string) {
    const r = verifyWompiEvent(rawBody, secret);
    if (!r.valid) return { valid: false };
    const t = r.transaction;
    return { valid: true, reference: t.reference, status: t.status, amountCOP: t.amountCOP, transactionId: t.id };
  }
}

@Injectable()
export class PaymentsService {
  readonly gateway: PaymentGatewayPort;

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    private readonly events: EventBus,
    private readonly crypto: CryptoService,
  ) {
    this.gateway = env().PAYMENTS_MODE === 'live' ? new WompiGateway() : new SimulatedGateway();
  }

  private async order(orderId: string) {
    const o = await this.prisma.db.order.findFirst({ where: { id: orderId } });
    if (!o) throw new NotFoundException('Pedido no encontrado');
    return o;
  }

  /** Guarda el comprobante (imagen re-procesada o PDF validado) en almacenamiento privado. */
  async storeProof(file: Buffer): Promise<string> {
    const type = detectType(file);
    const merchantId = requireMerchantId();
    if (type === 'pdf') {
      if (file.length > 5 * 1024 * 1024) throw new BadRequestException('El archivo supera 5 MB');
      const key = `m/${merchantId}/proofs/${randomUUID()}.pdf`;
      await this.storage.put(key, file, 'application/pdf');
      return key;
    }
    const img = await processImage(file, 1600);
    const key = `m/${merchantId}/proofs/${randomUUID()}.webp`;
    await this.storage.put(key, img.main, 'image/webp');
    return key;
  }

  async add(orderId: string, dto: { method: string; amount: number; reference?: string }, proof?: Buffer, confirmed = false) {
    const o = await this.order(orderId);
    if (['CANCELLED', 'RETURNED'].includes(o.status)) throw new BadRequestException('El pedido está cancelado');
    if (dto.amount > o.total * 2) throw new BadRequestException('Monto fuera de rango');
    const proofKey = proof ? await this.storeProof(proof) : null;
    const p = await this.prisma.db.payment.create({
      data: { orderId, method: dto.method, amount: dto.amount, reference: dto.reference, proofKey, status: 'PENDING' } as never,
    });
    this.events.emit('payment.created', { merchantId: requireMerchantId(), orderId, paymentId: p.id });
    if (confirmed) return this.confirm(p.id);
    return p;
  }

  async confirm(paymentId: string) {
    const p = await this.prisma.db.payment.findFirst({ where: { id: paymentId } });
    if (!p) throw new NotFoundException('Pago no encontrado');
    await this.prisma.tx(async (tx) => {
      const c = await tx.payment.updateMany({ where: { id: paymentId, status: { in: ['PENDING', 'REVIEW'] } }, data: { status: 'CONFIRMED', confirmedById: ctx().userId ?? null, confirmedAt: new Date() } });
      if (c.count !== 1) throw new BadRequestException('El pago ya fue procesado');
      const o = await tx.order.update({ where: { id: p.orderId }, data: { paidTotal: { increment: p.amount } } });
      await tx.order.update({ where: { id: o.id }, data: { paymentStatus: o.paidTotal >= o.total ? 'PAID' : 'PARTIAL' } });
    });
    await this.audit.log('payment.confirm', 'Payment', paymentId, { status: p.status }, { status: 'CONFIRMED', amount: p.amount });
    this.events.emit('accounting.source', { merchantId: requireMerchantId(), sourceType: 'PAYMENT', sourceId: paymentId });
    return this.prisma.db.payment.findFirst({ where: { id: paymentId } });
  }

  async reject(paymentId: string) {
    const c = await this.prisma.db.payment.updateMany({ where: { id: paymentId, status: { in: ['PENDING', 'REVIEW'] } }, data: { status: 'REJECTED', confirmedById: ctx().userId ?? null, confirmedAt: new Date() } });
    if (!c.count) throw new NotFoundException('Pago pendiente no encontrado');
    await this.audit.log('payment.reject', 'Payment', paymentId);
    return this.prisma.db.payment.findFirst({ where: { id: paymentId } });
  }

  /** URL firmada de corta duración (5 min) para ver el comprobante. */
  async proofUrl(paymentId: string) {
    const p = await this.prisma.db.payment.findFirst({ where: { id: paymentId }, select: { proofKey: true } });
    if (!p?.proofKey) throw new NotFoundException('Sin comprobante');
    return { url: await this.storage.signedUrl(p.proofKey, 'private'), expiresIn: 300 };
  }

  /** Checkout en línea (Pro+) con referencia única por pedido. */
  async checkout(orderId: string, redirectUrl: string) {
    const o = await this.order(orderId);
    const m = await this.prisma.db.merchant.findFirstOrThrow({ select: { paymentGatewayEnc: true } });
    const cfg = m.paymentGatewayEnc ? (JSON.parse(this.crypto.decrypt(m.paymentGatewayEnc) ?? '{}') as { publicKey?: string; integritySecret?: string }) : {};
    const reference = `VY-${o.id.slice(0, 8)}-${Date.now().toString(36)}`;
    const amount = o.total - o.paidTotal;
    if (amount <= 0) throw new BadRequestException('El pedido ya está pagado');
    // Primero el enlace (valida las llaves); solo entonces se registra el pago pendiente.
    const link = await this.gateway.createCheckout({ reference, amountCOP: amount, description: `Pedido #${o.number}`, redirectUrl, publicKey: cfg.publicKey, integritySecret: cfg.integritySecret });
    await this.prisma.db.payment.create({ data: { orderId, method: 'ONLINE', amount, status: 'PENDING', gatewayRef: reference } as never });
    return link;
  }

  /** Webhook de pasarela: firma verificada + idempotencia por referencia. */
  async handleGatewayEvent(rawBody: Buffer | undefined, headers: Record<string, string | undefined>) {
    if (!rawBody || rawBody.length > 64 * 1024) return { ok: false };
    let reference: string | undefined;
    try {
      const parsed = JSON.parse(rawBody.toString('utf8'));
      reference = parsed.reference ?? parsed?.data?.transaction?.reference;
    } catch {
      return { ok: false };
    }
    if (!reference || !/^VY-[a-f0-9]{8}-[a-z0-9]+$/.test(reference)) return { ok: false };
    const payment = await this.prisma.system.payment.findUnique({ where: { gatewayRef: reference } });
    if (!payment) return { ok: false };
    const merchant = await this.prisma.system.merchant.findUniqueOrThrow({ where: { id: payment.merchantId }, select: { paymentGatewayEnc: true } });
    const cfg = merchant.paymentGatewayEnc ? (JSON.parse(this.crypto.decrypt(merchant.paymentGatewayEnc) ?? '{}') as { eventsSecret?: string }) : {};
    const secret = cfg.eventsSecret ?? env().WOMPI_EVENTS_SECRET ?? '';
    if (!secret) return { ok: false };
    const evt = this.gateway.verifyEvent(rawBody, headers, secret);
    if (!evt.valid) return { ok: false, invalidSignature: true };
    if (payment.status !== 'PENDING') return { ok: true, duplicate: true };
    const { runAsMerchant } = await import('../common/context');
    await runAsMerchant(payment.merchantId, async () => {
      if (evt.status === 'APPROVED' && evt.amountCOP === payment.amount) await this.confirm(payment.id);
      else if (evt.status === 'APPROVED') await this.prisma.db.payment.update({ where: { id: payment.id }, data: { status: 'REVIEW' } });
      else await this.reject(payment.id);
    });
    return { ok: true };
  }
}
