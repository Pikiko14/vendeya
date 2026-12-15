import { describe, expect, it } from 'vitest';
import { Home, Package, Store } from 'lucide-vue-next';
import type { VisibleNavItem } from '@/composables/useNav';
import type { RouteRecordRaw } from 'vue-router';
import { modules, navItems } from '..';
import { GUIDES, helpTargetFor } from './guides';
import { HELP_PATHS } from './paths';
import { guideForPath, HELP_MODULES, normalize, searchFaqs, searchGuides, type Guide } from './search';
import { buildTourSteps, placeCard, TOUR_TEXTS } from './tour';

const item = (id: string, over: Partial<VisibleNavItem> = {}): VisibleNavItem => ({ id, label: id, to: '/', icon: Home, order: 0, locked: false, ...over });

describe('recorrido guiado', () => {
  it('muestra solo lo que el usuario ve en su menú, con candado si el plan no lo incluye', () => {
    const steps = buildTourSteps([item('dashboard'), item('pos', { locked: true }), item('profile'), item('platform')], { mobile: false, mobilePrimaryIds: [] });
    expect(steps.map((s) => s.id)).toEqual(['intro', 'dashboard', 'pos', 'help', 'end']);
    expect(steps.find((s) => s.id === 'pos')).toMatchObject({ locked: true, target: 'nav-pos', inMore: false });
    expect(steps.find((s) => s.id === 'dashboard')?.locked).toBe(false);
  });

  it('en el celular señala el botón "Más" para lo que no está en la barra inferior', () => {
    const steps = buildTourSteps([item('dashboard'), item('accounting')], { mobile: true, mobilePrimaryIds: ['dashboard'] });
    expect(steps.find((s) => s.id === 'dashboard')?.target).toBe('nav-dashboard');
    expect(steps.find((s) => s.id === 'accounting')).toMatchObject({ target: 'nav-more', inMore: true });
  });

  it('saluda por el nombre', () => {
    expect(buildTourSteps([], { mobile: false, mobilePrimaryIds: [], firstName: 'Rosa' })[0]!.title).toContain('Rosa');
  });

  it('tiene texto para cada opción del menú del comercio', () => {
    const missing = navItems.filter((n) => !['profile', 'platform', 'help'].includes(n.id) && !TOUR_TEXTS[n.id]).map((n) => n.id);
    expect(missing).toEqual([]);
  });

  it('ubica la tarjeta a la derecha de la barra lateral, y encima de la barra inferior del celular', () => {
    const card = { width: 340, height: 200 };
    expect(placeCard({ top: 200, left: 10, width: 230, height: 36 }, { width: 1280, height: 800 }, card).placement).toBe('right');
    const mobile = placeCard({ top: 748, left: 0, width: 75, height: 64 }, { width: 375, height: 812 }, card);
    expect(mobile.placement).toBe('above');
    expect(mobile.left).toBeGreaterThanOrEqual(12);
    expect(mobile.left + card.width).toBeLessThanOrEqual(375 - 12 + 0.5);
    expect(placeCard(null, { width: 375, height: 812 }, card).placement).toBe('center');
    expect(placeCard({ top: 10, left: 300, width: 36, height: 36 }, { width: 375, height: 812 }, card).placement).toBe('below');
  });
});

describe('buscador de ayuda', () => {
  const g = (slug: string, title: string, keywords: string[], faq = 'x'): Guide => ({
    slug, module: 'Empezar', title, summary: '', icon: Package, keywords, sections: [{ title: 'Paso', text: `texto de ${slug}` }], faqs: [{ q: faq, a: 'respuesta' }], links: [],
  });
  const list = [g('a', 'Productos', ['excel', 'catálogo']), g('b', 'Facturación electrónica', ['dian'], '¿Qué es el CUFE?'), g('c', 'Tienda', ['diseño'])];

  it('ignora tildes y mayúsculas', () => {
    expect(normalize('Facturación ELECTRÓNICA')).toBe('facturacion electronica');
    expect(searchGuides(list, 'facturacion').map((x) => x.slug)).toEqual(['b']);
    expect(searchGuides(list, 'CATALOGO').map((x) => x.slug)).toEqual(['a']);
  });

  it('exige todas las palabras y prioriza el título', () => {
    expect(searchGuides(list, 'excel dian')).toEqual([]);
    expect(searchGuides(list, '').length).toBe(3);
    expect(searchGuides(list, 'texto').map((x) => x.slug)).toEqual(['a', 'b', 'c']);
  });

  it('encuentra preguntas frecuentes', () => {
    expect(searchFaqs(list, 'cufe').map((x) => x.guide.slug)).toEqual(['b']);
  });

  it('elige la guía de la pantalla actual por el prefijo más largo', () => {
    const paths: Guide[] = [{ ...list[0]!, paths: ['/productos'] }, { ...list[1]!, paths: ['/productos/importar'] }, { ...list[2]!, paths: ['/'], icon: Store }];
    expect(guideForPath(paths, '/productos/importar')?.slug).toBe('b');
    expect(guideForPath(paths, '/productos/123')?.slug).toBe('a');
    expect(guideForPath(paths, '/')?.slug).toBe('c');
    expect(guideForPath(paths, '/productoss')).toBeNull();
  });
});

describe('guías del centro de ayuda', () => {
  const routeNames = new Set<string>();
  const collect = (rs: RouteRecordRaw[]) =>
    rs.forEach((r) => {
      if (r.name) routeNames.add(String(r.name));
      if (r.children) collect(r.children);
    });
  collect(modules.flatMap((m) => m.routes));

  it('cubren todos los temas pedidos', () => {
    const slugs = GUIDES.map((x) => x.slug);
    for (const s of ['primeros-pasos', 'tienda', 'productos', 'pedidos', 'whatsapp', 'punto-de-venta', 'inventario', 'facturacion', 'contabilidad', 'compras', 'impuestos', 'campanas', 'usuarios'])
      expect(slugs).toContain(s);
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it('cada guía está en un módulo y ninguna pantalla tiene dos guías para el botón "?"', () => {
    expect(GUIDES.filter((x) => !HELP_MODULES.includes(x.module)).map((x) => x.slug)).toEqual([]);
    const paths = GUIDES.flatMap((x) => x.paths ?? []);
    expect(paths.filter((p, i) => paths.indexOf(p) !== i)).toEqual([]);
    // Cada módulo del panel (menú) tiene guías.
    for (const m of HELP_MODULES.filter((x) => x !== 'Plataforma')) expect(GUIDES.some((x) => x.module === m), m).toBe(true);
  });

  it('el mapa liviano del botón "?" coincide con los paths de las guías', () => {
    const fromGuides = GUIDES.flatMap((x) => (x.paths ?? []).map((p) => `${p} ${x.slug}`)).sort();
    expect(HELP_PATHS.map(([p, s]) => `${p} ${s}`).sort()).toEqual(fromGuides);
  });

  it('cada enlace "Ir a…" lleva a una pantalla que existe', () => {
    const broken = GUIDES.flatMap((x) => x.links.filter((l) => !routeNames.has(l.route)).map((l) => `${x.slug} → ${l.route}`));
    expect(broken).toEqual([]);
  });

  it('cada guía tiene pasos, al menos un ejemplo en pesos y preguntas frecuentes', () => {
    for (const x of GUIDES) {
      expect(x.sections.length, x.slug).toBeGreaterThan(0);
      expect(x.faqs.length, x.slug).toBeGreaterThan(0);
      expect(x.links.length, x.slug).toBeGreaterThan(0);
    }
    expect(GUIDES.filter((x) => x.sections.some((s) => /\$\s?\d/.test(s.example ?? ''))).length).toBeGreaterThanOrEqual(8);
  });

  it('el botón de ayuda abre la guía de la pantalla actual', () => {
    expect(helpTargetFor('/productos/importar')).toEqual({ name: 'help-guide', params: { slug: 'importar-productos-excel' } });
    expect(helpTargetFor('/punto-de-venta')).toEqual({ name: 'help-guide', params: { slug: 'punto-de-venta' } });
    expect(helpTargetFor('/ayuda')).toEqual({ name: 'help' });
    expect(helpTargetFor('/perfil')).toEqual({ name: 'help-guide', params: { slug: 'mi-perfil' } });
    expect(helpTargetFor('/pedidos/cotizaciones/nueva')).toEqual({ name: 'help-guide', params: { slug: 'cotizacion-crear' } });
    expect(helpTargetFor('/pedidos/123')).toEqual({ name: 'help-guide', params: { slug: 'pedidos' } });
    expect(helpTargetFor('/chat/metricas')).toEqual({ name: 'help-guide', params: { slug: 'chat-metricas' } });
    expect(helpTargetFor('/clientes/abc')).toEqual({ name: 'help-guide', params: { slug: 'clientes' } });
    expect(helpTargetFor('/ia')).toEqual({ name: 'help-guide', params: { slug: 'ia' } });
    expect(helpTargetFor('/reportes')).toEqual({ name: 'help-guide', params: { slug: 'reportes' } });
    expect(helpTargetFor('/plataforma')).toEqual({ name: 'help-guide', params: { slug: 'plataforma-administrar-comercios' } });
  });
});
