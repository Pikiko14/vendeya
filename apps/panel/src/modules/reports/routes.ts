import type { Role } from '@vendeya/shared';
import { BarChart3 } from 'lucide-vue-next';
import type { PanelModule } from '../types';

const roles: Role[] = ['OWNER', 'ADMIN', 'ACCOUNTANT', 'READONLY', 'SELLER'];

export const reportsModule: PanelModule = {
  name: 'reports',
  routes: [{ path: '/reportes', name: 'reports', component: () => import('./ReportsPage.vue'), meta: { roles, title: 'Reportes' } }],
  nav: [{ id: 'reports', label: 'Reportes', to: { name: 'reports' }, icon: BarChart3, order: 58, roles, shortcut: 'e', keywords: ['ventas', 'margen', 'valorizacion', 'embudo'] }],
};
