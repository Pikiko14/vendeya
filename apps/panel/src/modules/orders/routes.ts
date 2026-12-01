import type { Role } from '@vendeya/shared';
import { Plus, Receipt, Users } from 'lucide-vue-next';
import type { PanelModule } from '../types';

const viewers: Role[] = ['OWNER', 'ADMIN', 'SELLER', 'CHAT_AGENT', 'WAREHOUSE', 'ACCOUNTANT', 'READONLY'];
const sellers: Role[] = ['OWNER', 'ADMIN', 'SELLER', 'CHAT_AGENT'];
const customerViewers: Role[] = ['OWNER', 'ADMIN', 'SELLER', 'CHAT_AGENT', 'ACCOUNTANT', 'READONLY'];

/** Pedidos y clientes (fase 5). */
export const ordersModule: PanelModule = {
  name: 'orders',
  routes: [
    { path: '/pedidos', name: 'orders', component: () => import('./OrdersPage.vue'), meta: { roles: viewers, title: 'Pedidos' } },
    { path: '/pedidos/nuevo', name: 'order-new', component: () => import('./NewOrderPage.vue'), meta: { roles: sellers, title: 'Nuevo pedido' } },
    { path: '/pedidos/:id', name: 'order', component: () => import('./OrderDetailPage.vue'), meta: { roles: viewers, title: 'Pedido' } },
    { path: '/clientes', name: 'customers', component: () => import('../customers/CustomersPage.vue'), meta: { roles: customerViewers, title: 'Clientes' } },
    { path: '/clientes/:id', name: 'customer', component: () => import('../customers/CustomerDetailPage.vue'), meta: { roles: customerViewers, title: 'Cliente' } },
  ],
  nav: [
    { id: 'orders', label: 'Pedidos', to: { name: 'orders' }, icon: Receipt, order: 10, roles: viewers, mobile: true, shortcut: 'o', keywords: ['ventas', 'domicilios'] },
    { id: 'customers', label: 'Clientes', to: { name: 'customers' }, icon: Users, order: 25, roles: customerViewers, shortcut: 'u', keywords: ['consentimientos', 'ley 1581'] },
  ],
  commands: [{ id: 'order-new', label: 'Crear pedido', icon: Plus, roles: sellers, keywords: ['venta', 'mostrador', 'nuevo pedido'], to: { name: 'order-new' } }],
};
