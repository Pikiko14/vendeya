import type { Role } from '@vendeya/shared';
import { Megaphone } from 'lucide-vue-next';
import type { PanelModule } from '../types';

const viewers: Role[] = ['OWNER', 'ADMIN', 'READONLY'];

export const campaignsModule: PanelModule = {
  name: 'campaigns',
  routes: [
    { path: '/campanas', name: 'campaigns', component: () => import('./CampaignsPage.vue'), meta: { roles: viewers, title: 'Campañas' } },
    { path: '/campanas/nueva', name: 'campaign-new', component: () => import('./NewCampaignPage.vue'), meta: { roles: ['OWNER', 'ADMIN'], title: 'Nueva campaña' } },
    { path: '/campanas/:id', name: 'campaign', component: () => import('./CampaignResultsPage.vue'), meta: { roles: viewers, title: 'Campaña' } },
  ],
  nav: [{ id: 'campaigns', label: 'Campañas', to: { name: 'campaigns' }, icon: Megaphone, order: 55, roles: viewers, feature: 'campaigns', keywords: ['marketing', 'masivo', 'promociones'] }],
};
