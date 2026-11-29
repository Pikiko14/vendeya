import type { Role } from '@vendeya/shared';
import { Globe, Palette, Store } from 'lucide-vue-next';
import type { PanelModule } from '../types';

const admins: Role[] = ['OWNER', 'ADMIN'];

export const storeModule: PanelModule = {
  name: 'store',
  routes: [
    { path: '/tienda', name: 'store', redirect: { name: 'store-design' } },
    { path: '/tienda/diseno', name: 'store-design', component: () => import('./DesignPage.vue'), meta: { roles: admins, title: 'Diseño de la tienda', fullHeight: true } },
    { path: '/tienda/dominio', name: 'store-domain', component: () => import('./DomainPage.vue'), meta: { roles: admins, title: 'Dominio propio' } },
  ],
  nav: [{ id: 'store', label: 'Tienda', to: { name: 'store' }, icon: Store, order: 50, roles: admins, shortcut: 't', keywords: ['catalogo', 'diseño', 'tema', 'plantilla', 'logo'] }],
  commands: [
    { id: 'store-design', label: 'Diseño de la tienda', icon: Palette, roles: admins, keywords: ['colores', 'tema', 'secciones'], to: { name: 'store-design' } },
    { id: 'store-domain', label: 'Dominio propio', icon: Globe, roles: admins, keywords: ['dns'], to: { name: 'store-domain' } },
  ],
};
