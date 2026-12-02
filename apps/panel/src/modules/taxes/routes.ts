import { BadgePercent, CalendarClock, FileCheck2 } from 'lucide-vue-next';
import type { PanelModule } from '../types';
import { TAX_VIEWERS } from './api';

const meta = (title: string) => ({ roles: TAX_VIEWERS, title });

/**
 * Impuestos (contabilidad fase 3, Pro y Distribuidor). Las rutas `/impuestos/...` son las que el API manda en sus
 * enlaces (`link`) y en los pendientes del inicio contable (`/impuestos`). Escriben OWNER, ADMIN y ACCOUNTANT: las
 * acciones de escritura son diálogos dentro de cada página (solo lectura no las ve).
 */
export const taxesModule: PanelModule = {
  name: 'taxes',
  routes: [
    {
      path: '/impuestos',
      component: () => import('./TaxesLayout.vue'),
      meta: { roles: TAX_VIEWERS },
      children: [
        { path: '', name: 'taxes', component: () => import('./pages/TaxesHomePage.vue'), meta: meta('Impuestos') },
        { path: 'configuracion', name: 'taxes-profile', component: () => import('./pages/TaxProfilePage.vue'), meta: meta('Perfil tributario') },
        { path: 'iva/:period?', name: 'taxes-iva', component: () => import('./pages/IvaPage.vue'), meta: meta('IVA del periodo') },
        { path: 'retenciones/:period?', name: 'taxes-withholding', component: () => import('./pages/WithholdingPage.vue'), meta: meta('Retención en la fuente') },
        { path: 'certificados', name: 'taxes-certificates', component: () => import('./pages/CertificatesPage.vue'), meta: meta('Certificados de retención') },
        { path: 'retenciones-sufridas', name: 'taxes-suffered', component: () => import('./pages/SufferedPage.vue'), meta: meta('Retenciones que te practicaron') },
        { path: 'calendario', name: 'taxes-calendar', component: () => import('./pages/CalendarPage.vue'), meta: meta('Calendario tributario') },
      ],
    },
  ],
  nav: [
    {
      id: 'taxes',
      label: 'Impuestos',
      to: { name: 'taxes' },
      icon: BadgePercent,
      order: 57.2,
      roles: TAX_VIEWERS,
      feature: 'accounting',
      keywords: ['impuestos', 'iva', 'dian', 'declaración', 'formulario 300', 'formulario 350', 'retención en la fuente', 'reteiva', 'certificados', 'calendario tributario', 'muisca'],
    },
  ],
  commands: [
    { id: 'taxes-calendar', label: 'Calendario tributario', icon: CalendarClock, roles: TAX_VIEWERS, keywords: ['vencimientos', 'dian', 'fechas'], to: { name: 'taxes-calendar' } },
    { id: 'taxes-certificates', label: 'Certificados de retención', icon: FileCheck2, roles: TAX_VIEWERS, keywords: ['proveedores', 'retefuente', 'reteiva'], to: { name: 'taxes-certificates' } },
  ],
};
