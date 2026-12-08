import { describe, expect, it } from 'vitest';
import { LANDING_TOPICS, findTopic } from '../utils/landing-topics';

describe('páginas de soluciones (SEO)', () => {
  it('slugs únicos, en minúscula y sin chocar con rutas del sitio', () => {
    const slugs = LANDING_TOPICS.map((t) => t.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const s of slugs) {
      expect(s).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(['t', 'terminos', 'privacidad', 'api', 'healthz', 'sitemap.xml', 'robots.txt']).not.toContain(s);
    }
  });

  it('títulos y descripciones con largo apto para Google y sin repetirse', () => {
    for (const t of LANDING_TOPICS) {
      expect(t.metaTitle.length, t.slug).toBeLessThanOrEqual(70);
      expect(t.metaDescription.length, t.slug).toBeGreaterThanOrEqual(110);
      expect(t.metaDescription.length, t.slug).toBeLessThanOrEqual(165);
    }
    expect(new Set(LANDING_TOPICS.map((t) => t.metaTitle)).size).toBe(LANDING_TOPICS.length);
    expect(new Set(LANDING_TOPICS.map((t) => t.h1)).size).toBe(LANDING_TOPICS.length);
  });

  it('contenido suficiente, preguntas y enlaces internos válidos', () => {
    for (const t of LANDING_TOPICS) {
      const words = [t.lead, ...t.sections.flatMap((s) => [...s.paragraphs, ...(s.bullets ?? [])]), ...t.faqs.map((f) => f.a)].join(' ').split(/\s+/).length;
      expect(words, t.slug).toBeGreaterThan(350);
      expect(t.faqs.length).toBeGreaterThanOrEqual(3);
      for (const r of t.related) {
        expect(findTopic(r), `${t.slug} → ${r}`).toBeTruthy();
        expect(r).not.toBe(t.slug);
      }
      expect(t.updated).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it('no promete reseñas, cifras de clientes ni el primer lugar', () => {
    const all = JSON.stringify(LANDING_TOPICS).toLowerCase();
    expect(all).not.toMatch(/\d[\d.]* (clientes|comercios|negocios) (usan|confían)|estrellas|el mejor|n[úu]mero 1/);
  });
});
