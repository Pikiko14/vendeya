import type { Role } from '@vendeya/shared';
import { FileSpreadsheet, FolderTree, Package, Plus, Tags } from 'lucide-vue-next';
import type { PanelModule } from '../types';

const viewers: Role[] = ['OWNER', 'ADMIN', 'WAREHOUSE', 'SELLER', 'READONLY', 'CHAT_AGENT', 'ACCOUNTANT'];
const editors: Role[] = ['OWNER', 'ADMIN', 'WAREHOUSE'];

export const productsModule: PanelModule = {
  name: 'products',
  routes: [
    { path: '/productos', name: 'products', component: () => import('./ProductsPage.vue'), meta: { roles: viewers, title: 'Productos' } },
    { path: '/productos/nuevo', name: 'product-new', component: () => import('./ProductFormPage.vue'), meta: { roles: editors, title: 'Nuevo producto' } },
    { path: '/productos/categorias', name: 'categories', component: () => import('./CategoriesPage.vue'), meta: { roles: viewers, title: 'Categorías' } },
    { path: '/productos/listas-de-precios', name: 'price-lists', component: () => import('./PriceListsPage.vue'), meta: { roles: viewers, title: 'Listas de precios' } },
    { path: '/productos/importar', name: 'products-import', component: () => import('./ImportPage.vue'), meta: { roles: editors, title: 'Importar productos' } },
    { path: '/productos/:id', name: 'product', component: () => import('./ProductFormPage.vue'), meta: { roles: viewers, title: 'Producto' } },
  ],
  nav: [
    { id: 'products', label: 'Productos', to: { name: 'products' }, icon: Package, order: 30, roles: viewers, mobile: true, shortcut: 'r', keywords: ['catalogo', 'variantes', 'sku'] },
  ],
  commands: [
    { id: 'product-new', label: 'Crear producto', icon: Plus, roles: editors, keywords: ['nuevo producto'], to: { name: 'product-new' } },
    { id: 'categories', label: 'Categorías de productos', icon: FolderTree, roles: viewers, to: { name: 'categories' } },
    { id: 'price-lists', label: 'Listas de precios', icon: Tags, roles: viewers, keywords: ['mayorista'], to: { name: 'price-lists' } },
    { id: 'products-import', label: 'Importar productos desde Excel', icon: FileSpreadsheet, roles: editors, to: { name: 'products-import' } },
  ],
};
