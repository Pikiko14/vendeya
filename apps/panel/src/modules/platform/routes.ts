import { ShieldCheck } from 'lucide-vue-next';
import type { PanelModule } from '../types';

const meta = (title: string) => ({ platformAdmin: true, layout: 'bare' as const, allowDuringOnboarding: true, title });

/** Panel de plataforma (superadministrador). No requiere comercio. */
export const platformModule: PanelModule = {
  name: 'platform',
  routes: [
    {
      path: '/plataforma',
      component: () => import('./PlatformLayout.vue'),
      meta: meta('Plataforma'),
      children: [
        { path: '', name: 'platform', component: () => import('./PlatformMetricsPage.vue'), meta: meta('Plataforma') },
        { path: 'comercios', name: 'platform-merchants', component: () => import('./PlatformMerchantsPage.vue'), meta: meta('Comercios') },
        { path: 'planes', name: 'platform-plans', component: () => import('./PlatformPlansPage.vue'), meta: meta('Planes') },
        { path: 'configuracion', name: 'platform-settings', component: () => import('./PlatformSettingsPage.vue'), meta: meta('Configuración de plataforma') },
        { path: 'alertas', name: 'platform-alerts', component: () => import('./PlatformAlertsPage.vue'), meta: meta('Alertas') },
        { path: 'costos', name: 'platform-costs', component: () => import('./PlatformCostsPage.vue'), meta: meta('Costos') },
      ],
    },
  ],
  nav: [{ id: 'platform', label: 'Plataforma', to: { name: 'platform' }, icon: ShieldCheck, order: 990, group: 'admin', platformAdmin: true, keywords: ['superadmin', 'comercios', 'mrr'] }],
};
