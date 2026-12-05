import { applyTemplate, storeDesignSchema, themeTokensSchema } from '@vendeya/shared';
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import { aiTemplateError, asStoreTemplate } from './api';
import TemplateGallery from './TemplateGallery.vue';

const design = storeDesignSchema.parse({
  tokens: { preset: 'tech-neon', primary: '#7c3aed', accent: '#22d3ee', mode: 'dark', fontHeading: 'Space Grotesk', showWhatsappButton: false },
  sections: [
    { id: 'hero', type: 'hero', variant: 'mesh', title: 'Sube de nivel' },
    { id: 'products', type: 'products', title: 'Todos los productos' },
  ],
  copy: { footerAbout: 'Tienda gamer' },
});

describe('plantillas con IA y propias en el editor', () => {
  it('convierte una plantilla propia al formato de la galería sin arrastrar el preset ni el botón de WhatsApp', () => {
    const t = asStoreTemplate({ name: 'Gamer', design }, { ai: true });
    expect(t).toMatchObject({ id: 'ia', name: 'Gamer', category: 'general' });
    expect(t.tokens).not.toHaveProperty('preset');
    expect(t.tokens).not.toHaveProperty('showWhatsappButton');
    // Al aplicarla se conserva el botón de WhatsApp del comercio y los colores de la plantilla.
    const current = { tokens: themeTokensSchema.parse({ showWhatsappButton: true }), sections: [] };
    const next = applyTemplate(t, current, { keepColors: false, keepContent: false });
    expect(next.tokens).toMatchObject({ primary: '#7c3aed', mode: 'dark', showWhatsappButton: true });
    expect(next.sections.map((s: { id: string }) => s.id)).toEqual(['hero', 'products']);
  });

  it('explica los errores de la IA en lenguaje sencillo', () => {
    const e = (code: string, message = '', status = 403) => aiTemplateError({ status, code, messages: [message] });
    expect(e('AI_NOT_ALLOWED', 'No tienes créditos de IA suficientes. Compra un paquete adicional.')).toMatchObject({ buyCredits: true });
    expect(e('AI_NOT_ALLOWED', 'La IA generativa solo está disponible en el plan Distribuidor')).toMatchObject({ upgrade: true });
    expect(e('PLAN_FEATURE_REQUIRED')).toMatchObject({ upgrade: true });
    expect(e('AI_INVALID_OUTPUT').message).toMatch(/no se descontaron créditos/);
    expect(e('AI_UNAVAILABLE').message).toMatch(/no está disponible/);
    expect(e('ERROR', '', 429).message).toMatch(/Espera un minuto/);
    expect(e('VALIDATION_ERROR', 'description must be longer').message).toBe('description must be longer');
  });

  it('la galería invita a crear con IA (con candado sin el plan) y muestra «Mis plantillas»', async () => {
    const w = mount(TemplateGallery, { props: { showAi: true, aiLocked: true }, slots: { mine: '<div data-testid="mis">Mis plantillas</div>' } });
    const btn = w.get('[data-testid="crear-plantilla-ia"]');
    expect(btn.text()).toContain('Crear plantilla con IA');
    expect(w.text()).toContain('Incluido en el plan Distribuidor');
    expect(w.find('[data-testid="mis"]').exists()).toBe(true);
    await btn.trigger('click');
    expect(w.emitted('ai')).toHaveLength(1);
  });

  it('sin la opción, la galería se ve como siempre', () => {
    const w = mount(TemplateGallery);
    expect(w.find('[data-testid="crear-plantilla-ia"]').exists()).toBe(false);
  });
});
