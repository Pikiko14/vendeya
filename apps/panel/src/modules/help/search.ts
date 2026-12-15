import type { PlanFeature, Role } from '@vendeya/shared';
import type { Component } from 'vue';

/** Un bloque de una guía: un título, un texto corto, pasos numerados y, si aplica, un ejemplo en pesos. */
export interface GuideSection {
  title: string;
  text?: string;
  steps?: string[];
  example?: string;
  tip?: string;
}

export interface GuideFaq {
  q: string;
  a: string;
}

/** Enlace directo a la pantalla (por nombre de ruta del panel, nunca una URL externa). */
export interface GuideLink {
  label: string;
  route: string;
  /** Opcional: query de la ruta (p. ej. una pestaña). */
  query?: Record<string, string>;
}

/** Módulos del centro de ayuda, en el orden en que se muestran. */
export const HELP_MODULES = [
  'Empezar',
  'Ventas y clientes',
  'Tienda y catálogo',
  'WhatsApp y chat',
  'Inventario',
  'Punto de venta',
  'Facturación electrónica',
  'Compras y gastos',
  'Contabilidad',
  'Impuestos',
  'IA y reportes',
  'Configuración y cuenta',
  'Plataforma',
] as const;
export type HelpModule = (typeof HELP_MODULES)[number];

export interface Guide {
  slug: string;
  /** Módulo donde se agrupa en el centro de ayuda. */
  module: HelpModule;
  title: string;
  summary: string;
  icon: Component;
  /** Quiénes la usan normalmente (solo informativo: cualquiera puede leer la ayuda). */
  roles?: Role[];
  /** Función del plan que necesita (se muestra el candado si el plan no la incluye). */
  feature?: PlanFeature;
  /** Prefijos de ruta del panel para los que esta guía es la ayuda contextual del botón "?". */
  paths?: string[];
  keywords: string[];
  sections: GuideSection[];
  faqs: GuideFaq[];
  links: GuideLink[];
}

/** Minúsculas y sin tildes, para que "facturacion" encuentre "Facturación". */
export function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9ñ\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function guideText(g: Guide): string {
  return normalize(
    [
      ...g.sections.flatMap((s) => [s.title, s.text ?? '', ...(s.steps ?? []), s.example ?? '', s.tip ?? '']),
      ...g.faqs.flatMap((f) => [f.q, f.a]),
    ].join(' '),
  );
}

/**
 * Busca guías por palabras: cada palabra debe aparecer en algún lado; puntúa más si está en el título o en las
 * palabras clave. Devuelve las guías ordenadas por relevancia (sin búsqueda, en su orden original).
 */
export function searchGuides(guides: Guide[], query: string): Guide[] {
  const words = normalize(query).split(' ').filter((w) => w.length > 1);
  if (!words.length) return guides;
  const scored = guides
    .map((g, i) => {
      const title = normalize(g.title);
      const keys = normalize(`${g.keywords.join(' ')} ${g.summary}`);
      const body = guideText(g);
      let score = 0;
      for (const w of words) {
        if (title.includes(w)) score += 5;
        else if (keys.includes(w)) score += 3;
        else if (body.includes(w)) score += 1;
        else return { g, i, score: -1 };
      }
      return { g, i, score };
    })
    .filter((x) => x.score > 0);
  return scored.sort((a, b) => b.score - a.score || a.i - b.i).map((x) => x.g);
}

/** Preguntas frecuentes de todas las guías que coinciden con la búsqueda (todas las palabras en la pregunta o respuesta). */
export function searchFaqs(guides: Guide[], query: string): { guide: Guide; faq: GuideFaq }[] {
  const words = normalize(query).split(' ').filter((w) => w.length > 1);
  const all = guides.flatMap((guide) => guide.faqs.map((faq) => ({ guide, faq })));
  if (!words.length) return all;
  return all.filter(({ faq }) => {
    const t = normalize(`${faq.q} ${faq.a}`);
    return words.every((w) => t.includes(w));
  });
}

/** La guía que corresponde a una ruta del panel (el prefijo más largo gana). */
export function guideForPath(guides: Guide[], path: string): Guide | null {
  let best: { g: Guide; len: number } | null = null;
  for (const g of guides) {
    for (const p of g.paths ?? []) {
      const match = p === '/' ? path === '/' : path === p || path.startsWith(`${p}/`);
      if (match && (!best || p.length > best.len)) best = { g, len: p.length };
    }
  }
  return best?.g ?? null;
}
