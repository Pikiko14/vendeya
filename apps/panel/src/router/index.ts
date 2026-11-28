import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router';
import { modules } from '@/modules';
import { useAuthStore } from '@/stores/auth';
import { resolveGuard } from './guards';

const systemRoutes: RouteRecordRaw[] = [
  {
    path: '/sin-acceso',
    name: 'forbidden',
    component: () => import('@/pages/ForbiddenPage.vue'),
    meta: { title: 'Sin acceso', allowDuringOnboarding: true },
  },
  {
    path: '/sin-comercio',
    name: 'no-merchant',
    component: () => import('@/pages/NoMerchantPage.vue'),
    meta: { title: 'Sin comercio', layout: 'bare', allowDuringOnboarding: true },
  },
  {
    path: '/:pathMatch(.*)*',
    name: 'not-found',
    component: () => import('@/pages/NotFoundPage.vue'),
    meta: { title: 'Página no encontrada', public: true, layout: 'bare' },
  },
];

export const routes: RouteRecordRaw[] = [...modules.flatMap((m) => m.routes), ...systemRoutes];

export const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes,
  scrollBehavior(to, _from, saved) {
    if (saved) return saved;
    if (to.hash) return { el: to.hash, behavior: 'smooth' };
    return { top: 0 };
  },
});

router.beforeEach(async (to) => {
  const auth = useAuthStore();
  await auth.bootstrap();
  return resolveGuard(to, {
    isAuthenticated: auth.isAuthenticated,
    onboardingPending: auth.onboardingPending,
    hasMerchant: !!auth.currentMerchantId,
    isPlatformAdmin: !!auth.user?.isPlatformAdmin,
    hasRole: auth.hasRole,
  });
});

router.afterEach((to) => {
  document.title = to.meta.title ? `${to.meta.title} · VendeYa` : 'VendeYa · Panel';
});

// Si se publica una versión nueva y un chunk ya no existe, recarga la página una vez.
router.onError((err, to) => {
  if (/Failed to fetch dynamically imported module|Importing a module script failed/.test(String(err?.message))) {
    window.location.assign(to.fullPath);
  }
});
