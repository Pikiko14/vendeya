import { FilePlus2, FileText, ReceiptText } from 'lucide-vue-next';
import type { PanelModule } from '../types';
import { EINVOICE_EMITTERS, EINVOICE_VIEWERS } from './api';

const meta = (title: string, roles = EINVOICE_VIEWERS) => ({ roles, title });

/** Facturación electrónica DIAN (Pro y Distribuidor): pedido → factura en un clic. */
export const einvoicingModule: PanelModule = {
  name: 'einvoicing',
  routes: [
    {
      path: '/facturacion',
      component: () => import('./EInvoicingLayout.vue'),
      meta: { roles: EINVOICE_VIEWERS },
      children: [
        { path: '', name: 'einvoicing', component: () => import('./pages/InvoicesPage.vue'), meta: meta('Facturas electrónicas') },
        { path: 'facturas/:id', name: 'einvoice', component: () => import('./pages/InvoiceDetailPage.vue'), meta: meta('Factura electrónica') },
        // Alias que usa el API en los enlaces de Impuestos.
        { path: 'documentos/:id', redirect: (to) => ({ name: 'einvoice', params: { id: to.params.id } }) },
        { path: 'emitir', name: 'einvoice-new', component: () => import('./pages/EmitPage.vue'), meta: meta('Emitir factura', EINVOICE_EMITTERS) },
        { path: 'reportes', name: 'einvoicing-reports', component: () => import('./pages/EInvoicingReportsPage.vue'), meta: meta('Reportes de facturación') },
        { path: 'resoluciones', name: 'einvoicing-resolutions', component: () => import('./pages/ResolutionsPage.vue'), meta: meta('Resoluciones de numeración') },
        { path: 'habilitacion', name: 'einvoicing-enablement', component: () => import('./pages/EnablementPage.vue'), meta: meta('Habilitación DIAN') },
        { path: 'configuracion', name: 'einvoicing-settings', component: () => import('./pages/FiscalSettingsPage.vue'), meta: meta('Configuración de facturación') },
      ],
    },
  ],
  nav: [
    {
      id: 'einvoicing',
      label: 'Facturación',
      to: { name: 'einvoicing' },
      icon: ReceiptText,
      order: 56,
      roles: EINVOICE_VIEWERS,
      feature: 'eInvoicing',
      shortcut: 'f',
      keywords: ['factura electronica', 'dian', 'cufe', 'nota credito', 'nota debito', 'resolucion', 'contador'],
    },
  ],
  commands: [
    { id: 'einvoice-new', label: 'Emitir factura electrónica', icon: FilePlus2, roles: EINVOICE_EMITTERS, keywords: ['facturar', 'dian', 'factura manual'], to: { name: 'einvoice-new' } },
    { id: 'einvoice-resolutions', label: 'Resoluciones de numeración DIAN', icon: FileText, roles: EINVOICE_VIEWERS, keywords: ['rango', 'prefijo', 'clave tecnica'], to: { name: 'einvoicing-resolutions' } },
  ],
};
