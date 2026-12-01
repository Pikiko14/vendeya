import { BarChart3, Calculator, Monitor, Store } from 'lucide-vue-next';
import type { PanelModule } from '../types';
import { openPosApp, POS_MANAGERS, POS_ROLES, POS_SELLERS, POS_VIEWERS } from './api';

const meta = (title: string, roles = POS_ROLES) => ({ roles, title });

/** Punto de venta (Pro y Distribuidor): cajas, turnos/arqueos y reportes. La venta ocurre en /ops/pos. */
export const posModule: PanelModule = {
  name: 'pos',
  routes: [
    {
      path: '/punto-de-venta',
      component: () => import('./PosLayout.vue'),
      meta: { roles: POS_ROLES },
      children: [
        { path: '', name: 'pos', component: () => import('./pages/PosHomePage.vue'), meta: meta('Punto de venta') },
        { path: 'cajas', name: 'pos-registers', component: () => import('./pages/RegistersPage.vue'), meta: meta('Cajas', POS_VIEWERS) },
        { path: 'turnos', name: 'pos-sessions', component: () => import('./pages/SessionsPage.vue'), meta: meta('Turnos y arqueos', POS_VIEWERS) },
        { path: 'reportes', name: 'pos-reports', component: () => import('./pages/PosReportsPage.vue'), meta: meta('Reportes POS', POS_VIEWERS) },
        { path: 'configuracion', name: 'pos-settings', component: () => import('./pages/PosSettingsPage.vue'), meta: meta('Configuración del POS', POS_MANAGERS) },
      ],
    },
  ],
  nav: [
    {
      id: 'pos',
      label: 'Punto de venta',
      to: { name: 'pos' },
      icon: Store,
      order: 12,
      roles: POS_ROLES,
      feature: 'pos',
      keywords: ['pos', 'caja', 'mostrador', 'cajero', 'arqueo', 'turno', 'tirilla', 'informe z'],
    },
  ],
  commands: [
    { id: 'pos-open', label: 'Abrir punto de venta', icon: Monitor, roles: POS_SELLERS, keywords: ['pos', 'caja', 'vender'], run: openPosApp },
    { id: 'pos-sessions', label: 'Turnos y arqueos de caja', icon: Calculator, roles: POS_VIEWERS, keywords: ['cierre de caja', 'faltante', 'sobrante'], to: { name: 'pos-sessions' } },
    { id: 'pos-reports', label: 'Reportes del punto de venta', icon: BarChart3, roles: POS_VIEWERS, keywords: ['ventas por cajero', 'ventas por hora'], to: { name: 'pos-reports' } },
  ],
};
