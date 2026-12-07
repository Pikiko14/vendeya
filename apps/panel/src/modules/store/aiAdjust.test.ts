import { storeDesignSchema, themeTokensSchema, type PlanFeature } from '@vendeya/shared';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MeResponse } from '@/lib/types';
import { useAuthStore } from '@/stores/auth';

vi.mock('@/lib/api', () => ({
  api: { get: vi.fn(), post: vi.fn() },
  CSRF_HEADER: {},
  configureApi: vi.fn(),
  http: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

import { http } from '@/lib/api';
import { ApiError } from '@/lib/errors';
import AiAdjustDialog from './AiAdjustDialog.vue';
import AiTemplateDialog from './AiTemplateDialog.vue';
import { cleanSections, describeDesignChanges, type AiAdjustResult, type AiAdjustScope } from './api';
import { validateDesign } from './editor';
import LayersPanel from './LayersPanel.vue';

const P1 = 'aaaaaaaa-0000-4000-8000-000000000001';

function login(features: PlanFeature[] = ['ai']) {
  const auth = useAuthStore();
  auth.me = {
    user: { id: 'u1', email: 'a@b.co', name: 'Ana', emailVerifiedAt: null, mfaEnabled: false, isPlatformAdmin: false },
    merchants: [{ id: 'm1', name: 'Gamer', slug: 'gamer', role: 'OWNER', onboardingDone: true }],
    currentMerchantId: 'm1',
    role: 'OWNER',
    plan: { code: 'DIST', name: 'Distribuidor', features },
    mfaRecommended: false,
    mfaEnforced: false,
  } as unknown as MeResponse;
}

const design = storeDesignSchema.parse({
  tokens: { primary: '#4f46e5' },
  sections: [
    { id: 'hero', type: 'hero', title: 'Hola' },
    { id: 'promo', type: 'banner', title: 'Banner de ofertas' },
    { id: 'products', type: 'products' },
  ],
  copy: {},
});
const body = () => document.body.textContent ?? '';
const q = (sel: string) => document.body.querySelector(sel) as HTMLElement | null;
const clickText = (text: string) => [...document.body.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!.click();

beforeEach(() => {
  setActivePinia(createPinia());
  document.body.innerHTML = '';
  vi.mocked(http.get).mockReset();
  vi.mocked(http.post).mockReset();
  vi.mocked(http.get).mockResolvedValue({ balance: 20 } as never);
});

describe('IA sobre el borrador: utilidades', () => {
  it('describe en lenguaje sencillo lo que cambió', () => {
    const after = { ...design, tokens: { ...design.tokens, primary: '#15803d' }, sections: [design.sections[0]!, { id: 'faq', type: 'faq' as const, title: 'Preguntas sobre domicilios' }, design.sections[2]!], copy: { whatsappFab: 'Contáctenos' } };
    expect(describeDesignChanges(design, after)).toEqual(['Agregó: Preguntas sobre domicilios', 'Quitó: Banner de ofertas', 'Cambió los colores', 'Cambió textos de la tienda']);
    expect(describeDesignChanges(design, design)).toEqual(['Sin cambios visibles']);
  });

  it('conserva los productos y categorías elegidos al guardar el borrador', () => {
    const out = cleanSections([
      { id: 'offers', type: 'offers', enabled: true, productIds: [P1] },
      { id: 'hero', type: 'hero', enabled: true, productIds: [P1] },
    ]);
    expect(out[0]!.productIds).toEqual([P1]);
    expect(out[1]!.productIds).toBeUndefined();
  });

  it('no deja publicar testimonios de ejemplo visibles (ocultos sí)', () => {
    const tokens = themeTokensSchema.parse({});
    const sample = { id: 't', type: 'testimonials' as const, items: [{ title: 'Ejemplo: escribe aquí la opinión de un cliente real (1).', author: 'Nombre del cliente' }] };
    expect(validateDesign(tokens, [{ ...sample, enabled: false }], {}).ok).toBe(true);
    const v = validateDesign(tokens, [{ ...sample, enabled: true }], {});
    expect(v.ok).toBe(false);
    expect(v.errors['t.items.0.title']).toMatch(/opinión real/);
  });

  it('las capas ofrecen «Nueva sección con IA»', async () => {
    const w = mount(LayersPanel, { props: { sections: design.sections, selected: null, errors: {} } });
    await w.get('[data-testid="nueva-seccion-ia"]').trigger('click');
    expect(w.emitted('addAi')).toHaveLength(1);
  });
});

describe('«Ajustar con IA», «Nueva sección con IA» y «Cambiar diseño con IA»', () => {
  const mountDialog = (props: { scope: AiAdjustScope } & Record<string, unknown>) =>
    mount(AiAdjustDialog, { attachTo: document.body, props: { open: true, getDesign: () => design, ...props }, global: { stubs: { RouterLink: true } } });

  it('aplica el cambio a toda la tienda como borrador y muestra qué cambió', async () => {
    login();
    const result: AiAdjustResult = { scope: 'store', design: { ...design, tokens: { ...design.tokens, primary: '#15803d' } }, notes: [], cached: false, balance: 17 };
    vi.mocked(http.post).mockResolvedValue(result as never);
    const w = mountDialog({ scope: 'store' });
    await flushPromises();
    expect(body()).toContain('Usa 3 créditos de IA');
    clickText('Pon todo en verde');
    await flushPromises();
    q('[data-testid="ia-ajuste-enviar"]')!.click();
    await flushPromises();
    expect(http.post).toHaveBeenCalledWith('/store/templates/ai/adjust', { instruction: 'Pon todo en verde', design, scope: 'store' }, { silent: true });
    expect(w.emitted('apply')![0]).toEqual([result]);
    expect(body()).toContain('Cambió los colores');
    expect(body()).toContain('nada se publica');
    clickText('Deshacer');
    expect(w.emitted('undo')).toHaveLength(1);
    w.unmount();
  });

  it('nueva sección: la inserta en la posición elegida y ofrece imagen con su costo antes de cobrar', async () => {
    login();
    const section = { id: 'banner', type: 'banner' as const, title: 'Ofertas de fin de mes' };
    vi.mocked(http.post).mockImplementation(async (url: string) => {
      if (url.endsWith('/images')) return { design, generated: 1, failed: 0, credits: 5, balance: 11 } as never;
      return { scope: 'newSection', section, position: 1, replaces: null, notes: ['No incluimos «Ofertas» porque ningún producto tiene precio de oferta.'], cached: false, images: { slots: 1, creditsEach: 5, total: 5 }, summary: { sections: [], products: [{ id: P1, name: 'Mouse G502' }], categories: [], brands: [], productPhotos: 1, sampleTestimonials: false }, balance: 19 } as never;
    });
    const w = mountDialog({ scope: 'newSection', position: 1 });
    await flushPromises();
    expect(body()).toContain('Usa 1 crédito de IA');
    clickText('Un banner de ofertas de fin de mes');
    await flushPromises();
    q('[data-testid="ia-ajuste-enviar"]')!.click();
    await flushPromises();
    expect(vi.mocked(http.post).mock.calls[0]![1]).toMatchObject({ scope: 'newSection', position: 1 });
    expect(body()).toContain('Se agregó la sección «Ofertas de fin de mes» con Mouse G502');
    expect(body()).toContain('precio de oferta');
    expect(body()).toContain('5 créditos (5 c/u)');
    clickText('Generar');
    await flushPromises();
    expect(vi.mocked(http.post).mock.calls[1]).toEqual(['/store/templates/ai/images', { design, sectionId: 'banner' }, { silent: true }]);
    expect(w.emitted('images')).toHaveLength(1);
    w.unmount();
  });

  it('cambiar una sección envía su id; los errores se explican en lenguaje sencillo', async () => {
    login();
    vi.mocked(http.post).mockRejectedValue(new ApiError({ statusCode: 403, code: 'AI_INVALID_OUTPUT', message: 'x' }));
    const w = mountDialog({ scope: 'section', section: design.sections[1] });
    await flushPromises();
    expect(body()).toContain('«Banner de ofertas»');
    clickText('Hazla más llamativa');
    await flushPromises();
    q('[data-testid="ia-ajuste-enviar"]')!.click();
    await flushPromises();
    expect(vi.mocked(http.post).mock.calls[0]![1]).toMatchObject({ scope: 'section', sectionId: 'promo' });
    expect(q('[data-testid="ia-ajuste-error"]')!.textContent).toMatch(/no se descontaron créditos/);
    expect(w.emitted('apply')).toBeUndefined();
    w.unmount();
  });

  it('sin el plan muestra la invitación en vez del formulario', async () => {
    login([]);
    const w = mountDialog({ scope: 'store' });
    await flushPromises();
    expect(body()).toContain('plan Distribuidor');
    expect(q('[data-testid="ia-ajuste-enviar"]')).toBeNull();
    w.unmount();
  });
});

describe('Crear plantilla con IA: qué incluye e imágenes', () => {
  it('muestra secciones, productos reales, avisos y el costo exacto de las imágenes antes de generarlas', async () => {
    login();
    const proposal = {
      name: 'Gamer',
      design: { ...design, sections: [...design.sections, { id: 'testimonials', type: 'testimonials', enabled: false, items: [{ title: 'Ejemplo: escribe aquí la opinión de un cliente real (1).' }] }] },
      cached: false,
      notes: ['La IA propuso estilos con CSS personalizado, pero tu plan no lo incluye: se aplicó el diseño sin ese CSS.'],
      summary: { sections: [], products: [{ id: P1, name: 'Mouse G502' }], categories: [{ id: 'c', name: 'Mouse' }], brands: ['Logitech'], productPhotos: 2, sampleTestimonials: true },
      images: { slots: 3, creditsEach: 5, total: 15 },
      balance: 30,
    };
    vi.mocked(http.post).mockImplementation(async (url: string) => {
      if (url.endsWith('/images')) return { design: proposal.design, generated: 3, failed: 0, credits: 15, balance: 15 } as never;
      return proposal as never;
    });
    const w = mount(AiTemplateDialog, { attachTo: document.body, props: { open: true }, global: { stubs: { RouterLink: true } } });
    await flushPromises();
    clickText('Tienda de tecnología gamer, oscura y moderna, con banner de ofertas');
    (q('[data-testid="ia-imagenes"] button, [data-testid="ia-imagenes"] input') ?? q('[data-testid="ia-imagenes"]'))!.click();
    await flushPromises();
    clickText('Crear plantilla');
    await flushPromises();
    expect(vi.mocked(http.post).mock.calls[0]![1]).toMatchObject({ attempt: 0 });
    const incluye = q('[data-testid="ia-incluye"]')!.textContent!;
    expect(incluye).toContain('Mouse G502');
    expect(incluye).toContain('Logitech');
    expect(incluye).toContain('2 fotos de tus productos');
    expect(incluye).toMatch(/Ocultas para que las completes:.*Testimonios/);
    expect(q('[data-testid="ia-avisos"]')!.textContent).toContain('tu plan no lo incluye');
    expect(q('[data-testid="ia-imagenes-estimado"]')!.textContent).toContain('3 imágenes para portada, banners y galería · 15 créditos (5 c/u)');
    clickText('Generar 3 imágenes');
    await flushPromises();
    expect(vi.mocked(http.post).mock.calls[1]![0]).toBe('/store/templates/ai/images');
    expect(q('[data-testid="ia-imagenes-estimado"]')!.textContent).toContain('se generaron 3 imágenes');
    w.unmount();
  });
});
