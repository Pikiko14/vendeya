import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { derivePalette, sanitizeStoreCss, storeDesignSchema, storePageSchema, themeTokensSchema, type CssIssue, type StoreDesign, type StoreSection } from '@vendeya/shared';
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

  /**
   * Firma las imágenes de cada sección: portada (y su versión móvil), elementos (galería, marcas),
   * banners de imagen (escritorio y móvil) y fondo de sección. Nunca expone la clave en la URL pública.
   */
  async withMedia<
    T extends {
      mediaKey?: string;
      items?: Array<{ mediaKey?: string }>;
      slides?: Array<{ mediaKey: string; mediaKeyMobile?: string }>;
      hero?: { mediaKeyMobile?: string };
      style?: { bgMediaKey?: string };
    },
  >(sections: T[]) {
    const sign = (k?: string | null) => this.storage.signedUrl(k ?? undefined);
    return Promise.all(
      sections.map(async (s) => ({
        ...s,
        mediaUrl: await sign(s.mediaKey),
        ...(s.hero?.mediaKeyMobile ? { mediaUrlMobile: await sign(s.hero.mediaKeyMobile) } : {}),
        ...(s.style?.bgMediaKey ? { bgMediaUrl: await sign(s.style.bgMediaKey) } : {}),
        ...(s.items
          ? { items: await Promise.all(s.items.map(async (i) => (i.mediaKey ? { ...i, mediaUrl: await sign(i.mediaKey) } : i))) }
          : {}),
        ...(s.slides
          ? {
              slides: await Promise.all(
                s.slides.map(async (b) => ({ ...b, mediaUrl: await sign(b.mediaKey), ...(b.mediaKeyMobile ? { mediaUrlMobile: await sign(b.mediaKeyMobile) } : {}) })),
              ),
            }
          : {}),
      })),
    );
  }

  /** Solo imágenes subidas por este comercio (evita referenciar archivos de otro tenant). */
  private assertOwnMedia(sections: StoreSection[]) {
    const merchantId = requireMerchantId();
    const own = (k?: string) => !k || k.startsWith(`m/${merchantId}/store/`);
    for (const s of sections) {
      const keys = [
        s.mediaKey,
        s.hero?.mediaKeyMobile,
        s.style?.bgMediaKey,
        ...(s.items ?? []).map((i) => i.mediaKey),
        ...(s.slides ?? []).flatMap((b) => [b.mediaKey, b.mediaKeyMobile]),
      ];
      if (!keys.every(own)) throw new BadRequestException('Imagen inválida');
    }
  }

  // ───────────── CSS personalizado (Pro y Distribuidor) ─────────────

  private assetsOrigin(): string | null {
    try {
      return new URL(env().S3_PUBLIC_ENDPOINT).origin;
    } catch {
      return null;
    }
  }

  /** Sanea con css-tree (alcance .vy-store, listas blancas). Lanza 400 con errores por línea. */
  validateCss(source: string): { ok: boolean; css: string; errors: CssIssue[] } {
    return sanitizeStoreCss(source, { assetsOrigin: this.assetsOrigin() });
  }

  /** Prepara el CSS del diseño para guardarlo: exige el plan y que sea válido. */
  private async prepareCss(customCss: StoreDesign['customCss']): Promise<{ source: string; enabled: boolean; css: string } | null> {
    if (!customCss || !customCss.source.trim()) return customCss ? { source: '', enabled: false, css: '' } : null;
    if (!(await this.plans.hasFeature('customCss'))) {
      throw new ForbiddenException('El CSS personalizado está disponible en los planes Pro y Distribuidor');
    }
    const r = this.validateCss(customCss.source);
    if (!r.ok) throw new BadRequestException({ statusCode: 400, message: 'El CSS personalizado tiene errores', errors: r.errors });
    return { source: customCss.source, enabled: customCss.enabled, css: r.css };
  }

  async checkCss(source: unknown) {
    await this.plans.assertFeature('customCss');
    if (typeof source !== 'string') throw new BadRequestException('CSS inválido');
    return this.validateCss(source);
  }

  /** Interruptor rápido: activa o desactiva el CSS publicado sin publicar el resto del borrador. */
  async setCssEnabled(enabled: boolean) {
    const p = await this.prisma.db.storePage.findFirst({ select: { id: true, customCss: true } });
    const cur = (p?.customCss ?? null) as { source: string; enabled: boolean; css: string } | null;
    if (!p || !cur) throw new BadRequestException('No hay CSS personalizado publicado');
    if (enabled) await this.plans.assertFeature('customCss');
    const next = { ...cur, enabled };
    await this.prisma.db.storePage.update({ where: { id: p.id }, data: { customCss: next } });
    await this.audit.log(enabled ? 'store.custom_css_enabled' : 'store.custom_css_disabled', 'StorePage', p.id, { enabled: cur.enabled }, { enabled });
    await this.invalidate();
    return { enabled };
  }

  async setPage(input: unknown) {
    const page = storePageSchema.parse(input);
    this.assertOwnMedia(page.sections);
    const before = await this.prisma.db.storePage.findFirst();
    const data = { sections: page.sections, ...(page.copy ? { copy: page.copy } : {}) };
    if (before) await this.prisma.db.storePage.update({ where: { id: before.id }, data });
    else await this.prisma.db.storePage.create({ data: data as never });
    await this.invalidate();
    return this.getPage();
  }

  // ───────────── Editor visual: borrador → publicar ─────────────

  private async publishedDesign() {
    const [t, p] = await Promise.all([this.prisma.db.storeTheme.findFirst(), this.prisma.db.storePage.findFirst()]);
    const tokens = themeTokensSchema.parse(t?.tokens ?? {});
    const page = storePageSchema.parse({ sections: p?.sections ?? [], copy: p?.copy ?? {} });
    const css = (p?.customCss ?? null) as { source?: string; enabled?: boolean } | null;
    const customCss = css && typeof css.source === 'string' ? { source: css.source, enabled: !!css.enabled } : undefined;
    return { theme: t, page: p, design: { tokens, sections: page.sections, copy: page.copy ?? {}, ...(customCss ? { customCss } : {}) } as StoreDesign };
  }

  private async signed(design: StoreDesign) {
    return { ...design, sections: await this.withMedia(design.sections) };
  }

  /** Diseño publicado y borrador (si hay), con imágenes firmadas para la vista previa. */
  async getDesign() {
    const { page, design } = await this.publishedDesign();
    const draft = page?.draft ? storeDesignSchema.safeParse(page.draft) : null;
    return {
      published: await this.signed(design),
      draft: draft?.success ? await this.signed(draft.data) : null,
      draftUpdatedAt: draft?.success ? page?.draftUpdatedAt : null,
      publishedAt: page?.publishedAt ?? page?.updatedAt ?? null,
    };
  }

  /** Autoguardado del borrador: se valida igual que al publicar, pero no cambia la tienda pública. */
  async saveDraft(input: unknown) {
    const design = storeDesignSchema.parse(input);
    this.assertOwnMedia(design.sections);
    await this.prepareCss(design.customCss); // valida plan y CSS también en el borrador
    const now = new Date();
    const p = await this.prisma.db.storePage.findFirst({ select: { id: true } });
    if (p) await this.prisma.db.storePage.update({ where: { id: p.id }, data: { draft: design, draftUpdatedAt: now } });
    else await this.prisma.db.storePage.create({ data: { sections: [], draft: design, draftUpdatedAt: now } as never });
    return { ok: true, draftUpdatedAt: now };
  }

  async discardDraft() {
    const p = await this.prisma.db.storePage.findFirst({ select: { id: true } });
    if (p) await this.prisma.db.storePage.update({ where: { id: p.id }, data: { draft: Prisma.DbNull, draftUpdatedAt: null } });
    return this.getDesign();
  }

  /** Publica el borrador (o el diseño enviado) en una sola transacción, con auditoría antes/después. */
  async publish(input?: unknown) {
    const { theme, page, design: before } = await this.publishedDesign();
    const source = input && typeof input === 'object' && Object.keys(input).length ? input : page?.draft;
    if (!source) throw new BadRequestException('No hay cambios para publicar');
    const design = storeDesignSchema.parse(source);
    this.assertOwnMedia(design.sections);
    const css = await this.prepareCss(design.customCss);
    const now = new Date();
    await this.prisma.tx(async (tx) => {
      if (theme) await tx.storeTheme.update({ where: { id: theme.id }, data: { tokens: design.tokens } });
      else await tx.storeTheme.create({ data: { tokens: design.tokens } as never });
      const data = {
        sections: design.sections,
        copy: design.copy,
        ...(css ? { customCss: css } : {}),
        draft: Prisma.DbNull,
        draftUpdatedAt: null,
        publishedAt: now,
      };
      if (page) await tx.storePage.update({ where: { id: page.id }, data });
      else await tx.storePage.create({ data: data as never });
    });
    await this.audit.log('store.publish', 'StorePage', page?.id, before, design);
    if (css && (css.source !== before.customCss?.source || css.enabled !== before.customCss?.enabled)) {
      await this.audit.log('store.custom_css', 'StorePage', page?.id, { bytes: before.customCss?.source.length ?? 0, enabled: before.customCss?.enabled ?? false }, { bytes: css.source.length, enabled: css.enabled });
    }
    await this.invalidate();
    return this.getDesign();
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
      if (!DOMAIN_RE.test(domain) || domain.endsWith(env().PUBLIC_DOMAIN)) throw new BadRequestException('Dominio inválido');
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
            cname: { name: m.customDomain, value: `tiendas.${env().PUBLIC_DOMAIN}` },
          }
        : null,
      defaultUrls: [`https://${env().PUBLIC_DOMAIN}/t/${m.slug}`, `https://${m.slug}.${env().PUBLIC_DOMAIN}`],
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
