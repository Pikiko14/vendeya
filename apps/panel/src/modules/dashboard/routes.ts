import { Home } from 'lucide-vue-next';
import type { PanelModule } from '../types';

export const dashboardModule: PanelModule = {
  name: 'dashboard',
  routes: [
    {
      path: '/',
      name: 'dashboard',
      component: () => import('./DashboardPage.vue'),
      meta: { title: 'Inicio' },
    },
  ],
  nav: [{ id: 'dashboard', label: 'Inicio', to: { name: 'dashboard' }, icon: Home, order: 0, mobile: true, shortcut: 'i', keywords: ['dashboard', 'resumen'] }],
};
