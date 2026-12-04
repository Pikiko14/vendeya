import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SearchService } from '../products/search.service';
import { ItemChunk, matchAttributes, namesProduct, normalize, splitItems, stem, stripAttributeWords } from './nlu';

export type ExtractedItem = {
  chunk: ItemChunk;
  productId: string;
  productName: string;
  attributes: Array<{ name: string; values: string[] }>;
  chosen: Record<string, string>;
  variantId: string | null;
  variantTitle: string | null;
  /** Atributos que faltan para identificar la variante (ej. Talla). */
  missing: Array<{ name: string; values: string[] }>;
  saleUnit: { id: string; name: string; factor: number } | null;
  quantity: number | null;
  alternatives: Array<{ id: string; name: string }>;
  /** El cliente nombró el producto (no es una coincidencia débil por parecido de letras). */
  confident: boolean;
};

const UNIT_WORDS = ['paca', 'caja', 'six', 'pack', 'fardo', 'bulto', 'docena', 'jarra', 'personal', 'canasta', 'bolsa', 'display'];

/**
 * Extracción de pedido por patrones: cantidad + producto + atributos de variante usando los
 * valores reales del comercio. "quiero 2 camisetas negras talla M" → 2 × Camiseta / Negro / M.
 */
@Injectable()
export class OrderExtractor {
  constructor(
    private readonly prisma: PrismaService,
    private readonly search: SearchService,
  ) {}

  async extract(text: string): Promise<ExtractedItem[]> {
    const chunks = splitItems(text);
    const out: ExtractedItem[] = [];
    for (const chunk of chunks.slice(0, 10)) {
      if (!chunk.words) continue;
      const found = await this.search.search(chunk.words, 5, { channel: 'BOT' });
      if (!found.length) continue;
      const item = await this.resolve(chunk, found[0].id, found.slice(1).map((f) => ({ id: f.id, name: f.name })));
      if (item) out.push(item);
    }
    return out;
  }

  async resolve(chunk: ItemChunk, productId: string, alternatives: Array<{ id: string; name: string }> = []): Promise<ExtractedItem | null> {
    const p = await this.prisma.db.product.findFirst({
      where: { id: productId, deletedAt: null },
      select: {
        id: true,
        name: true,
        brand: true,
        tags: true,
        category: { select: { name: true } },
        attributes: true,
        saleUnits: { where: { deletedAt: null }, select: { id: true, name: true, factor: true } },
        variants: { where: { deletedAt: null, active: true }, select: { id: true, title: true, attributes: true } },
      },
    });
    if (!p || !p.variants.length) return null;
    const attributes = ((p.attributes as Array<{ name: string; values: string[] }>) ?? []).filter((a) => a.values?.length);
    const chosen = matchAttributes(chunk.words, attributes);
    const candidates = p.variants.filter((v) => {
      const va = v.attributes as Record<string, string>;
      return Object.entries(chosen).every(([k, val]) => va[k] === val);
    });
    let variantId: string | null = null;
    let variantTitle: string | null = null;
    const missing: Array<{ name: string; values: string[] }> = [];
    if (candidates.length === 1) {
      variantId = candidates[0].id;
      variantTitle = candidates[0].title;
    } else if (candidates.length > 1) {
      for (const a of attributes) {
        if (chosen[a.name]) continue;
        const vals = [...new Set(candidates.map((c) => (c.attributes as Record<string, string>)[a.name]).filter(Boolean))];
        if (vals.length > 1) missing.push({ name: a.name, values: vals });
      }
    }
    // Unidad de venta mencionada ("una paca de arroz", "caja de cerveza", "six pack").
    const norm = normalize(chunk.words);
    const units = p.saleUnits.filter((u) => u.factor > 1);
    const saleUnit =
      units.find((u) => UNIT_WORDS.some((w) => norm.includes(w) && normalize(u.name).includes(w))) ??
      units.find((u) => normalize(u.name).split(' ').some((w) => w.length > 3 && norm.split(' ').map(stem).includes(stem(w)))) ??
      null;
    return {
      chunk: { ...chunk, words: stripAttributeWords(chunk.words, attributes) },
      productId: p.id,
      productName: p.name,
      attributes,
      chosen,
      variantId,
      variantTitle,
      missing,
      saleUnit,
      quantity: chunk.qty,
      alternatives,
      confident: !chunk.words || namesProduct(chunk.words, [p.name, p.brand ?? '', ...(p.tags ?? []), p.category?.name ?? '', ...attributes.flatMap((a) => a.values)].join(' ')),
    };
  }
}
