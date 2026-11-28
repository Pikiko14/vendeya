import type { Role } from '@vendeya/shared';
import { AlertTriangle, Boxes, PackagePlus, SlidersHorizontal } from 'lucide-vue-next';
import type { PanelModule } from '../types';

const viewers: Role[] = ['OWNER', 'ADMIN', 'WAREHOUSE', 'SELLER', 'READONLY'];
const editors: Role[] = ['OWNER', 'ADMIN', 'WAREHOUSE'];
const meta = (title: string, roles = viewers) => ({ roles, title });

export const inventoryModule: PanelModule = {
  name: 'inventory',
  routes: [
    {
      path: '/inventario',
      component: () => import('./InventoryLayout.vue'),
      meta: { roles: viewers },
      children: [
        { path: '', name: 'inventory', component: () => import('./StockPage.vue'), meta: meta('Existencias') },
        { path: 'kardex', name: 'inventory-movements', component: () => import('./MovementsPage.vue'), meta: meta('Kardex') },
        { path: 'entradas', name: 'inventory-entries', component: () => import('./EntriesPage.vue'), meta: meta('Entradas') },
        { path: 'ajustes', name: 'inventory-adjustments', component: () => import('./AdjustmentsPage.vue'), meta: meta('Ajustes de inventario') },
        { path: 'traslados', name: 'inventory-transfers', component: () => import('./TransfersPage.vue'), meta: meta('Traslados') },
        { path: 'conteos', name: 'inventory-counts', component: () => import('./CountsPage.vue'), meta: meta('Conteos') },
        { path: 'conteos/:id', name: 'inventory-count', component: () => import('./CountDetailPage.vue'), meta: meta('Conteo') },
        { path: 'alertas', name: 'inventory-alerts', component: () => import('./AlertsPage.vue'), meta: meta('Alertas de inventario') },
        { path: 'proveedores', name: 'inventory-suppliers', component: () => import('./SuppliersPage.vue'), meta: meta('Proveedores') },
      ],
    },
  ],
  nav: [{ id: 'inventory', label: 'Inventario', to: { name: 'inventory' }, icon: Boxes, order: 40, roles: viewers, mobile: true, shortcut: 'n', keywords: ['stock', 'kardex', 'bodega'] }],
  commands: [
    { id: 'inv-entry', label: 'Registrar entrada de mercancía', icon: PackagePlus, roles: editors, keywords: ['compra', 'proveedor'], to: { name: 'inventory-entries' } },
    { id: 'inv-adjust', label: 'Ajustes de inventario', icon: SlidersHorizontal, roles: viewers, keywords: ['merma', 'aprobar'], to: { name: 'inventory-adjustments' } },
    { id: 'inv-alerts', label: 'Alertas de stock bajo', icon: AlertTriangle, roles: viewers, keywords: ['reposicion', 'agotados', 'vencimientos'], to: { name: 'inventory-alerts' } },
  ],
};
