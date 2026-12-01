import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router';
import { useAuthStore } from '@/stores/auth';

const SELL = ['OWNER', 'ADMIN', 'SELLER'] as const;
const WH = ['OWNER', 'ADMIN', 'WAREHOUSE'] as const;
const POS = ['OWNER', 'ADMIN', 'SELLER', 'CASHIER'] as const;

const routes: RouteRecordRaw[] = [
  { path: '/login', name: 'login', component: () => import('@/pages/LoginPage.vue'), meta: { public: true, hideNav: true, title: 'Ingresar' } },
  { path: '/', name: 'home', component: () => import('@/pages/HomePage.vue'), meta: { title: 'Inicio' } },
  { path: '/ruta', name: 'route', component: () => import('@/pages/seller/RoutePage.vue'), meta: { roles: [...SELL], title: 'Mi ruta' } },
  { path: '/clientes/nuevo', name: 'customer-new', component: () => import('@/pages/seller/NewCustomerPage.vue'), meta: { roles: [...SELL], title: 'Nuevo cliente' } },
  { path: '/clientes/:id', name: 'customer', component: () => import('@/pages/seller/CustomerPage.vue'), meta: { roles: [...SELL], title: 'Cliente' } },
  { path: '/pedido/:customerId', name: 'order', component: () => import('@/pages/seller/OrderPage.vue'), meta: { roles: [...SELL], title: 'Pedido', hideNav: true } },
  { path: '/cola', name: 'queue', component: () => import('@/pages/seller/QueuePage.vue'), meta: { title: 'Sincronización' } },
  { path: '/bodega', name: 'warehouse', component: () => import('@/pages/warehouse/WarehousePage.vue'), meta: { roles: [...WH], title: 'Bodega' } },
  { path: '/bodega/escanear', name: 'scan', component: () => import('@/pages/warehouse/ScanPage.vue'), meta: { roles: [...WH], title: 'Escanear' } },
  { path: '/bodega/conteos', name: 'counts', component: () => import('@/pages/warehouse/CountsPage.vue'), meta: { roles: [...WH], title: 'Conteos' } },
  { path: '/bodega/conteos/:id', name: 'count', component: () => import('@/pages/warehouse/CountPage.vue'), meta: { roles: [...WH], title: 'Conteo' } },
  { path: '/bodega/traslados', name: 'transfers', component: () => import('@/pages/warehouse/TransfersPage.vue'), meta: { roles: [...WH], title: 'Traslados' } },
  { path: '/bodega/alertas', name: 'alerts', component: () => import('@/pages/warehouse/AlertsPage.vue'), meta: { roles: [...WH], title: 'Stock bajo' } },
  {
    path: '/pos',
    component: () => import('@/pages/pos/PosLayout.vue'),
    meta: { roles: [...POS], title: 'Punto de venta', hideNav: true, fullscreen: true },
    children: [
      { path: '', name: 'pos', component: () => import('@/pages/pos/PosSalePage.vue'), meta: { roles: [...POS], title: 'Punto de venta', hideNav: true, fullscreen: true } },
      { path: 'caja', name: 'pos-cash', component: () => import('@/pages/pos/PosCashPage.vue'), meta: { roles: [...POS], title: 'Caja', hideNav: true, fullscreen: true } },
      { path: 'ventas', name: 'pos-sales', component: () => import('@/pages/pos/PosSalesPage.vue'), meta: { roles: [...POS], title: 'Ventas del turno', hideNav: true, fullscreen: true } },
    ],
  },
  { path: '/ajustes', name: 'settings', component: () => import('@/pages/SettingsPage.vue'), meta: { title: 'Ajustes' } },
  { path: '/:pathMatch(.*)*', redirect: '/' },
];

// La app vive bajo /ops/ (import.meta.env.BASE_URL), igual que el scope del service worker.
export const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes,
  scrollBehavior: (_to, _from, saved) => saved ?? { top: 0 },
});

router.beforeEach(async (to) => {
  const auth = useAuthStore();
  await auth.bootstrap();
  if (to.meta.public) return auth.canUseApp && to.name === 'login' ? { name: 'home' } : true;
  if (!auth.canUseApp) return { name: 'login', query: to.fullPath !== '/' ? { redirect: to.fullPath } : {} };
  if (to.meta.roles && (!auth.role || !to.meta.roles.includes(auth.role))) return { name: 'home' };
  return true;
});

router.afterEach((to) => {
  document.title = to.meta.title ? `${to.meta.title} · VendeYa Ops` : 'VendeYa Ops';
});
