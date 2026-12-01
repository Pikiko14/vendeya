import { ROLES } from '@vendeya/shared';
import { Home } from 'lucide-vue-next';
import type { PanelModule } from '../types';

/** El cajero no ve el resumen (va directo al punto de venta, ver guards.ts). */
const roles = ROLES.filter((r) => r !== 'CASHIER');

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
  nav: [{ id: 'dashboard', label: 'Inicio', to: { name: 'dashboard' }, icon: Home, order: 0, roles, mobile: true, shortcut: 'i', keywords: ['dashboard', 'resumen'] }],
};
