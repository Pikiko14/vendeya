import type { PanelModule } from '../types';

export const onboardingModule: PanelModule = {
  name: 'onboarding',
  routes: [
    {
      path: '/bienvenida',
      name: 'onboarding',
      component: () => import('./OnboardingPage.vue'),
      meta: { layout: 'bare', allowDuringOnboarding: true, roles: ['OWNER', 'ADMIN'], title: 'Configura tu tienda' },
    },
  ],
};
