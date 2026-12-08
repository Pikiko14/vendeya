import { Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { derivePalette, storePageSchema, themeTokensSchema, PAYMENT_METHOD_LABELS, type PaymentMethodCode } from '@vendeya/shared';
import { runAsMerchant, requireMerchantId } from '../common/context';
import { env } from '../config/env';
import { RedisService } from '../common/redis.service';
import { AvailabilityService } from '../availability/availability.service';
import { isOpenAt } from '../merchants/schedule.util';
import { PlansService } from '../plans/plans.service';
import { PrismaService } from '../prisma/prisma.service';
import { SearchService } from '../products/search.service';
import { saleActive } from '../products/pricing';
import { StorageService } from '../storage/storage.service';
import { StoreService } from './store.service';

export type StoreRef = { id: string; slug: string; status: string };

const PUBLIC_STATUSES = ['ACTIVE', 'ON_DEMAND', 'PRESALE', 'SOLD_OUT'];

/**
 * Catálogo público: SOLO productos activos y datos públicos. Nunca costos, stock exacto
 * (solo disponible / últimas unidades / agotado) ni datos de clientes. Respuestas cacheadas
 * en Redis por tienda e invalidadas al cambiar productos, stock o tema.
 */
@Injectable()
export class PublicCatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly storage: StorageService,
    private readonly availability: AvailabilityService,
    private readonly search: SearchService,
    private readonly store: StoreService,
    private readonly plans: PlansService,
  ) {}

  /** Resuelve slug → comercio (cliente de sistema; solo id/slug/estado). */
  async resolve(slug: string): Promise<StoreRef> {
    if (!/^[a-z0-9-]{2,60}$/.test(slug)) throw new NotFoundException('Tienda no encontrada');
    const ref = await this.redis.cached(`store-slug:${slug}`, 300, async () =>
      this.prisma.system.merchant.findFirst({ where: { slug, deletedAt: null }, select: { id: true, slug: true, status: true } }),
    );
    if (!ref || ref.status !== 'ACTIVE') throw new NotFoundException('Tienda no encontrada');
    return ref;
  }

  async resolveHost(host: string) {
    const h = host.toLowerCase().split(':')[0];
    const base = env().PUBLIC_DOMAIN;
    const sub = h.endsWith(`.${base}`) ? /^([a-z0-9-]+)$/.exec(h.slice(0, -(base.length + 1))) : null;
    if (sub && !['www', 'app', 'panel', 'api', 'ops', 'admin'].includes(sub[1])) return this.resolve(sub[1]);
    const m = await this.prisma.system.merchant.findFirst({
      where: { customDomain: h, customDomainVerified: true, deletedAt: null, status: 'ACTIVE' },
      select: { slug: true },
    });
    if (!m) throw new NotFoundException('Tienda no encontrada');
    return this.resolve(m.slug);
  }

  /** Endpoint "ask" de Caddy (TLS bajo demanda): solo dominios verificados en la base. */
  async domainAllowed(domain: string) {
    try {
      await this.resolveHost(domain);
      return true;
    } catch {
      return false;
    }
  }

  withStore<T>(slug: string, fn: (ref: StoreRef) => Promise<T>) {
    return this.resolve(slug).then((ref) => runAsMerchant(ref.id, () => fn(ref)));
  }

  async info(slug: string) {
    return this.withStore(slug, async (ref) =>
      this.redis.cached(`store:${ref.id}:info`, 300, async () => {
        const [m, theme, page, categories, zones, locations, plan] = await Promise.all([
          this.prisma.db.merchant.findFirstOrThrow({
            select: { name: true, slug: true, logoKey: true, whatsappPhone: true, city: true, businessType: true, paymentMethods: true, botSettings: true, settings: true },
          }),
          this.prisma.db.storeTheme.findFirst(),
          this.prisma.db.storePage.findFirst(),
          this.prisma.db.category.findMany({
            where: { deletedAt: null, products: { some: { deletedAt: null, status: { in: PUBLIC_STATUSES } } } },
            orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
            select: { id: true, name: true, slug: true, parentId: true, imageKey: true, imageThumbKey: true, imageBlur: true },
          }),
          this.prisma.db.deliveryZone.findMany({
            where: { deletedAt: null, active: true },
            select: { id: true, name: true, type: true, neighborhoods: true, cost: true, minOrder: true, etaMinutes: true },
          }),
          this.prisma.db.location.findMany({
            where: { deletedAt: null, active: true, sellsToPublic: true },
            select: { id: true, name: true, address: true, city: true, neighborhood: true, lat: true, lng: true, phone: true, openOnHolidays: true, active: true, schedules: true, closures: { where: { endsAt: { gte: new Date() } } } },
          }),
          this.plans.planFor(ref.id),
        ]);
        const tokens = themeTokensSchema.parse(theme?.tokens ?? {});
        const parsedPage = storePageSchema.parse({ sections: page?.sections ?? [], copy: page?.copy ?? {} });
        const sections = parsedPage.sections.filter((s) => s.enabled);
        const methods = (m.paymentMethods as Array<{ code: PaymentMethodCode; enabled: boolean; accountName?: string; accountKey?: string; instructions?: string }>).filter((p) => p.enabled);
        const bot = m.botSettings as { enabled?: boolean; name?: string };
        return {
          name: m.name,
          slug: m.slug,
          city: m.city,
          businessType: m.businessType,
          logoUrl: await this.storage.signedUrl(m.logoKey),
          whatsappPhone: m.whatsappPhone,
          theme: { tokens, palette: derivePalette(tokens) },
          // Solo URLs firmadas temporales: la clave interna del almacenamiento no se publica.
          sections: (await this.store.withMedia(sections)).map(({ mediaKey: _k, ...sec }) => ({
            ...sec,
            ...(sec.items ? { items: sec.items.map(({ mediaKey: _ik, ...it }: { mediaKey?: string }) => it) } : {}),
            ...(sec.slides ? { slides: sec.slides.map(({ mediaKey: _sk, mediaKeyMobile: _mk, ...sl }: { mediaKey?: string; mediaKeyMobile?: string }) => sl) } : {}),
            ...(sec.hero ? { hero: (({ mediaKeyMobile: _hm, ...h }: { mediaKeyMobile?: string }) => h)(sec.hero) } : {}),
            ...(sec.style ? { style: (({ bgMediaKey: _bm, ...st }: { bgMediaKey?: string }) => st)(sec.style) } : {}),
          })),
          copy: parsedPage.copy ?? {},
          // CSS ya saneado y con alcance; solo si el plan lo incluye y está activado.
          customCss: plan.features.includes('customCss') && (page?.customCss as { enabled?: boolean } | null)?.enabled ? String((page?.customCss as { css?: string }).css ?? '') : '',
          // Imagen de categoría firmada (800 px y cuadrada 480 px); la clave interna nunca sale.
          categories: await Promise.all(
            categories.map(async ({ imageKey, imageThumbKey, imageBlur, ...c }) => ({
              ...c,
              imageUrl: await this.storage.signedUrl(imageKey),
              imageThumbUrl: await this.storage.signedUrl(imageThumbKey),
              imageBlur: imageBlur ?? null,
            })),
          ),
          zones,
          locations: locations.map(({ schedules, closures, openOnHolidays: _o, active: _a, ...l }) => ({
            ...l,
            schedules: schedules.map((s) => ({ weekday: s.weekday, opensAt: s.opensAt, closesAt: s.closesAt })),
            openNow: isOpenAt({ openOnHolidays: _o, active: _a }, schedules, closures).open,
          })),
          paymentMethods: methods.map((p) => ({ code: p.code, label: PAYMENT_METHOD_LABELS[p.code], accountName: p.accountName, accountKey: p.accountKey, instructions: p.instructions })),
          closedBehavior: (m.settings as { closedBehavior?: string }).closedBehavior ?? 'SCHEDULED',
          features: {
            watermark: plan.features.includes('watermark'),
            webChat: true,
            whatsappOrder: true,
            bot: plan.features.includes('bot') && bot.enabled !== false,
          },
          botName: bot.name ?? 'Asistente',
          generatedAt: new Date().toISOString(),
        };
      }),
    );
  }

  async products(slug: string, q: { q?: string; category?: string; page?: number; pageSize?: number; featured?: boolean; offers?: boolean; ids?: string }) {
    return this.withStore(slug, async (ref) => {
      const key = createHash('sha1').update(JSON.stringify(q)).digest('hex').slice(0, 16);
      return this.redis.cached(`store:${ref.id}:products:${key}`, 60, async () => {
        const pageSize = Math.min(q.pageSize ?? 24, 60);
        const page = Math.max(q.page ?? 1, 1);
        let ids: string[] | undefined;
        if (q.q) ids = (await this.search.search(q.q, 60, { publicOnly: true, channel: 'CATALOG' })).map((r) => r.id);
        // Productos elegidos de una sección (en su orden). Solo los de esta tienda: RLS + filtros públicos.
        if (q.ids) {
          const picked = [...new Set(q.ids.split(',').map((x) => x.toLowerCase()))].slice(0, 24);
          ids = ids ? picked.filter((x) => ids!.includes(x)) : picked;
        }
        let categoryIds: string[] | undefined;
        if (q.category) {
          const all = await this.prisma.db.category.findMany({ where: { deletedAt: null }, select: { id: true, slug: true, parentId: true } });
          const root = all.find((c) => c.slug === q.category);
          if (!root) return { items: [], total: 0, page, pageSize, pages: 1 };
          categoryIds = [root.id];
          for (let i = 0; i < categoryIds.length; i++) categoryIds.push(...all.filter((c) => c.parentId === categoryIds![i]).map((c) => c.id));
        }
        const where = {
          deletedAt: null,
          status: { in: PUBLIC_STATUSES },
          channels: { has: 'CATALOG' },
          ...(ids ? { id: { in: ids } } : {}),
          ...(categoryIds ? { categoryId: { in: categoryIds } } : {}),
          ...(q.featured ? { featured: true } : {}),
          ...(q.offers ? { variants: { some: { deletedAt: null, salePrice: { not: null }, OR: [{ saleEndsAt: null }, { saleEndsAt: { gte: new Date() } }] } } } : {}),
        };
        const rows = await this.prisma.db.product.findMany({
          where,
          orderBy: [{ featured: 'desc' }, { name: 'asc' }],
          select: this.productSelect(),
          take: 500,
        });
        const items = await this.toCards(rows, ids);
        const visible = items.filter((i) => i !== null);
        const total = visible.length;
        return { items: visible.slice((page - 1) * pageSize, page * pageSize), total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) };
      });
    });
  }

  private productSelect() {
    return {
      id: true,
      name: true,
      slug: true,
      brand: true,
      status: true,
      featured: true,
      soldOutBehavior: true,
      lowStockThreshold: true,
      presaleUntil: true,
      onDemandDays: true,
      categoryId: true,
      images: { select: { thumbKey: true, blurDataUrl: true, width: true, height: true }, orderBy: { sortOrder: 'asc' as const }, take: 1 },
      variants: {
        where: { deletedAt: null, active: true },
        select: { id: true, price: true, salePrice: true, saleStartsAt: true, saleEndsAt: true, stockLevels: { select: { locationId: true, onHand: true, reserved: true } } },
      },
    };
  }

  private async toCards(rows: any[], rankIds?: string[]) {
    const store = await this.availability.storeContext();
    const sellLocations = new Set(store.locations.filter((l) => l.sellsToPublic).map((l) => l.id));
    const cards = await Promise.all(
      rows.map(async (p) => {
        if (!p.variants.length) return null;
        const available = p.variants.reduce(
          (s: number, v: any) => s + v.stockLevels.filter((l: any) => sellLocations.has(l.locationId)).reduce((x: number, l: any) => x + Math.max(l.onHand - l.reserved, 0), 0),
          0,
        );
        const status = this.availability.publicStatus(p, available, store.lowStockThreshold);
        if (status === 'SOLD_OUT' && p.soldOutBehavior === 'HIDE') return null;
        if (status === 'UNAVAILABLE') return null;
        const prices = p.variants.map((v: any) => (saleActive(v) ? v.salePrice : v.price));
        const regular = p.variants.map((v: any) => v.price);
        const minPrice = Math.min(...prices);
        return {
          id: p.id,
          name: p.name,
          slug: p.slug,
          brand: p.brand,
          categoryId: p.categoryId,
          featured: p.featured,
          price: minPrice,
          compareAtPrice: Math.min(...regular) > minPrice ? Math.min(...regular) : null,
          hasVariants: p.variants.length > 1,
          availability: status,
          waitlist: status === 'SOLD_OUT' && p.soldOutBehavior === 'WAITLIST',
          onDemandDays: p.onDemandDays,
          image: p.images[0] ? { url: await this.storage.signedUrl(p.images[0].thumbKey), blurDataUrl: p.images[0].blurDataUrl, width: p.images[0].width, height: p.images[0].height } : null,
        };
      }),
    );
    if (rankIds) {
      const rank = new Map(rankIds.map((id, i) => [id, i]));
      cards.sort((a, b) => (a && b ? (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0) : 0));
    }
    return cards;
  }

  async product(slug: string, productSlug: string) {
    if (!/^[a-z0-9-]{1,80}$/.test(productSlug)) throw new NotFoundException('Producto no encontrado');
    return this.withStore(slug, async (ref) =>
      this.redis.cached(`store:${ref.id}:product:${productSlug}`, 60, async () => {
        const p = await this.prisma.db.product.findFirst({
          where: { slug: productSlug, deletedAt: null, status: { in: PUBLIC_STATUSES }, channels: { has: 'CATALOG' } },
          select: {
            id: true,
            name: true,
            slug: true,
            brand: true,
            description: true,
            status: true,
            taxRate: true,
            soldOutBehavior: true,
            lowStockThreshold: true,
            presaleUntil: true,
            onDemandDays: true,
            attributes: true,
            category: { select: { id: true, name: true, slug: true } },
            images: { orderBy: { sortOrder: 'asc' }, select: { id: true, key: true, thumbKey: true, blurDataUrl: true, width: true, height: true } },
            saleUnits: { where: { deletedAt: null }, orderBy: { factor: 'asc' }, select: { id: true, name: true, factor: true, price: true, isDefault: true } },
            variants: {
              where: { deletedAt: null, active: true },
              orderBy: { createdAt: 'asc' },
              select: { id: true, title: true, attributes: true, price: true, salePrice: true, saleStartsAt: true, saleEndsAt: true, stockLevels: { select: { locationId: true, onHand: true, reserved: true } } },
            },
          },
        });
        if (!p || !p.variants.length) throw new NotFoundException('Producto no encontrado');
        const store = await this.availability.storeContext();
        const sell = new Set(store.locations.filter((l) => l.sellsToPublic).map((l) => l.id));
        const variants = p.variants.map((v) => {
          const available = v.stockLevels.filter((l) => sell.has(l.locationId)).reduce((s, l) => s + Math.max(l.onHand - l.reserved, 0), 0);
          const onSale = saleActive(v);
          return {
            id: v.id,
            title: v.title,
            attributes: v.attributes,
            price: onSale ? v.salePrice : v.price,
            compareAtPrice: onSale ? v.price : null,
            saleEndsAt: onSale ? v.saleEndsAt : null,
            availability: this.availability.publicStatus(p, available, store.lowStockThreshold),
          };
        });
        const overall = variants.some((v) => v.availability !== 'SOLD_OUT') ? variants.find((v) => v.availability !== 'SOLD_OUT')!.availability : 'SOLD_OUT';
        if (overall === 'SOLD_OUT' && p.soldOutBehavior === 'HIDE') throw new NotFoundException('Producto no encontrado');
        return {
          id: p.id,
          name: p.name,
          slug: p.slug,
          brand: p.brand,
          description: p.description,
          category: p.category,
          taxRate: p.taxRate,
          attributes: p.attributes,
          availability: overall,
          waitlist: overall === 'SOLD_OUT' && p.soldOutBehavior === 'WAITLIST',
          onDemandDays: p.onDemandDays,
          presaleUntil: p.presaleUntil,
          images: await Promise.all(
            p.images.map(async (i) => ({ id: i.id, url: await this.storage.signedUrl(i.key), thumbUrl: await this.storage.signedUrl(i.thumbKey), blurDataUrl: i.blurDataUrl, width: i.width, height: i.height })),
          ),
          saleUnits: p.saleUnits,
          variants,
        };
      }),
    );
  }

  async sitemap(slug: string) {
    return this.withStore(slug, async () => {
      const rows = await this.prisma.db.product.findMany({
        where: { deletedAt: null, status: { in: PUBLIC_STATUSES }, channels: { has: 'CATALOG' } },
        select: { slug: true, updatedAt: true },
        take: 5000,
      });
      return rows;
    });
  }

  /**
   * Índice de tiendas para el sitemap del dominio principal: solo slug y última actualización de
   * comercios activos con al menos un producto público en el catálogo. Las tiendas con dominio
   * propio verificado se excluyen: se indexan en su dominio (su propio /sitemap.xml).
   */
  async storesSitemap() {
    return this.redis.cached('public:stores-sitemap', 600, async () => {
      const groups = await this.prisma.system.product.groupBy({
        by: ['merchantId'],
        where: { deletedAt: null, status: { in: PUBLIC_STATUSES }, channels: { has: 'CATALOG' } },
        _max: { updatedAt: true },
      });
      const lastByMerchant = new Map(groups.map((g) => [g.merchantId, g._max.updatedAt]));
      const merchants = await this.prisma.system.merchant.findMany({
        where: { id: { in: [...lastByMerchant.keys()] }, status: 'ACTIVE', deletedAt: null, customDomainVerified: false },
        select: { id: true, slug: true, updatedAt: true },
        orderBy: { slug: 'asc' },
        take: 45000,
      });
      return merchants.map((m) => {
        const p = lastByMerchant.get(m.id);
        const last = p && p > m.updatedAt ? p : m.updatedAt;
        return { slug: m.slug, updatedAt: last.toISOString() };
      });
    });
  }

  /** Embudo del catálogo (contadores diarios, sin datos personales). */
  async track(slug: string, type: 'VISIT' | 'ADD_TO_CART' | 'CHECKOUT') {
    return this.withStore(slug, async () => {
      const merchantId = requireMerchantId();
      const date = new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);
      const field = type === 'VISIT' ? 'visits' : type === 'ADD_TO_CART' ? 'carts' : 'checkouts';
      await this.prisma.db.funnelDaily.upsert({
        where: { merchantId_date: { merchantId, date } },
        create: { date, [field]: 1 } as never,
        update: { [field]: { increment: 1 } },
      });
    });
  }

  async waitlist(slug: string, dto: { productId: string; variantId?: string; phone: string; name?: string }) {
    return this.withStore(slug, async () => {
      const p = await this.prisma.db.product.findFirst({ where: { id: dto.productId, deletedAt: null, soldOutBehavior: 'WAITLIST' }, select: { id: true } });
      if (!p) throw new NotFoundException('Producto no encontrado');
      await this.prisma.db.waitlistEntry.upsert({
        where: { merchantId_productId_phone: { merchantId: requireMerchantId(), productId: dto.productId, phone: dto.phone } },
        create: { productId: dto.productId, variantId: dto.variantId, phone: dto.phone, name: dto.name } as never,
        update: { notifiedAt: null },
      });
      return { ok: true };
    });
  }
}
