import { BadgePercent, Building2, CalendarClock, FileCheck2, ShoppingBag, UtensilsCrossed, Wallet } from 'lucide-vue-next';
import type { PanelModule } from '../types';
import { TAX_VIEWERS } from './api';

const meta = (title: string) => ({ roles: TAX_VIEWERS, title });

/**
 * Impuestos (contabilidad fase 3, Pro y Distribuidor). Las rutas `/impuestos/...` son las que el API manda en sus
 * enlaces (`link`) y en los pendientes del inicio contable (`/impuestos`). Escriben OWNER, ADMIN y ACCOUNTANT: las
 * acciones de escritura son diálogos dentro de cada página (solo lectura no las ve).
 * Parte B: ICA y ReteICA por municipio (`/impuestos/ica/:cityCode/:period`), impuesto al consumo y bolsas
 * (`/impuestos/consumo/:period`, `/impuestos/bolsas/:period`) y Régimen SIMPLE (`/impuestos/simple/:period`).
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
        { path: 'configuracion', name: 'taxes-profile', component: () => import('./pages/TaxProfilePage.vue'), meta: meta('Configuración de impuestos') },
        { path: 'iva/:period?', name: 'taxes-iva', component: () => import('./pages/IvaPage.vue'), meta: meta('IVA del periodo') },
        { path: 'retenciones/:period?', name: 'taxes-withholding', component: () => import('./pages/WithholdingPage.vue'), meta: meta('Retención en la fuente') },
        { path: 'certificados', name: 'taxes-certificates', component: () => import('./pages/CertificatesPage.vue'), meta: meta('Certificados de retención') },
        { path: 'retenciones-sufridas', name: 'taxes-suffered', component: () => import('./pages/SufferedPage.vue'), meta: meta('Retenciones que te practicaron') },
        { path: 'calendario', name: 'taxes-calendar', component: () => import('./pages/CalendarPage.vue'), meta: meta('Calendario tributario') },
        { path: 'ica/:cityCode(\\d{5})?/:period?', name: 'taxes-ica', component: () => import('./pages/IcaPage.vue'), meta: meta('ICA por ciudad') },
        { path: 'reteica/:cityCode(\\d{5})?/:period?', name: 'taxes-reteica', component: () => import('./pages/ReteIcaPage.vue'), meta: meta('ReteICA practicada') },
        { path: 'consumo/:period?', name: 'taxes-inc', component: () => import('./pages/IncPage.vue'), meta: meta('Impuesto al consumo') },
        { path: 'bolsas/:period?', name: 'taxes-bags', component: () => import('./pages/BagsPage.vue'), meta: meta('Bolsas plásticas') },
        { path: 'simple/:period?', name: 'taxes-simple', component: () => import('./pages/SimplePage.vue'), meta: meta('Régimen SIMPLE') },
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
      keywords: [
        'impuestos', 'iva', 'dian', 'declaración', 'formulario 300', 'formulario 350', 'retención en la fuente', 'reteiva', 'certificados', 'calendario tributario', 'muisca',
        'ica', 'industria y comercio', 'reteica', 'impuesto al consumo', 'formulario 310', 'bolsas plásticas', 'régimen simple', 'formulario 2593', 'formulario 260',
      ],
    },
  ],
  commands: [
    { id: 'taxes-calendar', label: 'Calendario tributario', icon: CalendarClock, roles: TAX_VIEWERS, keywords: ['vencimientos', 'dian', 'fechas'], to: { name: 'taxes-calendar' } },
    { id: 'taxes-certificates', label: 'Certificados de retención', icon: FileCheck2, roles: TAX_VIEWERS, keywords: ['proveedores', 'retefuente', 'reteiva'], to: { name: 'taxes-certificates' } },
    { id: 'taxes-ica', label: 'ICA por ciudad', icon: Building2, roles: TAX_VIEWERS, keywords: ['industria y comercio', 'municipio', 'avisos y tableros', 'bomberil'], to: { name: 'taxes-ica' } },
    { id: 'taxes-inc', label: 'Impuesto al consumo', icon: UtensilsCrossed, roles: TAX_VIEWERS, keywords: ['inc', 'restaurante', 'formulario 310'], to: { name: 'taxes-inc' } },
    { id: 'taxes-bags', label: 'Bolsas plásticas', icon: ShoppingBag, roles: TAX_VIEWERS, keywords: ['bolsas', 'impuesto a las bolsas'], to: { name: 'taxes-bags' } },
    { id: 'taxes-simple', label: 'Régimen SIMPLE', icon: Wallet, roles: TAX_VIEWERS, keywords: ['simple', 'anticipo', '2593', '260'], to: { name: 'taxes-simple' } },
  ],
};
