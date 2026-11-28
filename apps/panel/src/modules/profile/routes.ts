import { UserRound } from 'lucide-vue-next';
import type { PanelModule } from '../types';

export const profileModule: PanelModule = {
  name: 'profile',
  routes: [
    {
      path: '/perfil',
      name: 'profile',
      component: () => import('./ProfilePage.vue'),
      meta: { title: 'Mi perfil', allowDuringOnboarding: true },
    },
  ],
  nav: [
    {
      id: 'profile',
      label: 'Mi perfil',
      to: { name: 'profile' },
      icon: UserRound,
      order: 1000,
      mobile: true,
      hideInSidebar: true,
      shortcut: 'p',
      keywords: ['contraseña', 'seguridad', 'mfa', 'dos pasos', 'sesiones', 'cuenta'],
    },
  ],
};
