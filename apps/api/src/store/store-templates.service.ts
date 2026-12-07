import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { formatCOP, PAYMENT_METHOD_LABELS, storeDesignSchema, type PaymentMethodCode, type StoreDesign, type StoreSection } from '@vendeya/shared';
import { createHash } from 'node:crypto';
import { AiGatewayService } from '../ai/ai-gateway.service';
import { createImageGen, storeImagePrompt, type ImageGenPort } from '../ai/image-gen.port';
import {
  AiRefs,
  aiImageSlots,
  aiSectionSchema,
  aiStoreTemplateSchema,
  applyAiImage,
  cleanAiText,
  cleanBusinessDescription,
  designForModel,
  pendingProductPhotos,
  replaceProductPhotos,
  sectionForModel,
  simulatedAdjust,
  simulatedSection,
  simulatedStoreTemplate,
  STORE_ADJUST_TASK,
  STORE_SECTION_JSON_SCHEMA,
  STORE_SECTION_TASK,
  STORE_TEMPLATE_JSON_SCHEMA,
  STORE_TEMPLATE_SAFETY,
  STORE_TEMPLATE_TASK,
  storeDataPrompt,
  summarizeAiDesign,
  type AiStoreContext,
} from '../ai/store-template-ai';
import { AuditService } from '../audit/audit.service';
import { env } from '../config/env';
import { PlansService } from '../plans/plans.service';
import { PrismaService } from '../prisma/prisma.service';
import { saleActive } from '../products/pricing';
import { StorageService } from '../storage/storage.service';
import { StoreService } from './store.service';

/** Máximo de plantillas guardadas por comercio (evita abuso de almacenamiento). */
export const MAX_SAVED_TEMPLATES = 30;
export type SavedTemplateSource = 'AI' | 'EDITOR';
export type AiAdjustScope = 'store' | 'section' | 'newSection';

/** DTO de salida explícito de "Mis plantillas". */
export interface SavedTemplateOut {
  id: string;
  name: string;
  source: SavedTemplateSource;
  prompt: string | null;
  design: StoreDesign;
  createdAt: Date;
  updatedAt: Date;
}

const PUBLIC_STATUSES = ['ACTIVE', 'ON_DEMAND', 'PRESALE', 'SOLD_OUT'];
const WEEKDAYS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const sha = (v: unknown) => createHash('sha1').update(JSON.stringify(v)).digest('hex').slice(0, 16);
/** Máximo de fotos de productos que se copian a los medios de la tienda por propuesta. */
const MAX_PHOTO_COPIES = 12;

/**
 * Tienda con IA ("Crear plantilla", "Ajustar", "Nueva sección", "Cambiar diseño de la sección" e
 * imágenes) y "Mis plantillas". La IA propone y se cobra solo si la propuesta quedó válida tras el
 * saneo; los datos del comercio (catálogo, horarios, domicilios, pagos) se leen aquí, nunca del
 * cliente. Guardar, renombrar y borrar plantillas no usan créditos.
 */
@Injectable()
export class StoreTemplatesService {
  private readonly logger = new Logger(StoreTemplatesService.name);
  gen: ImageGenPort = createImageGen();

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: AiGatewayService,
    private readonly store: StoreService,
    private readonly plans: PlansService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
  ) {}

  // ───────────── Contexto real del comercio ─────────────

  /** Datos y catálogo del comercio para la IA (RLS: solo lo de este comercio). */
  async context(current?: StoreDesign | null): Promise<AiStoreContext> {
    const db = this.prisma.db;
    const now = new Date();
    const [m, rows, categories, locations, zones, allowCss] = await Promise.all([
      db.merchant.findFirstOrThrow({ select: { name: true, businessType: true, city: true, whatsappPhone: true, paymentMethods: true, slug: true, customDomain: true, customDomainVerified: true } }),
      db.product.findMany({
        where: { deletedAt: null, status: { in: PUBLIC_STATUSES }, channels: { has: 'CATALOG' } },
        select: {
          id: true,
          name: true,
          slug: true,
          brand: true,
          featured: true,
          category: { select: { name: true } },
          images: { select: { key: true }, orderBy: { sortOrder: 'asc' }, take: 1 },
          variants: { where: { deletedAt: null, active: true }, select: { id: true, price: true, salePrice: true, saleStartsAt: true, saleEndsAt: true } },
        },
        orderBy: [{ featured: 'desc' }, { updatedAt: 'desc' }],
        take: 60,
      }),
      db.category.findMany({ where: { deletedAt: null }, select: { id: true, name: true, slug: true }, orderBy: [{ parentId: 'asc' }, { sortOrder: 'asc' }], take: 30 }),
      db.location.findMany({ where: { deletedAt: null, active: true, sellsToPublic: true }, select: { name: true, schedules: { select: { weekday: true, opensAt: true, closesAt: true }, orderBy: { weekday: 'asc' } } }, take: 3 }),
      db.deliveryZone.findMany({ where: { deletedAt: null, active: true }, select: { name: true, cost: true, etaMinutes: true, minOrder: true }, take: 8 }),
      this.plans.hasFeature('customCss'),
    ]);
    const products = rows
      .filter((p) => p.variants.length)
      .map((p) => ({
        id: p.id,
        name: p.name,
        slug: p.slug,
        brand: p.brand,
        category: p.category?.name ?? null,
        featured: p.featured,
        onSale: p.variants.some((v) => saleActive(v, now)),
        photoKey: p.images[0]?.key ?? null,
      }));
    const ids = new Set(products.map((p) => p.id));
    const brands = [...new Map(products.filter((p) => p.brand?.trim()).map((p) => [p.brand!.trim().toLowerCase(), p.brand!.trim()])).values()].slice(0, 15);
    const payments = ((Array.isArray(m.paymentMethods) ? m.paymentMethods : []) as Array<{ code?: string; enabled?: boolean }>)
      .filter((p) => p?.enabled && typeof p.code === 'string' && p.code in PAYMENT_METHOD_LABELS)
      .map((p) => PAYMENT_METHOD_LABELS[p.code as PaymentMethodCode]);
    const hours = locations
      .filter((l) => l.schedules.length)
      .map((l) => `${l.name}: ${l.schedules.map((s) => `${WEEKDAYS[s.weekday] ?? ''} ${hhmm(s.opensAt)}-${hhmm(s.closesAt)}`).join(', ')}`);
    const zoneLines = zones.map((z) => `${z.name}: ${z.cost ? `domicilio ${formatCOP(z.cost)}` : 'domicilio gratis'}, unos ${z.etaMinutes} min${z.minOrder ? `, pedido mínimo ${formatCOP(z.minOrder)}` : ''}`);
    const domain = env().PUBLIC_DOMAIN;
    return {
      storeName: m.name,
      businessType: m.businessType,
      city: m.city,
      hasWhatsapp: !!m.whatsappPhone?.trim(),
      products,
      categories,
      bestsellerIds: (await this.bestsellers()).filter((id) => ids.has(id)).slice(0, 8),
      brands,
      hours,
      zones: zoneLines,
      payments,
      allowCss,
      validateCss: (src) => this.store.validateCss(src).ok,
      allowedUrlHosts: [`${m.slug}.${domain}`, ...(m.customDomain && m.customDomainVerified ? [m.customDomain] : [])],
      current: current ?? null,
    };
  }

  /** Productos más vendidos de los últimos 90 días (pedidos no cancelados). */
  private async bestsellers(): Promise<string[]> {
    try {
      const since = new Date(Date.now() - 90 * 86_400_000);
      const top = await this.prisma.db.orderItem.groupBy({
        by: ['variantId'],
        where: { order: { status: { not: 'CANCELLED' }, createdAt: { gte: since } } },
        _sum: { quantity: true },
        orderBy: { _sum: { quantity: 'desc' } },
        take: 40,
      });
      if (!top.length) return [];
      const variants = await this.prisma.db.variant.findMany({ where: { id: { in: top.map((t) => t.variantId) } }, select: { id: true, productId: true } });
      const byVariant = new Map(variants.map((v) => [v.id, v.productId]));
      return [...new Set(top.map((t) => byVariant.get(t.variantId)).filter((x): x is string => !!x))];
    } catch (e) {
      this.logger.warn(`No se pudieron calcular los más vendidos: ${(e as Error).message}`);
      return [];
    }
  }

  /** Huella del catálogo (cambia la caché cuando cambian productos, ofertas, fotos o datos). */
  private fingerprint(ctx: AiStoreContext) {
    return sha({
      p: ctx.products.map((p) => [p.id, p.name, p.onSale, p.featured, !!p.photoKey]),
      c: ctx.categories.map((c) => c.id),
      b: [ctx.bestsellerIds, ctx.brands, ctx.hasWhatsapp, ctx.allowCss, ctx.zones, ctx.payments, ctx.hours, ctx.city],
    });
  }

  /** Copia las fotos de productos usadas por la IA a los medios de la tienda (pipeline seguro). */
  private async materializePhotos(sections: StoreSection[], ctx: AiStoreContext): Promise<StoreSection[]> {
    const pending = pendingProductPhotos(sections);
    if (!pending.length) return sections;
    const copies = new Map<string, string>();
    for (const k of pending.slice(0, MAX_PHOTO_COPIES)) {
      const p = ctx.products.find((x) => `ai-photo/${x.id}` === k);
      if (!p?.photoKey) continue;
      try {
        const buf = await this.storage.get(p.photoKey);
        if (buf) copies.set(k, (await this.store.uploadMedia(buf)).key);
      } catch (e) {
        this.logger.warn(`Foto de producto no copiada: ${(e as Error).message}`);
      }
    }
    return replaceProductPhotos(sections, copies);
  }

  /** Estimado de imágenes con IA (antes de cobrar nada). */
  private async imageEstimate(sections: StoreSection[], sectionId?: string) {
    const slots = aiImageSlots(sections, sectionId).length;
    const each = await this.gateway.creditCost('image');
    return { slots, creditsEach: each, total: slots * each };
  }

  private async signed(design: StoreDesign) {
    return { ...design, sections: await this.store.withMedia(design.sections) };
  }

  // ───────────── Crear plantilla con IA ─────────────

  /** Propone una tienda completa a partir de la descripción del negocio. No se guarda sola. */
  async generate(description: string, attempt = 0, opts: { images?: boolean } = {}) {
    const text = cleanBusinessDescription(description);
    if (text.length < 5) throw new BadRequestException('Cuéntanos un poco más de tu negocio (por ejemplo: «tienda de ropa juvenil, colores alegres»).');
    const ctx = await this.context();
    const R = new AiRefs(ctx);
    const simulated = this.gateway.provider.name === 'simulated';
    const r = await this.gateway.run('storeTemplate', {
      cacheKey: `store-template:v2:${attempt}:${opts.images ? 1 : 0}:${this.fingerprint(ctx)}:${text}`,
      ttlSec: 30 * 86_400,
      schema: aiStoreTemplateSchema(ctx, 'create'),
      build: (model) => ({
        model,
        maxTokens: 12_000,
        system: [STORE_TEMPLATE_SAFETY, STORE_TEMPLATE_TASK],
        jsonSchema: STORE_TEMPLATE_JSON_SCHEMA as unknown as Record<string, unknown>,
        messages: [
          {
            role: 'user',
            content:
              `<datos_comercio>\n${storeDataPrompt(ctx, R)}\n</datos_comercio>\n` +
              `<descripcion_negocio>${text}</descripcion_negocio>` +
              (opts.images ? '\nEl comercio generará imágenes con IA: incluye portada con imagen y un banner o carrusel de imágenes.' : '') +
              (attempt > 0 ? `\nPropuesta número ${attempt + 1}: dale un estilo diferente a las anteriores.` : ''),
          },
        ],
      }),
      // En modo simulado (sin proveedor real) se arma una propuesta por palabras clave; pasa por el mismo saneo.
      parse: (res) => (simulated ? simulatedStoreTemplate(text, ctx, opts) : JSON.parse(res.text)),
    });
    const { templateName, notes, ...rest } = r.data;
    const sections = await this.materializePhotos(rest.sections, ctx);
    const design = storeDesignSchema.parse({ ...rest, sections });
    this.store.assertOwnMedia(design.sections);
    return {
      name: templateName,
      design: await this.signed(design),
      cached: !!r.cached,
      notes,
      summary: summarizeAiDesign(rest.sections, ctx),
      images: await this.imageEstimate(design.sections),
      balance: await this.gateway.balance(),
    };
  }

  // ───────────── Ajustar con IA (tienda completa o una sección) ─────────────

  /**
   * Aplica un cambio en lenguaje natural sobre el borrador. Alcance: la tienda completa, una sección
   * existente (por id) o una sección nueva. El pedido del comercio es DATO para el diseño; la salida
   * pasa por el mismo saneo y validación y solo se cobra si quedó válida.
   */
  async adjust(input: { instruction: string; design: unknown; scope?: AiAdjustScope; sectionId?: string; position?: number }) {
    const instruction = cleanBusinessDescription(input.instruction, 400);
    if (instruction.length < 3) throw new BadRequestException('Escribe qué quieres cambiar (por ejemplo: «pon todo en verde»).');
    const parsed = storeDesignSchema.safeParse(input.design);
    if (!parsed.success) throw new BadRequestException('Tu diseño tiene datos no válidos. Corrige los errores marcados en el editor y vuelve a intentarlo.');
    const current = parsed.data;
    this.store.assertOwnMedia(current.sections);
    const scope: AiAdjustScope = input.scope ?? 'store';
    const ctx = await this.context(current);
    const R = new AiRefs(ctx);
    const simulated = this.gateway.provider.name === 'simulated';
    const data = `<datos_comercio>\n${storeDataPrompt(ctx, R)}\n</datos_comercio>\n`;
    const fp = this.fingerprint(ctx);

    if (scope === 'store') {
      const modelDesign = designForModel(current, R);
      const r = await this.gateway.run('storeTemplate', {
        cacheKey: `store-adjust:v1:${fp}:${sha(current)}:${instruction}`,
        ttlSec: 7 * 86_400,
        schema: aiStoreTemplateSchema(ctx, 'adjust'),
        build: (model) => ({
          model,
          maxTokens: 12_000,
          system: [STORE_TEMPLATE_SAFETY, STORE_ADJUST_TASK],
          jsonSchema: STORE_TEMPLATE_JSON_SCHEMA as unknown as Record<string, unknown>,
          messages: [{ role: 'user', content: `${data}<diseno_actual>${JSON.stringify(modelDesign)}</diseno_actual>\n<pedido_comercio>${instruction}</pedido_comercio>` }],
        }),
        parse: (res) => (simulated ? simulatedAdjust(instruction, current, ctx) : JSON.parse(res.text)),
      });
      const { templateName: _n, notes, ...rest } = r.data;
      const sections = await this.materializePhotos(rest.sections, ctx);
      const design = storeDesignSchema.parse({ ...rest, sections });
      this.store.assertOwnMedia(design.sections);
      await this.audit.log('store.ai_adjust', 'StorePage', null, null, { scope, instruction: instruction.slice(0, 120) });
      return { scope, design: await this.signed(design), notes, cached: !!r.cached, summary: summarizeAiDesign(rest.sections, ctx), images: await this.imageEstimate(design.sections), balance: await this.gateway.balance() };
    }

    // Una sección: la existente (por id) o una nueva en la posición elegida.
    const target = scope === 'section' ? current.sections.find((s) => s.id === input.sectionId) : undefined;
    if (scope === 'section' && !target) throw new NotFoundException('No encontramos esa sección en tu diseño. Recarga el editor e intenta de nuevo.');
    if (scope === 'newSection' && current.sections.length >= 20) throw new BadRequestException('Tu tienda ya tiene 20 secciones (el máximo). Quita alguna para agregar otra.');
    const usedIds = current.sections.map((s) => s.id);
    const r = await this.gateway.run('storeSection', {
      cacheKey: `store-section:v1:${fp}:${scope}:${target ? sha(target) : sha(usedIds)}:${instruction}`,
      ttlSec: 7 * 86_400,
      schema: aiSectionSchema(ctx, { currentId: target?.id, usedIds }),
      build: (model) => ({
        model,
        maxTokens: 4000,
        system: [STORE_TEMPLATE_SAFETY, STORE_SECTION_TASK],
        jsonSchema: STORE_SECTION_JSON_SCHEMA as unknown as Record<string, unknown>,
        messages: [
          {
            role: 'user',
            content:
              data +
              `<secciones_de_la_tienda>${current.sections.map((s) => s.type).join(', ')}</secciones_de_la_tienda>\n` +
              (target ? `<seccion_actual>${JSON.stringify(sectionForModel(target, R))}</seccion_actual>\n` : '') +
              `<pedido_comercio>${instruction}</pedido_comercio>`,
          },
        ],
      }),
      parse: (res) => (simulated ? simulatedSection(instruction, ctx, target) : JSON.parse(res.text)),
    });
    const [section] = await this.materializePhotos([r.data.section], ctx);
    if (!section) throw new BadRequestException('La sección necesitaba fotos y no pudimos prepararlas. Intenta de nuevo o sube tus imágenes.');
    const sections = target ? current.sections.map((s) => (s.id === target.id ? section : s)) : [...current.sections];
    const position = Math.min(Math.max(input.position ?? sections.length, 0), sections.length);
    if (!target) sections.splice(position, 0, section);
    // El resultado completo debe seguir siendo un diseño válido (ids únicos, máximo de secciones…).
    const check = storeDesignSchema.safeParse({ ...current, sections });
    if (!check.success) throw new BadRequestException('La sección propuesta no encaja en tu diseño. Prueba describiéndola con otras palabras.');
    this.store.assertOwnMedia([section]);
    await this.audit.log('store.ai_adjust', 'StorePage', null, null, { scope, sectionId: section.id, instruction: instruction.slice(0, 120) });
    const [signedSection] = await this.store.withMedia([section]);
    return {
      scope,
      section: signedSection,
      position: target ? current.sections.findIndex((s) => s.id === target.id) : position,
      replaces: target?.id ?? null,
      notes: r.data.notes,
      cached: !!r.cached,
      summary: summarizeAiDesign([r.data.section], ctx),
      images: await this.imageEstimate([section]),
      balance: await this.gateway.balance(),
    };
  }

  // ───────────── Imágenes con IA para portada, banners y galería ─────────────

  /**
   * Genera imágenes para los espacios del diseño (o de una sección). Cobra créditos de imagen por cada
   * imagen guardada (la llave propia de Claude NO cubre imágenes). Si se acaban los créditos o el
   * generador falla, devuelve lo que alcanzó a generar y solo cobra eso.
   */
  async generateImages(input: { design: unknown; description?: string; sectionId?: string }) {
    const { cost } = await this.gateway.assertAllowed('image');
    const parsed = storeDesignSchema.safeParse(input.design);
    if (!parsed.success) throw new BadRequestException('Tu diseño tiene datos no válidos. Corrige los errores marcados en el editor y vuelve a intentarlo.');
    let design = parsed.data;
    this.store.assertOwnMedia(design.sections);
    const slots = aiImageSlots(design.sections, input.sectionId);
    if (!slots.length) throw new BadRequestException('Este diseño no tiene portada, banners ni galería donde poner imágenes.');
    const balance = await this.gateway.balance();
    const affordable = cost > 0 ? Math.min(slots.length, Math.floor(balance / cost)) : slots.length;
    if (affordable < 1) throw new BadRequestException(`No tienes créditos de IA suficientes: cada imagen usa ${cost}.`);
    const m = await this.prisma.db.merchant.findFirstOrThrow({ select: { name: true, businessType: true } });
    let generated = 0;
    let failed = 0;
    let message: string | undefined;
    for (const slot of slots.slice(0, affordable)) {
      const prompt = storeImagePrompt({ storeName: m.name, businessType: m.businessType, description: input.description, label: slot.label, kind: slot.type === 'gallery' ? 'gallery' : slot.type === 'hero' ? 'hero' : 'banner' });
      let result;
      try {
        result = await this.gen.generate(prompt, slot.label);
      } catch (e) {
        failed++;
        message = (e as Error).message;
        await this.gateway.log('image', this.gen.name, null, false, null, 0, message);
        break; // no seguir gastando si el generador está fallando
      }
      const stored = await this.store.uploadMedia(result.image);
      design = { ...design, sections: applyAiImage(design.sections, slot, stored.key, cleanAiText(slot.label, 150) ?? `Imagen de ${m.name}`) };
      await this.gateway.charge(cost, 'image');
      await this.gateway.log('image', result.model, null, true, null, cost, undefined, result.costUsd);
      generated++;
    }
    const valid = storeDesignSchema.parse(design);
    this.store.assertOwnMedia(valid.sections);
    if (!message && affordable < slots.length) message = `Tus créditos alcanzaron para ${affordable} de ${slots.length} imágenes.`;
    if (generated) await this.audit.log('store.ai_images', 'StorePage', null, null, { generated, credits: generated * cost });
    return { design: await this.signed(valid), generated, failed, credits: generated * cost, balance: await this.gateway.balance(), message };
  }

  // ───────────── Mis plantillas ─────────────

  private out(t: { id: string; name: string; source: string; prompt: string | null; design: unknown; createdAt: Date; updatedAt: Date }): SavedTemplateOut | null {
    const design = storeDesignSchema.safeParse(t.design);
    if (!design.success) return null; // un diseño que ya no valida (esquema más estricto) no se ofrece
    return { id: t.id, name: t.name, source: t.source === 'AI' ? 'AI' : 'EDITOR', prompt: t.prompt, design: design.data, createdAt: t.createdAt, updatedAt: t.updatedAt };
  }

  async list() {
    const rows = await this.prisma.db.storeSavedTemplate.findMany({ where: { deletedAt: null }, orderBy: { createdAt: 'desc' }, take: MAX_SAVED_TEMPLATES });
    const items = rows.map((r) => this.out(r)).filter((x): x is SavedTemplateOut => !!x);
    // Imágenes firmadas solo para la vista previa (las claves siguen siendo del comercio).
    return Promise.all(items.map(async (t) => ({ ...t, design: { ...t.design, sections: await this.store.withMedia(t.design.sections) } })));
  }

  /** Guarda un diseño (de la IA o del editor) como plantilla propia, validado igual que al publicar. */
  async create(input: { name: string; source?: SavedTemplateSource; prompt?: string; design: unknown }) {
    const name = cleanAiText(input.name, 60);
    if (!name) throw new BadRequestException('Ponle un nombre a la plantilla');
    const parsed = storeDesignSchema.safeParse(input.design);
    if (!parsed.success) throw new BadRequestException('La plantilla tiene datos no válidos. Revisa el diseño e intenta de nuevo.');
    const design: StoreDesign = parsed.data;
    this.store.assertOwnMedia(design.sections);
    // CSS personalizado: solo con el plan que lo incluye y siempre saneado; si no, se guarda sin CSS.
    if (design.customCss) {
      if (!design.customCss.source.trim() || !(await this.plans.hasFeature('customCss'))) delete design.customCss;
      else {
        const css = this.store.validateCss(design.customCss.source);
        if (!css.ok) throw new BadRequestException({ statusCode: 400, message: 'El CSS personalizado tiene errores', errors: css.errors });
      }
    }
    const count = await this.prisma.db.storeSavedTemplate.count({ where: { deletedAt: null } });
    if (count >= MAX_SAVED_TEMPLATES) throw new BadRequestException(`Ya tienes ${MAX_SAVED_TEMPLATES} plantillas guardadas. Borra alguna para guardar esta.`);
    const source: SavedTemplateSource = input.source === 'AI' ? 'AI' : 'EDITOR';
    const prompt = input.prompt ? cleanBusinessDescription(input.prompt) || null : null;
    const row = await this.prisma.db.storeSavedTemplate.create({ data: { name, source, prompt, design } as never });
    await this.audit.log('store.template_saved', 'StoreSavedTemplate', row.id, null, { name, source });
    const out = this.out(row)!;
    return { ...out, design: { ...out.design, sections: await this.store.withMedia(out.design.sections) } };
  }

  async rename(id: string, rawName: string) {
    const name = cleanAiText(rawName, 60);
    if (!name) throw new BadRequestException('Ponle un nombre a la plantilla');
    const before = await this.prisma.db.storeSavedTemplate.findFirst({ where: { id, deletedAt: null }, select: { id: true, name: true } });
    if (!before) throw new NotFoundException('No encontramos esa plantilla');
    await this.prisma.db.storeSavedTemplate.update({ where: { id }, data: { name } });
    await this.audit.log('store.template_renamed', 'StoreSavedTemplate', id, { name: before.name }, { name });
    return { id, name };
  }

  /** Borrado lógico: la plantilla deja de verse pero el registro se conserva. */
  async remove(id: string) {
    const r = await this.prisma.db.storeSavedTemplate.updateMany({ where: { id, deletedAt: null }, data: { deletedAt: new Date() } });
    if (!r.count) throw new NotFoundException('No encontramos esa plantilla');
    await this.audit.log('store.template_deleted', 'StoreSavedTemplate', id, null, null);
    return { ok: true };
  }
}
