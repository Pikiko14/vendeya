import { BookOpenCheck, FilePlus2, Landmark, ListTree, Scale } from 'lucide-vue-next';
import type { PanelModule } from '../types';
import type { LocationQuery } from 'vue-router';
import { ACC_EDITORS, ACC_VIEWERS } from './api';

const meta = (title: string, roles = ACC_VIEWERS) => ({ roles, title });

/** `/contabilidad/informes?vista=mayor&cuenta=1105` → `/contabilidad/reportes?tab=ledger&cuenta=1105`. */
export function reportQueryAlias(q: LocationQuery): LocationQuery {
  const tabs: Record<string, string> = { mayor: 'ledger', diario: 'journal', balance: 'trial-balance', tercero: 'third-party', exportar: 'export' };
  const { vista, ...rest } = q;
  return { ...rest, ...(typeof vista === 'string' && tabs[vista] ? { tab: tabs[vista] } : {}) };
}

/** Contabilidad (Pro y Distribuidor): todo automático por defecto; lo técnico va en "Avanzado". */
export const accountingModule: PanelModule = {
  name: 'accounting',
  routes: [
    {
      path: '/contabilidad',
      component: () => import('./AccountingLayout.vue'),
      meta: { roles: ACC_VIEWERS },
      children: [
        { path: '', name: 'accounting', component: () => import('./pages/AccountingHomePage.vue'), meta: meta('Contabilidad') },
        { path: 'movimientos', name: 'accounting-vouchers', component: () => import('./pages/VouchersPage.vue'), meta: meta('Movimientos contables') },
        { path: 'movimientos/nuevo', name: 'accounting-voucher-new', component: () => import('./pages/VoucherEditorPage.vue'), meta: meta('Movimiento manual', ACC_EDITORS) },
        { path: 'movimientos/:id', name: 'accounting-voucher', component: () => import('./pages/VoucherDetailPage.vue'), meta: meta('Movimiento contable') },
        { path: 'movimientos/:id/editar', name: 'accounting-voucher-edit', component: () => import('./pages/VoucherEditorPage.vue'), meta: meta('Editar borrador', ACC_EDITORS) },
        { path: 'pendientes', name: 'accounting-pending', component: () => import('./pages/PendingPage.vue'), meta: meta('Pendientes por contabilizar') },
        { path: 'reportes', name: 'accounting-reports', component: () => import('./pages/ReportsPage.vue'), meta: meta('Reportes contables') },
        { path: 'terceros', name: 'accounting-third-parties', component: () => import('./pages/ThirdPartiesPage.vue'), meta: meta('Terceros') },
        { path: 'centros-de-costo', name: 'accounting-cost-centers', component: () => import('./pages/CostCentersPage.vue'), meta: meta('Centros de costo') },
        { path: 'plan-de-cuentas', name: 'accounting-accounts', component: () => import('./pages/AccountsPage.vue'), meta: meta('Plan de cuentas') },
        { path: 'periodos', name: 'accounting-periods', component: () => import('./pages/PeriodsPage.vue'), meta: meta('Cierres de mes') },
        { path: 'reglas', name: 'accounting-rules', component: () => import('./pages/RulesPage.vue'), meta: meta('Reglas de contabilización') },
        // Alias de las rutas que usa el API en las alertas del resumen.
        { path: 'configuracion', redirect: { name: 'accounting' } },
        { path: 'comprobantes', redirect: (to) => ({ name: 'accounting-vouchers', query: to.query }) },
        { path: 'comprobantes/:id', redirect: (to) => ({ name: 'accounting-voucher', params: { id: to.params.id } }) },
        { path: 'informes', redirect: (to) => ({ name: 'accounting-reports', query: reportQueryAlias(to.query) }) },
      ],
    },
  ],
  nav: [
    {
      id: 'accounting',
      label: 'Contabilidad',
      to: { name: 'accounting' },
      icon: Landmark,
      order: 57,
      roles: ACC_VIEWERS,
      feature: 'accounting',
      keywords: ['contabilidad', 'contador', 'puc', 'comprobantes', 'asientos', 'balance', 'libro diario', 'mayor', 'terceros', 'ganancia'],
    },
  ],
  commands: [
    { id: 'accounting-voucher-new', label: 'Nuevo movimiento contable manual', icon: FilePlus2, roles: ACC_EDITORS, keywords: ['asiento', 'comprobante', 'ajuste', 'nota contable'], to: { name: 'accounting-voucher-new' } },
    { id: 'accounting-trial-balance', label: 'Balance de prueba', icon: Scale, roles: ACC_VIEWERS, keywords: ['reportes contables', 'libro diario', 'mayor', 'excel'], to: { name: 'accounting-reports' } },
    { id: 'accounting-accounts', label: 'Plan de cuentas (PUC)', icon: ListTree, roles: ACC_VIEWERS, keywords: ['puc', 'cuentas', 'auxiliar'], to: { name: 'accounting-accounts' } },
    { id: 'accounting-pending', label: 'Pendientes por contabilizar', icon: BookOpenCheck, roles: ACC_VIEWERS, keywords: ['reintentar', 'contabilizar'], to: { name: 'accounting-pending' } },
  ],
};
