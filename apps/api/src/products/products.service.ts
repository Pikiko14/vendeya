import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { slugify, TAX_CODES, taxCodeFromRate, type TaxCode } from '@vendeya/shared';
import { randomUUID } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import { requireMerchantId } from '../common/context';
import { pageArgs, paged } from '../common/pagination';
import { RedisService } from '../common/redis.service';
import { storeCachePrefix } from '../merchants/merchants.service';
import { PlansService } from '../plans/plans.service';
import { PrismaService, Tx } from '../prisma/prisma.service';
import { processImage } from '../storage/images';
import { StorageService } from '../storage/storage.service';
import { ProductDto, ProductQueryDto, UpdateProductDto, VariantDto } from './products.dto';
import { attrsKey, variantMatrix, variantTitle } from './pricing';

const MAX_VARIANTS = 100;

@Injectable()
export class ProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly plans: PlansService,
    private readonly storage: StorageService,
    private readonly redis: RedisService,
  ) {}

  async invalidateCatalog() {
    await this.redis.delPrefix(storeCachePrefix(requireMerchantId()));
  }

  async list(q: ProductQueryDto) {
    const { skip, take, page, pageSize } = pageArgs(q);
    const where: Prisma.ProductWhereInput = { deletedAt: null };
    if (q.categoryId) where.categoryId = q.categoryId;
    if (q.status) where.status = q.status;
    if (q.barcode) where.variants = { some: { barcode: q.barcode, deletedAt: null } };
    if (q.q) {
      where.OR = [
        { name: { contains: q.q, mode: 'insensitive' } },
        { brand: { contains: q.q, mode: 'insensitive' } },
        { tags: { has: q.q.toLowerCase() } },
        { variants: { some: { OR: [{ sku: { contains: q.q, mode: 'insensitive' } }, { barcode: q.q }], deletedAt: null } } },
      ];
    }
    const orderBy: Prisma.ProductOrderByWithRelationInput =
      q.sort === 'name' ? { name: 'asc' } : q.sort === 'createdAt' ? { createdAt: 'desc' } : { updatedAt: 'desc' };
    const [rows, total] = await Promise.all([
      this.prisma.db.product.findMany({
        where,
        orderBy,
        skip,
        take,
        select: {
          id: true,
          name: true,
          slug: true,
          brand: true,
          status: true,
          featured: true,
          taxRate: true,
          taxCode: true,
          updatedAt: true,
          category: { select: { id: true, name: true } },
          images: { select: { thumbKey: true, blurDataUrl: true }, orderBy: { sortOrder: 'asc' }, take: 1 },
          variants: {
            where: { deletedAt: null },
            select: {
              id: true,
              sku: true,
              title: true,
              barcode: true,
              price: true,
              salePrice: true,
              active: true,
              stockLevels: { select: { onHand: true, reserved: true } },
            },
          },
        },
      }),
      this.prisma.db.product.count({ where }),
    ]);
    const items = await Promise.all(
      rows.map(async ({ images, variants, ...p }) => ({
        ...p,
        thumbUrl: await this.storage.signedUrl(images[0]?.thumbKey),
        blurDataUrl: images[0]?.blurDataUrl ?? null,
        variants: variants.map(({ stockLevels, ...v }) => ({
          ...v,
          onHand: stockLevels.reduce((s, l) => s + l.onHand, 0),
          available: stockLevels.reduce((s, l) => s + l.onHand - l.reserved, 0),
        })),
        priceFrom: Math.min(...variants.map((v) => v.price)),
      })),
    );
    return paged(items, total, page, pageSize);
  }

  /** Todas las unidades de venta activas del comercio (RLS por comercio), para sincronización masiva. */
  async allSaleUnits() {
    return this.prisma.db.saleUnit.findMany({
      where: { deletedAt: null, product: { deletedAt: null } },
      select: { id: true, productId: true, name: true, factor: true, price: true, barcode: true, isDefault: true },
      orderBy: [{ productId: 'asc' }, { factor: 'asc' }],
      take: 50_000,
    });
  }

  async get(id: string) {
    const p = await this.prisma.db.product.findFirst({
      where: { id, deletedAt: null },
      include: {
        category: { select: { id: true, name: true } },
        images: { orderBy: { sortOrder: 'asc' } },
        saleUnits: { where: { deletedAt: null }, orderBy: { factor: 'asc' } },
        variants: {
          where: { deletedAt: null },
          orderBy: { createdAt: 'asc' },
          include: {
            prices: { select: { priceListId: true, price: true } },
            stockLevels: { select: { locationId: true, onHand: true, reserved: true, minStock: true, avgCost: true } },
          },
        },
      },
    });
    if (!p) throw new NotFoundException('Producto no encontrado');
    const images = await Promise.all(
      p.images.map(async (img) => ({
        ...img,
        url: await this.storage.signedUrl(img.key),
        thumbUrl: await this.storage.signedUrl(img.thumbKey),
      })),
    );
    return { ...p, images, variants: p.variants.map((v) => ({ ...v, cost: v.cost ? Number(v.cost) : null })) };
  }

  private async uniqueSlug(name: string, excludeId?: string) {
    const base = slugify(name) || 'producto';
    for (let i = 0; i < 50; i++) {
      const slug = i === 0 ? base : `${base}-${i + 1}`;
      const exists = await this.prisma.db.product.findFirst({ where: { slug, id: excludeId ? { not: excludeId } : undefined }, select: { id: true } });
      if (!exists) return slug;
    }
    return `${base}-${randomUUID().slice(0, 6)}`;
  }

  private skuPrefix(name: string) {
    return (
      slugify(name)
        .split('-')
        .filter(Boolean)
        .slice(0, 2)
        .map((w) => w.slice(0, 3))
        .join('-')
        .toUpperCase() || 'PRD'
    );
  }

  private async uniqueSku(candidate: string, taken: Set<string>) {
    let sku = candidate.slice(0, 40);
    for (let i = 2; taken.has(sku) || (await this.prisma.db.variant.findFirst({ where: { sku }, select: { id: true } })); i++) {
      sku = `${candidate.slice(0, 36)}-${i}`;
    }
    taken.add(sku);
    return sku;
  }

  /** Construye la lista final de variantes: explícitas + combinaciones faltantes de la matriz. */
  private async buildVariants(dto: Partial<ProductDto>, name: string, existing: Array<{ id: string; attributes: unknown; sku: string }>) {
    const matrix = variantMatrix(dto.attributes ?? []);
    if (matrix.length > MAX_VARIANTS) throw new BadRequestException(`Máximo ${MAX_VARIANTS} variantes por producto`);
    const explicit = new Map<string, VariantDto>();
    for (const v of dto.variants ?? []) explicit.set(attrsKey(v.attributes ?? {}), v);
    const existingByKey = new Map(existing.map((e) => [attrsKey(e.attributes as Record<string, string>), e]));
    const taken = new Set<string>(existing.map((e) => e.sku));
    const prefix = this.skuPrefix(name);
    const result: Array<VariantDto & { attributes: Record<string, string>; title: string }> = [];
    const combos =
      dto.generateMatrix === false && dto.variants?.length ? [] : (dto.attributes?.length ? matrix : [{}]).map((attrs) => attrsKey(attrs));
    const keys = new Set([...combos, ...explicit.keys()]);
    for (const key of keys) {
      const v = explicit.get(key);
      const attrs = v?.attributes ?? matrix.find((m) => attrsKey(m) === key) ?? {};
      const prev = existingByKey.get(key);
      const price = v?.price ?? dto.basePrice;
      if (price === undefined) throw new BadRequestException('Indica el precio de cada variante o un precio base');
      const sku =
        v?.sku ??
        prev?.sku ??
        (await this.uniqueSku([prefix, ...Object.values(attrs).map((x) => slugify(x).slice(0, 3).toUpperCase())].join('-'), taken));
      result.push({
        ...(v ?? {}),
        id: v?.id ?? prev?.id,
        attributes: attrs,
        title: variantTitle(attrs),
        sku,
        price,
        cost: v?.cost ?? dto.baseCost ?? null,
      });
    }
    const skus = result.map((r) => r.sku);
    if (new Set(skus).size !== skus.length) throw new BadRequestException('Hay SKUs repetidos');
    return result;
  }

  private async assertCategory(categoryId?: string | null) {
    if (!categoryId) return;
    const c = await this.prisma.db.category.findFirst({ where: { id: categoryId, deletedAt: null }, select: { id: true } });
    if (!c) throw new BadRequestException('Categoría inválida');
  }

  private async assertLocations(ids?: string[]) {
    if (!ids?.length) return;
    const n = await this.prisma.db.location.count({ where: { id: { in: ids }, deletedAt: null } });
    if (n !== new Set(ids).size) throw new BadRequestException('Sede inválida');
  }

  private productData(dto: Partial<ProductDto>) {
    const { variants: _v, saleUnits: _s, basePrice: _b, baseCost: _c, generateMatrix: _g, attributes, tags, taxCode, taxRate, ...rest } = dto;
    return {
      ...rest,
      ...productTax(taxCode, taxRate),
      ...(attributes ? { attributes: attributes as unknown as Prisma.InputJsonValue } : {}),
      ...(tags ? { tags: [...new Set(tags.map((t) => t.toLowerCase().trim()).filter(Boolean))] } : {}),
    };
  }

  async create(dto: ProductDto) {
    await this.assertCategory(dto.categoryId);
    await this.assertLocations(dto.locationIds);
    const variants = await this.buildVariants(dto, dto.name, []);
    await this.plans.assertLimit('skus', variants.length);
    const slug = await this.uniqueSlug(dto.name);
    const merchantId = requireMerchantId();
    const product = await this.prisma.tx(async (tx) => {
      const p = await tx.product.create({ data: { ...this.productData(dto), slug } as never });
      for (const v of variants) {
        await tx.variant.create({
          data: {
            merchantId,
            productId: p.id,
            sku: v.sku!,
            barcode: v.barcode,
            title: v.title,
            attributes: v.attributes,
            price: v.price,
            salePrice: v.salePrice ?? null,
            saleStartsAt: v.saleStartsAt ?? null,
            saleEndsAt: v.saleEndsAt ?? null,
            cost: v.cost ?? null,
            active: v.active ?? true,
          } as never,
        });
      }
      await this.syncSaleUnits(tx, p.id, dto.saleUnits);
      return p;
    });
    await this.contributeToLibrary(dto, variants);
    await this.audit.log('product.create', 'Product', product.id, null, { name: dto.name, variants: variants.map((v) => ({ sku: v.sku, price: v.price })) });
    await this.invalidateCatalog();
    return this.get(product.id);
  }

  async update(id: string, dto: UpdateProductDto) {
    const before = await this.get(id);
    if (dto.categoryId !== undefined) await this.assertCategory(dto.categoryId);
    await this.assertLocations(dto.locationIds);
    const name = dto.name ?? before.name;
    const merchantId = requireMerchantId();
    const touchesVariants = dto.variants !== undefined || dto.attributes !== undefined || dto.basePrice !== undefined;
    const variants = touchesVariants
      ? await this.buildVariants(
          {
            ...dto,
            attributes: dto.attributes ?? (before.attributes as never),
            basePrice: dto.basePrice ?? before.variants[0]?.price,
          },
          name,
          before.variants.map((v) => ({ id: v.id, attributes: v.attributes, sku: v.sku })),
        )
      : null;
    if (variants) {
      const added = variants.filter((v) => !v.id).length;
      if (added) await this.plans.assertLimit('skus', added);
    }
    const slug = dto.name && dto.name !== before.name ? await this.uniqueSlug(dto.name, id) : undefined;
    await this.prisma.tx(async (tx) => {
      await tx.product.update({ where: { id }, data: { ...this.productData(dto), ...(slug ? { slug } : {}) } as never });
      if (variants) {
        const keep = new Set<string>();
        for (const v of variants) {
          const data = {
            sku: v.sku!,
            barcode: v.barcode ?? null,
            title: v.title,
            attributes: v.attributes,
            price: v.price,
            salePrice: v.salePrice ?? null,
            saleStartsAt: v.saleStartsAt ?? null,
            saleEndsAt: v.saleEndsAt ?? null,
            cost: v.cost ?? null,
            active: v.active ?? true,
          };
          if (v.id && before.variants.some((b) => b.id === v.id)) {
            await tx.variant.update({ where: { id: v.id }, data });
            keep.add(v.id);
          } else {
            const created = await tx.variant.create({ data: { ...data, merchantId, productId: id } as never });
            keep.add(created.id);
          }
        }
        // Variantes que salen de la matriz: eliminación lógica (conservan historial y kardex).
        const removed = before.variants.filter((b) => !keep.has(b.id)).map((b) => b.id);
        if (removed.length) await tx.variant.updateMany({ where: { id: { in: removed } }, data: { deletedAt: new Date(), active: false } });
      }
      if (dto.saleUnits) await this.syncSaleUnits(tx, id, dto.saleUnits);
    });
    const after = await this.get(id);
    const priceDiff = after.variants
      .map((v) => ({ sku: v.sku, before: before.variants.find((b) => b.id === v.id)?.price, after: v.price }))
      .filter((d) => d.before !== d.after);
    await this.audit.log(priceDiff.length ? 'product.price_change' : 'product.update', 'Product', id, { name: before.name, prices: priceDiff.map((d) => ({ sku: d.sku, price: d.before })) }, { name: after.name, prices: priceDiff.map((d) => ({ sku: d.sku, price: d.after })) });
    await this.invalidateCatalog();
    return after;
  }

  private async syncSaleUnits(tx: Tx, productId: string, units: ProductDto['saleUnits']) {
    if (!units) return;
    const merchantId = requireMerchantId();
    if (!units.some((u) => u.factor === 1)) units = [{ name: 'Unidad', factor: 1, isDefault: !units.some((u) => u.isDefault) }, ...units];
    const existing = await tx.saleUnit.findMany({ where: { productId, deletedAt: null } });
    const keep = new Set<string>();
    for (const u of units) {
      const data = { name: u.name, factor: u.factor, price: u.price ?? null, barcode: u.barcode ?? null, isDefault: !!u.isDefault };
      const match = u.id ? existing.find((e) => e.id === u.id) : existing.find((e) => e.factor === u.factor && e.name === u.name);
      if (match) {
        await tx.saleUnit.update({ where: { id: match.id }, data });
        keep.add(match.id);
      } else {
        const c = await tx.saleUnit.create({ data: { ...data, merchantId, productId } as never });
        keep.add(c.id);
      }
    }
    const drop = existing.filter((e) => !keep.has(e.id)).map((e) => e.id);
    if (drop.length) await tx.saleUnit.updateMany({ where: { id: { in: drop } }, data: { deletedAt: new Date() } });
  }

  async remove(id: string) {
    await this.get(id);
    const now = new Date();
    await this.prisma.tx(async (tx) => {
      await tx.product.update({ where: { id }, data: { deletedAt: now, status: 'HIDDEN' } });
      await tx.variant.updateMany({ where: { productId: id }, data: { deletedAt: now, active: false } });
    });
    await this.audit.log('product.delete', 'Product', id);
    await this.invalidateCatalog();
  }

  // ───────────── Imágenes ─────────────

  async addImage(productId: string, file: Buffer, opts: { aiGenerated?: boolean; asCover?: boolean } = {}) {
    await this.get(productId);
    const count = await this.prisma.db.productImage.count({ where: { productId } });
    if (count >= 10) throw new BadRequestException('Máximo 10 imágenes por producto');
    const img = await processImage(file);
    const merchantId = requireMerchantId();
    const id = randomUUID();
    const key = `m/${merchantId}/products/${id}.webp`;
    const thumbKey = `m/${merchantId}/products/${id}-thumb.webp`;
    await this.storage.put(key, img.main, 'image/webp');
    await this.storage.put(thumbKey, img.thumb, 'image/webp');
    const row = await this.prisma.db.productImage.create({
      data: { id, productId, key, thumbKey, width: img.width, height: img.height, blurDataUrl: img.blurDataUrl, sortOrder: opts.asCover ? -1 : count, aiGenerated: opts.aiGenerated ?? false } as never,
    });
    if (opts.asCover) {
      // Queda de primera (portada) y las demás se corren un puesto.
      const all = await this.prisma.db.productImage.findMany({ where: { productId }, orderBy: { sortOrder: 'asc' }, select: { id: true } });
      await this.prisma.tx(async (tx) => {
        for (const [i, im] of all.entries()) await tx.productImage.updateMany({ where: { id: im.id, productId }, data: { sortOrder: i } });
      });
    }
    await this.invalidateCatalog();
    return { ...row, url: await this.storage.signedUrl(key), thumbUrl: await this.storage.signedUrl(thumbKey) };
  }

  async removeImage(productId: string, imageId: string) {
    const img = await this.prisma.db.productImage.findFirst({ where: { id: imageId, productId } });
    if (!img) throw new NotFoundException('Imagen no encontrada');
    await this.prisma.db.productImage.delete({ where: { id: imageId } });
    await this.storage.delete(img.key);
    await this.storage.delete(img.thumbKey);
    await this.invalidateCatalog();
  }

  async reorderImages(productId: string, ids: string[]) {
    await this.get(productId);
    await this.prisma.tx(async (tx) => {
      for (const [i, id] of ids.entries()) await tx.productImage.updateMany({ where: { id, productId }, data: { sortOrder: i } });
    });
    await this.invalidateCatalog();
  }

  // ───────────── Biblioteca global ─────────────

  async libraryLookup(barcode: string) {
    const g = await this.prisma.system.globalProduct.findUnique({
      where: { barcode },
      select: { barcode: true, name: true, brand: true, description: true, category: true },
    });
    if (!g) throw new NotFoundException('Código de barras no encontrado en la biblioteca');
    return g;
  }

  /** Aporta datos PÚBLICOS (nombre, marca, descripción) a la biblioteca; nunca precios ni datos de la tienda. */
  private async contributeToLibrary(dto: ProductDto, variants: Array<{ barcode?: string }>) {
    for (const v of variants) {
      if (!v.barcode || !/^\d{8,14}$/.test(v.barcode)) continue;
      await this.prisma.system.globalProduct
        .create({ data: { barcode: v.barcode, name: dto.name.slice(0, 120), brand: dto.brand?.slice(0, 60), description: dto.description?.slice(0, 500) } })
        .catch(() => undefined);
    }
  }
}

/**
 * Mantiene coherentes taxCode (DIAN) y taxRate (tarifa usada en pedidos): el código manda; si solo
 * llega la tarifa se deriva el código (8 % = impuesto al consumo).
 */
export function productTax(taxCode?: string, taxRate?: number): { taxCode?: string; taxRate?: number } {
  if (taxCode && taxCode in TAX_CODES) return { taxCode, taxRate: TAX_CODES[taxCode as TaxCode].rate };
  if (taxRate !== undefined) return { taxRate, taxCode: taxCodeFromRate(taxRate, taxRate === 8) };
  return {};
}
