import { Injectable } from '@nestjs/common';
import { requireMerchantId } from '../common/context';
import { RedisService } from '../common/redis.service';
import { PrismaService } from '../prisma/prisma.service';

export const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9ñ\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Búsqueda de productos en PostgreSQL: similitud por trigramas (pg_trgm + unaccent) sobre nombre,
 * marca, categoría y etiquetas, + texto completo en español, + SINÓNIMOS del comercio
 * ("pola" = "cerveza"). Siempre parametrizada y filtrada por comercio.
 */
@Injectable()
export class SearchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  async synonyms(): Promise<Array<{ term: string; synonyms: string[] }>> {
    const merchantId = requireMerchantId();
    return this.redis.cached(`store:${merchantId}:synonyms`, 300, () =>
      this.prisma.db.synonym.findMany({ select: { term: true, synonyms: true } }),
    );
  }

  /** Expande la consulta con sinónimos: "una pola" → ["una pola", "cerveza", "pola"]. */
  async expand(query: string): Promise<string[]> {
    const q = normalize(query);
    const terms = new Set<string>([q]);
    const words = q.split(' ');
    for (const s of await this.synonyms()) {
      const all = [s.term, ...s.synonyms].map(normalize);
      if (all.some((w) => (w.includes(' ') ? q.includes(w) : words.includes(w) || words.includes(`${w}s`)))) {
        all.forEach((w) => terms.add(w));
      }
    }
    // Palabras significativas sueltas (sin artículos) ayudan con frases largas.
    for (const w of words) {
      if (w.length < 4 || STOP.has(w)) continue;
      terms.add(w);
      // Singular aproximado: "jeans" → "jean", "empanadas" → "empanada", "limones" → "limon".
      if (w.endsWith("es") && w.length > 5) terms.add(w.slice(0, -2));
      else if (w.endsWith("s")) terms.add(w.slice(0, -1));
    }
    return [...terms].slice(0, 16);
  }

  async search(query: string, limit = 5, opts: { publicOnly?: boolean; channel?: string } = {}) {
    const merchantId = requireMerchantId();
    const terms = await this.expand(query);
    if (!terms.length || !terms[0]) return [];
    const publicOnly = !!opts.publicOnly;
    const channel = opts.channel ?? '';
    return this.prisma.tx((tx) =>
      tx.$queryRaw<Array<{ id: string; name: string; score: number }>>`
        WITH terms AS (SELECT unnest(${terms}::text[]) AS t)
        SELECT p.id, p.name,
          SUM(GREATEST(
            word_similarity(t.t, f_unaccent(lower(p.name || ' ' || coalesce(p.brand, '') || ' ' || array_to_string(p.tags, ' ') || ' ' || coalesce(c.name, '')))),
            CASE WHEN to_tsvector('spanish', f_unaccent(p.name || ' ' || coalesce(p.description, ''))) @@ plainto_tsquery('spanish', t.t) THEN 0.5 ELSE 0 END
          ))::float AS score
        FROM "Product" p
        LEFT JOIN "Category" c ON c.id = p."categoryId"
        CROSS JOIN terms AS t
        WHERE p."merchantId" = ${merchantId}::uuid AND p."deletedAt" IS NULL AND p.status <> 'HIDDEN'
          AND (${publicOnly} = false OR p.status IN ('ACTIVE', 'ON_DEMAND', 'PRESALE', 'SOLD_OUT'))
          AND (${channel} = '' OR ${channel} = ANY(p.channels))
        GROUP BY p.id, p.name
        HAVING MAX(GREATEST(
            word_similarity(t.t, f_unaccent(lower(p.name || ' ' || coalesce(p.brand, '') || ' ' || array_to_string(p.tags, ' ') || ' ' || coalesce(c.name, '')))),
            CASE WHEN to_tsvector('spanish', f_unaccent(p.name || ' ' || coalesce(p.description, ''))) @@ plainto_tsquery('spanish', t.t) THEN 0.5 ELSE 0 END
          )) >= 0.45
        ORDER BY score DESC, p.name ASC
        LIMIT ${Math.min(limit, 50)}`,
    );
  }
}

const STOP = new Set(['quiero', 'tienen', 'tiene', 'para', 'regalas', 'regala', 'favor', 'cuanto', 'vale', 'necesito', 'busco', 'hola', 'buenas', 'unas', 'unos', 'como', 'esta', 'estan', 'precio', 'dame', 'mandame', 'enviame', 'pedir', 'comprar', 'venden', 'hay']);
