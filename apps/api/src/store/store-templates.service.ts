import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { storeDesignSchema, type StoreDesign } from '@vendeya/shared';
import { AiGatewayService } from '../ai/ai-gateway.service';
import {
  aiStoreTemplateSchema,
  cleanAiText,
  cleanBusinessDescription,
  simulatedStoreTemplate,
  STORE_TEMPLATE_JSON_SCHEMA,
  STORE_TEMPLATE_SAFETY,
  STORE_TEMPLATE_TASK,
} from '../ai/store-template-ai';
import { AuditService } from '../audit/audit.service';
import { PlansService } from '../plans/plans.service';
import { PrismaService } from '../prisma/prisma.service';
import { StoreService } from './store.service';

/** Máximo de plantillas guardadas por comercio (evita abuso de almacenamiento). */
export const MAX_SAVED_TEMPLATES = 30;
export type SavedTemplateSource = 'AI' | 'EDITOR';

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

/**
 * "Crear plantilla con IA" y "Mis plantillas". La IA propone (cobra solo si la propuesta quedó
 * válida tras el saneo); guardar, renombrar y borrar no usan créditos.
 */
@Injectable()
export class StoreTemplatesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: AiGatewayService,
    private readonly store: StoreService,
    private readonly plans: PlansService,
    private readonly audit: AuditService,
  ) {}

  /** Propone una plantilla a partir de la descripción del negocio. No se guarda sola. */
  async generate(description: string, attempt = 0) {
    const text = cleanBusinessDescription(description);
    if (text.length < 5) throw new BadRequestException('Cuéntanos un poco más de tu negocio (por ejemplo: «tienda de ropa juvenil, colores alegres»).');
    const m = await this.prisma.db.merchant.findFirstOrThrow({ select: { name: true, businessType: true } });
    const storeName = cleanBusinessDescription(m.name, 80);
    const simulated = this.gateway.provider.name === 'simulated';
    const r = await this.gateway.run('storeTemplate', {
      cacheKey: `store-template:v1:${attempt}:${text}`,
      ttlSec: 30 * 86_400,
      schema: aiStoreTemplateSchema,
      build: (model) => ({
        model,
        maxTokens: 3000,
        system: [STORE_TEMPLATE_SAFETY, STORE_TEMPLATE_TASK],
        jsonSchema: STORE_TEMPLATE_JSON_SCHEMA as unknown as Record<string, unknown>,
        messages: [
          {
            role: 'user',
            content:
              `<datos_comercio>Nombre: ${storeName}. Tipo: ${cleanBusinessDescription(String(m.businessType ?? ''), 40)}.</datos_comercio>\n` +
              `<descripcion_negocio>${text}</descripcion_negocio>` +
              (attempt > 0 ? `\nPropuesta número ${attempt + 1}: dale un estilo diferente a las anteriores.` : ''),
          },
        ],
      }),
      // En modo simulado (sin proveedor real) se arma una propuesta por palabras clave; pasa por el mismo saneo.
      parse: (res) => (simulated ? simulatedStoreTemplate(text, storeName) : JSON.parse(res.text)),
    });
    const { templateName, ...design } = r.data;
    return {
      name: templateName,
      design: design as StoreDesign,
      cached: !!r.cached,
      balance: await this.gateway.balance(),
    };
  }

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
