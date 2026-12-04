import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { requireMerchantId, runAsMerchant } from '../common/context';
import { QUEUES, QueueService } from '../common/queues';
import { PrismaService } from '../prisma/prisma.service';
import { ProductsService } from '../products/products.service';
import { AiGatewayService } from './ai-gateway.service';
import { createImageGen, ImageGenPort, productImagePrompt } from './image-gen.port';

/**
 * Fotos de producto generadas con IA (plan Distribuidor, con créditos). La foto queda como portada
 * y marcada "aiGenerated" para que el panel la muestre como foto de referencia.
 */
@Injectable()
export class ProductImagesAiService {
  private readonly logger = new Logger(ProductImagesAiService.name);
  readonly gen: ImageGenPort = createImageGen();

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: AiGatewayService,
    private readonly products: ProductsService,
    private readonly queues: QueueService,
  ) {}

  /** Genera y asigna la foto de un producto. Cobra créditos solo si la foto quedó guardada. */
  async generate(productId: string) {
    const { cost } = await this.gateway.assertAllowed('image');
    const p = await this.prisma.db.product.findFirst({
      where: { id: productId, deletedAt: null },
      select: { name: true, description: true, category: { select: { name: true } }, variants: { where: { deletedAt: null }, select: { title: true }, take: 3 }, _count: { select: { images: true } } },
    });
    if (!p) throw new NotFoundException('Producto no encontrado');
    if (p._count.images >= 10) throw new BadRequestException('Este producto ya tiene 10 imágenes (el máximo). Borra una para generar otra.');
    const attributes = p.variants.map((v) => v.title).filter((t) => t && t !== 'Única');
    const prompt = productImagePrompt({ name: p.name, category: p.category?.name, description: p.description, attributes });
    let result;
    try {
      result = await this.gen.generate(prompt, p.name);
    } catch (e) {
      await this.gateway.log('image', this.gen.name, null, false, null, 0, (e as Error).message);
      throw new BadRequestException((e as Error).message);
    }
    const image = await this.products.addImage(productId, result.image, { aiGenerated: true, asCover: true });
    await this.gateway.charge(cost, 'image');
    await this.gateway.log('image', result.model, null, true, null, cost, undefined, result.costUsd);
    return image;
  }

  /** Encola la generación para los productos sin foto (o los indicados). Devuelve cuántos quedaron en cola. */
  async queueBulk(productIds?: string[]) {
    const { cost } = await this.gateway.assertAllowed('image');
    const rows = await this.prisma.db.product.findMany({
      where: { deletedAt: null, images: { none: {} }, ...(productIds?.length ? { id: { in: productIds } } : {}) },
      select: { id: true },
      orderBy: { createdAt: 'asc' },
      take: 200,
    });
    if (!rows.length) return { queued: 0, credits: 0, message: 'Todos tus productos ya tienen foto.' };
    const balance = await this.gateway.balance();
    const affordable = Math.min(rows.length, Math.floor(balance / cost));
    if (affordable < 1) throw new BadRequestException('No tienes créditos de IA suficientes para generar fotos.');
    const merchantId = requireMerchantId();
    for (const r of rows.slice(0, affordable)) {
      await this.queues.add(QUEUES.aiBatch, 'product-image', { merchantId, productId: r.id }, { jobId: `img-${r.id}`, attempts: 2, backoff: { type: 'exponential', delay: 10_000 } });
    }
    return {
      queued: affordable,
      credits: affordable * cost,
      pending: rows.length - affordable,
      message: affordable < rows.length ? `Tus créditos alcanzan para ${affordable} de ${rows.length} productos sin foto.` : undefined,
    };
  }

  /** Trabajo de la cola: genera la foto si el producto sigue sin foto (idempotente). */
  async processJob(merchantId: string, productId: string) {
    return runAsMerchant(merchantId, async () => {
      const has = await this.prisma.db.productImage.count({ where: { productId } });
      if (has) return;
      try {
        await this.generate(productId);
      } catch (e) {
        this.logger.warn(`Foto IA de ${productId} no generada: ${(e as Error).message}`);
        if (/créditos/i.test((e as Error).message)) return; // sin créditos: no reintentar
        throw e;
      }
    });
  }
}
