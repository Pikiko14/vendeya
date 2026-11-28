import { BadRequestException, Injectable } from '@nestjs/common';
import { derivePalette, storePageSchema, themeTokensSchema } from '@vendeya/shared';
import { randomUUID } from 'node:crypto';
import { resolveTxt } from 'node:dns/promises';
import { AuditService } from '../audit/audit.service';
import { requireMerchantId } from '../common/context';
import { CryptoService } from '../common/crypto.service';
import { RedisService } from '../common/redis.service';
import { env } from '../config/env';
import { storeCachePrefix } from '../merchants/merchants.service';
import { PlansService } from '../plans/plans.service';
import { PrismaService } from '../prisma/prisma.service';
import { processImage } from '../storage/images';
import { StorageService } from '../storage/storage.service';

const DOMAIN_RE = /^(?=.{4,253}$)(?!-)([a-z0-9-]{1,63}\.)+[a-z]{2,24}$/;

/** Personalización de la tienda: SOLO tokens de diseño validados (sin CSS/JS arbitrario). */
@Injectable()
export class StoreService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly redis: RedisService,
    private readonly storage: StorageService,
    private readonly plans: PlansService,
    private readonly crypto: CryptoService,
  ) {}

  private async invalidate() {
    const id = requireMerchantId();
    await this.redis.delPrefix(storeCachePrefix(id));
  }

  async getTheme() {
    const t = await this.prisma.db.storeTheme.findFirst();
    const tokens = themeTokensSchema.parse(t?.tokens ?? {});
    return { tokens, palette: derivePalette(tokens) };
  }

  async setTheme(input: unknown) {
    const tokens = themeTokensSchema.parse(input); // lanza ZodError → 400
    const before = await this.prisma.db.storeTheme.findFirst();
    if (before) await this.prisma.db.storeTheme.update({ where: { id: before.id }, data: { tokens } });
    else await this.prisma.db.storeTheme.create({ data: { tokens } as never });
    await this.audit.log('store.theme', 'StoreTheme', before?.id, before?.tokens, tokens);
    await this.invalidate();
    return { tokens, palette: derivePalette(tokens) };
  }

  async getPage() {
    const p = await this.prisma.db.storePage.findFirst();
    const page = storePageSchema.parse({ sections: p?.sections ?? [] });
    return { sections: await this.withMedia(page.sections) };
  }

  /** Firma las imágenes de cada sección y de sus elementos (galería, marcas). Nunca expone la clave. */
  async withMedia<T extends { mediaKey?: string; items?: Array<{ mediaKey?: string }> }>(sections: T[]) {
    return Promise.all(
      sections.map(async (s) => ({
        ...s,
        mediaUrl: await this.storage.signedUrl(s.mediaKey),
        ...(s.items
          ? { items: await Promise.all(s.items.map(async (i) => (i.mediaKey ? { ...i, mediaUrl: await this.storage.signedUrl(i.mediaKey) } : i))) }
          : {}),
      })),
    );
  }

  async setPage(input: unknown) {
    const page = storePageSchema.parse(input);
    const merchantId = requireMerchantId();
    const ids = page.sections.map((s) => s.id);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('Hay secciones con el mismo identificador');
    // Solo imágenes subidas por este comercio (evita referenciar archivos de otro tenant).
    const own = (k?: string) => !k || k.startsWith(`m/${merchantId}/store/`);
    for (const s of page.sections) {
      if (!own(s.mediaKey) || !(s.items ?? []).every((i) => own(i.mediaKey))) throw new BadRequestException('Imagen inválida');
    }
    const before = await this.prisma.db.storePage.findFirst();
    if (before) await this.prisma.db.storePage.update({ where: { id: before.id }, data: { sections: page.sections } });
    else await this.prisma.db.storePage.create({ data: { sections: page.sections } as never });
    await this.invalidate();
    return this.getPage();
  }

  async uploadMedia(file: Buffer) {
    const img = await processImage(file, 2000);
    const key = `m/${requireMerchantId()}/store/${randomUUID()}.webp`;
    await this.storage.put(key, img.main, 'image/webp');
    return { key, url: await this.storage.signedUrl(key), blurDataUrl: img.blurDataUrl };
  }

  async uploadLogo(file: Buffer) {
    const img = await processImage(file, 512);
    const merchantId = requireMerchantId();
    const key = `m/${merchantId}/logo/${randomUUID()}.webp`;
    await this.storage.put(key, img.main, 'image/webp');
    const m = await this.prisma.db.merchant.findFirstOrThrow({ select: { logoKey: true } });
    await this.prisma.db.merchant.update({ where: { id: merchantId }, data: { logoKey: key } });
    if (m.logoKey) await this.storage.delete(m.logoKey);
    await this.invalidate();
    return { key, url: await this.storage.signedUrl(key) };
  }

  // ───────────── Dominio propio (Pro+) ─────────────

  private verificationToken(merchantId: string, domain: string) {
    return `vendeya-verify=${this.crypto.hmac(env().INTERNAL_QUEUE_SECRET, `${merchantId}:${domain}`).slice(0, 32)}`;
  }

  async setDomain(domain: string | null) {
    await this.plans.assertFeature('customDomain');
    const merchantId = requireMerchantId();
    if (domain) {
      domain = domain.trim().toLowerCase();
      if (!DOMAIN_RE.test(domain) || domain.endsWith('vendeya.co')) throw new BadRequestException('Dominio inválido');
      const taken = await this.prisma.system.merchant.findFirst({ where: { customDomain: domain, id: { not: merchantId } } });
      if (taken) throw new BadRequestException('Ese dominio ya está en uso');
    }
    await this.prisma.db.merchant.update({ where: { id: merchantId }, data: { customDomain: domain, customDomainVerified: false } });
    await this.audit.log('store.domain', 'Merchant', merchantId, null, { domain });
    await this.invalidate();
    return this.domainStatus();
  }

  async domainStatus() {
    const merchantId = requireMerchantId();
    const m = await this.prisma.db.merchant.findFirstOrThrow({ select: { customDomain: true, customDomainVerified: true, slug: true } });
    return {
      domain: m.customDomain,
      verified: m.customDomainVerified,
      instructions: m.customDomain
        ? {
            txt: { name: `_vendeya.${m.customDomain}`, value: this.verificationToken(merchantId, m.customDomain) },
            cname: { name: m.customDomain, value: 'tiendas.vendeya.co' },
          }
        : null,
      defaultUrls: [`https://vendeya.co/t/${m.slug}`, `https://${m.slug}.vendeya.co`],
    };
  }

  /** Verificación previa del dominio por registro TXT (solo DNS; nunca se hace fetch a la URL). */
  async verifyDomain() {
    await this.plans.assertFeature('customDomain');
    const merchantId = requireMerchantId();
    const m = await this.prisma.db.merchant.findFirstOrThrow({ select: { customDomain: true } });
    if (!m.customDomain) throw new BadRequestException('Configura primero un dominio');
    const expected = this.verificationToken(merchantId, m.customDomain);
    let records: string[][] = [];
    try {
      records = await resolveTxt(`_vendeya.${m.customDomain}`);
    } catch {
      records = [];
    }
    const ok = records.some((r) => r.join('') === expected);
    if (ok) {
      await this.prisma.db.merchant.update({ where: { id: merchantId }, data: { customDomainVerified: true } });
      await this.audit.log('store.domain_verified', 'Merchant', merchantId, null, { domain: m.customDomain });
      await this.invalidate();
    }
    return { ...(await this.domainStatus()), checked: true };
  }
}
