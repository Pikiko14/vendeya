import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { slugify } from '@vendeya/shared';
import { randomUUID } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import { RedisService } from '../common/redis.service';
import { requireMerchantId } from '../common/context';
import { storeCachePrefix } from '../merchants/merchants.service';
import { PlansService } from '../plans/plans.service';
import { PrismaService } from '../prisma/prisma.service';
import { processImage } from '../storage/images';
import { StorageService } from '../storage/storage.service';
import { CategoryDto, PriceListDto, PricesDto } from './products.dto';

/** Categorías (árbol) y listas de precios. */
@Injectable()
export class CatalogAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly plans: PlansService,
    private readonly redis: RedisService,
    private readonly storage: StorageService,
  ) {}

  private invalidate() {
    return this.redis.delPrefix(storeCachePrefix(requireMerchantId()));
  }

  async categoriesTree() {
    const rows = await this.prisma.db.category.findMany({
      where: { deletedAt: null },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      select: { id: true, name: true, slug: true, parentId: true, sortOrder: true, imageKey: true, imageThumbKey: true, imageBlur: true, _count: { select: { products: { where: { deletedAt: null } } } } },
    });
    const signed = await Promise.all(
      rows.map(async ({ imageKey, imageThumbKey, imageBlur, ...r }) => ({
        ...r,
        imageUrl: await this.storage.signedUrl(imageKey),
        imageThumbUrl: await this.storage.signedUrl(imageThumbKey),
        imageBlur: imageBlur ?? null,
      })),
    );
    type Node = (typeof signed)[number] & { children: Node[] };
    const map = new Map<string, Node>(signed.map((r) => [r.id, { ...r, children: [] }]));
    const roots: Node[] = [];
    for (const n of map.values()) (n.parentId && map.get(n.parentId) ? map.get(n.parentId)!.children : roots).push(n);
    return roots;
  }

  private async uniqueSlug(name: string, excludeId?: string) {
    const base = slugify(name) || 'categoria';
    for (let i = 1; i < 50; i++) {
      const slug = i === 1 ? base : `${base}-${i}`;
      if (!(await this.prisma.db.category.findFirst({ where: { slug, id: excludeId ? { not: excludeId } : undefined } }))) return slug;
    }
    throw new BadRequestException('Nombre de categoría repetido');
  }

  private async assertParent(parentId: string | null | undefined, selfId?: string) {
    if (!parentId) return;
    // Evita ciclos y profundidad excesiva (máx. 4 niveles).
    let current: string | null = parentId;
    for (let depth = 0; current; depth++) {
      if (current === selfId) throw new BadRequestException('Una categoría no puede ser su propia subcategoría');
      if (depth > 3) throw new BadRequestException('Máximo 4 niveles de categorías');
      const c: { parentId: string | null } | null = await this.prisma.db.category.findFirst({
        where: { id: current, deletedAt: null },
        select: { parentId: true },
      });
      if (!c) throw new BadRequestException('Categoría padre inválida');
      current = c.parentId;
    }
  }

  async createCategory(dto: CategoryDto) {
    await this.assertParent(dto.parentId);
    const c = await this.prisma.db.category.create({ data: { ...dto, slug: await this.uniqueSlug(dto.name) } as never });
    await this.invalidate();
    return c;
  }

  async updateCategory(id: string, dto: Partial<CategoryDto>) {
    const before = await this.prisma.db.category.findFirst({ where: { id, deletedAt: null } });
    if (!before) throw new NotFoundException('Categoría no encontrada');
    if (dto.parentId !== undefined) await this.assertParent(dto.parentId, id);
    const c = await this.prisma.db.category.update({
      where: { id },
      data: { ...dto, ...(dto.name && dto.name !== before.name ? { slug: await this.uniqueSlug(dto.name, id) } : {}) },
    });
    await this.invalidate();
    return c;
  }

  /**
   * Imagen de la categoría por el pipeline seguro: tipo por magic bytes, re-codificación con sharp
   * (sin metadatos/EXIF), WebP 800 px + miniatura cuadrada 480 px, bucket privado con URL firmada.
   */
  async setCategoryImage(id: string, file: Buffer | undefined) {
    if (!file?.length) throw new BadRequestException('Adjunta una imagen');
    const c = await this.prisma.db.category.findFirst({ where: { id, deletedAt: null }, select: { id: true, imageKey: true, imageThumbKey: true } });
    if (!c) throw new NotFoundException('Categoría no encontrada');
    const img = await processImage(file, 800);
    const base = `m/${requireMerchantId()}/categories/${randomUUID()}`;
    await this.storage.put(`${base}.webp`, img.main, 'image/webp');
    await this.storage.put(`${base}-sq.webp`, img.thumb, 'image/webp');
    await this.prisma.db.category.update({ where: { id }, data: { imageKey: `${base}.webp`, imageThumbKey: `${base}-sq.webp`, imageBlur: img.blurDataUrl } });
    for (const k of [c.imageKey, c.imageThumbKey]) if (k) await this.storage.delete(k).catch(() => undefined);
    await this.audit.log('category.image', 'Category', id, { hadImage: !!c.imageKey }, { image: true });
    await this.invalidate();
    return { imageUrl: await this.storage.signedUrl(`${base}.webp`), imageThumbUrl: await this.storage.signedUrl(`${base}-sq.webp`), imageBlur: img.blurDataUrl };
  }

  async removeCategoryImage(id: string) {
    const c = await this.prisma.db.category.findFirst({ where: { id, deletedAt: null }, select: { id: true, imageKey: true, imageThumbKey: true } });
    if (!c) throw new NotFoundException('Categoría no encontrada');
    await this.prisma.db.category.update({ where: { id }, data: { imageKey: null, imageThumbKey: null, imageBlur: null } });
    for (const k of [c.imageKey, c.imageThumbKey]) if (k) await this.storage.delete(k).catch(() => undefined);
    if (c.imageKey) await this.audit.log('category.image_removed', 'Category', id, { hadImage: true }, { image: false });
    await this.invalidate();
  }

  async deleteCategory(id: string) {
    const c = await this.prisma.db.category.findFirst({ where: { id, deletedAt: null } });
    if (!c) throw new NotFoundException('Categoría no encontrada');
    await this.prisma.tx(async (tx) => {
      await tx.category.update({ where: { id }, data: { deletedAt: new Date() } });
      await tx.category.updateMany({ where: { parentId: id }, data: { parentId: c.parentId } });
      await tx.product.updateMany({ where: { categoryId: id }, data: { categoryId: c.parentId } });
    });
    await this.invalidate();
  }

  // ───────────── Listas de precios ─────────────

  listPriceLists() {
    return this.prisma.db.priceList.findMany({
      where: { deletedAt: null },
      orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
      include: { _count: { select: { prices: true } } },
    });
  }

  async createPriceList(dto: PriceListDto) {
    await this.plans.assertLimit('priceLists');
    const pl = await this.prisma.db.priceList.create({ data: dto as never });
    await this.audit.log('price_list.create', 'PriceList', pl.id, null, dto);
    return pl;
  }

  async updatePriceList(id: string, dto: Partial<PriceListDto>) {
    await this.getPriceList(id);
    return this.prisma.db.priceList.update({ where: { id }, data: dto });
  }

  async deletePriceList(id: string) {
    const pl = await this.getPriceList(id);
    if (pl.isDefault) throw new BadRequestException('No puedes eliminar la lista de precios principal');
    await this.prisma.db.priceList.update({ where: { id }, data: { deletedAt: new Date() } });
    await this.audit.log('price_list.delete', 'PriceList', id);
  }

  async getPriceList(id: string) {
    const pl = await this.prisma.db.priceList.findFirst({ where: { id, deletedAt: null } });
    if (!pl) throw new NotFoundException('Lista de precios no encontrada');
    return pl;
  }

  async listPrices(id: string) {
    await this.getPriceList(id);
    return this.prisma.db.price.findMany({
      where: { priceListId: id },
      include: { variant: { select: { id: true, sku: true, title: true, price: true, product: { select: { name: true } } } } },
      take: 2000,
    });
  }

  async setPrices(id: string, dto: PricesDto) {
    await this.getPriceList(id);
    const variantIds = [...new Set(dto.items.map((i) => i.variantId))];
    const valid = await this.prisma.db.variant.count({ where: { id: { in: variantIds }, deletedAt: null } });
    if (valid !== variantIds.length) throw new BadRequestException('Variante inválida');
    const before = await this.prisma.db.price.findMany({ where: { priceListId: id, variantId: { in: variantIds } } });
    const merchantId = requireMerchantId();
    await this.prisma.tx(async (tx) => {
      for (const item of dto.items) {
        await tx.price.upsert({
          where: { priceListId_variantId: { priceListId: id, variantId: item.variantId } },
          create: { merchantId, priceListId: id, variantId: item.variantId, price: item.price } as never,
          update: { price: item.price },
        });
      }
    });
    await this.audit.log('price_list.prices', 'PriceList', id, before.map((b) => ({ variantId: b.variantId, price: b.price })), dto.items);
    await this.invalidate();
    return this.listPrices(id);
  }

  async removePrice(id: string, variantId: string) {
    await this.getPriceList(id);
    await this.prisma.db.price.deleteMany({ where: { priceListId: id, variantId } });
  }
}
