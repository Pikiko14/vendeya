import type { PanelModule } from '../types';

/** Facturación: la página del plan vive en Configuración › Plan; aquí solo el retorno de la pasarela. */
export const billingModule: PanelModule = {
  name: 'billing',
  routes: [
    {
      path: '/plan/pago-simulado',
      name: 'billing-simulated',
      component: () => import('./SimulatedPaymentPage.vue'),
      meta: { layout: 'bare', roles: ['OWNER'], allowDuringOnboarding: true, title: 'Pago' },
    },
    {
      path: '/plan/resultado',
      name: 'billing-result',
      component: () => import('./PaymentResultPage.vue'),
      meta: { layout: 'bare', roles: ['OWNER'], allowDuringOnboarding: true, title: 'Resultado del pago' },
    },
  ],
};
