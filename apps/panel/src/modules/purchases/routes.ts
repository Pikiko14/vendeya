import { FileUp, HandCoins, ShoppingCart, Wallet, WalletCards } from 'lucide-vue-next';
import type { PanelModule } from '../types';
import { PUR_ALL, PUR_INVOICE_VIEWERS, PUR_PETTY_CASH, PUR_RECEIVERS, PUR_VIEWERS, PUR_WRITERS } from './api';

const meta = (title: string, roles = PUR_VIEWERS) => ({ roles, title });

/** Compras y gastos (contabilidad fase 2, Pro y Distribuidor). Las rutas `/compras/...` las usa el API en sus enlaces. */
export const purchasesModule: PanelModule = {
  name: 'purchases',
  routes: [
    {
      path: '/compras',
      component: () => import('./PurchasesLayout.vue'),
      meta: { roles: PUR_ALL },
      children: [
        { path: '', name: 'purchases', component: () => import('./pages/PurchasesHomePage.vue'), meta: meta('Compras y gastos', PUR_ALL) },
        { path: 'nueva', name: 'purchase-new', component: () => import('./pages/PurchaseFormPage.vue'), meta: meta('Registrar compra', PUR_WRITERS) },
        { path: 'facturas', name: 'purchase-invoices', component: () => import('./pages/PurchasesListPage.vue'), meta: meta('Facturas de compra') },
        { path: 'notas-credito/:id', name: 'purchase-credit-note', component: () => import('./pages/CreditNoteRedirectPage.vue'), meta: meta('Nota crédito de proveedor') },
        { path: 'facturas/:id', name: 'purchase-invoice', component: () => import('./pages/PurchaseDetailPage.vue'), meta: meta('Compra', PUR_INVOICE_VIEWERS) },
        { path: 'por-recibir', name: 'purchases-receive', component: () => import('./pages/ReceiveGoodsPage.vue'), meta: meta('Mercancía por recibir', PUR_RECEIVERS) },
        { path: 'facturas-electronicas', name: 'purchases-received', component: () => import('./pages/ReceivedInvoicesPage.vue'), meta: meta('Facturas electrónicas recibidas') },
        { path: 'facturas-electronicas/:id', name: 'purchases-received-detail', component: () => import('./pages/ReceivedInvoiceDetailPage.vue'), meta: meta('Factura electrónica recibida') },
        { path: 'gastos', name: 'purchases-expenses', component: () => import('./pages/PurchasesListPage.vue'), props: { type: 'EXPENSE' }, meta: meta('Gastos') },
        { path: 'gastos/nuevo', name: 'expense-new', component: () => import('./pages/ExpenseFormPage.vue'), meta: meta('Registrar gasto', PUR_WRITERS) },
        { path: 'proveedores', name: 'purchases-suppliers', component: () => import('./pages/SuppliersPage.vue'), meta: meta('Proveedores') },
        { path: 'por-pagar', name: 'purchases-payables', component: () => import('./pages/PayablesPage.vue'), meta: meta('Por pagar') },
        { path: 'por-pagar/:thirdPartyId', name: 'purchases-supplier', component: () => import('./pages/SupplierDetailPage.vue'), meta: meta('Proveedor') },
        { path: 'caja-menor', name: 'purchases-petty-cash', component: () => import('./pages/PettyCashPage.vue'), meta: meta('Caja menor', PUR_PETTY_CASH) },
        { path: 'documento-soporte', name: 'purchases-support-docs', component: () => import('./pages/SupportDocumentsPage.vue'), meta: meta('Documento soporte') },
        { path: 'documento-soporte/nuevo', name: 'support-doc-new', component: () => import('./pages/SupportDocumentFormPage.vue'), meta: meta('Nuevo documento soporte', PUR_WRITERS) },
        { path: 'entradas-sin-factura', name: 'purchases-unlinked', component: () => import('./pages/UnlinkedEntriesPage.vue'), meta: meta('Entradas sin factura') },
        { path: 'configuracion', name: 'purchases-settings', component: () => import('./pages/PurchaseSettingsPage.vue'), meta: meta('Configuración de compras') },
      ],
    },
  ],
  nav: [
    {
      id: 'purchases',
      label: 'Compras y gastos',
      to: { name: 'purchases' },
      icon: ShoppingCart,
      order: 57.5,
      roles: PUR_INVOICE_VIEWERS,
      feature: 'accounting',
      keywords: ['compras', 'gastos', 'proveedores', 'por pagar', 'cuentas por pagar', 'caja menor', 'documento soporte', 'radian', 'factura de compra', 'retenciones'],
    },
    {
      id: 'purchases-petty-cash',
      label: 'Caja menor',
      to: { name: 'purchases-petty-cash' },
      icon: WalletCards,
      order: 57.6,
      roles: ['CASHIER', 'SELLER'],
      feature: 'accounting',
      keywords: ['caja menor', 'gastos', 'recibos'],
    },
  ],
  commands: [
    { id: 'purchase-new', label: 'Registrar compra', icon: ShoppingCart, roles: PUR_WRITERS, keywords: ['factura de compra', 'proveedor', 'mercancía'], to: { name: 'purchase-new' } },
    { id: 'expense-new', label: 'Registrar gasto', icon: Wallet, roles: PUR_WRITERS, keywords: ['gasto', 'recibo', 'arriendo', 'servicios'], to: { name: 'expense-new' } },
    { id: 'purchases-received', label: 'Cargar factura electrónica de proveedor', icon: FileUp, roles: PUR_VIEWERS, keywords: ['xml', 'zip', 'radian', 'acuse'], to: { name: 'purchases-received' } },
    { id: 'purchases-payables', label: 'Pagar a proveedores', icon: HandCoins, roles: PUR_VIEWERS, keywords: ['por pagar', 'cuentas por pagar', 'vencidas'], to: { name: 'purchases-payables' } },
  ],
};
