import type { Role } from '@vendeya/shared';
import { Sparkles } from 'lucide-vue-next';
import type { PanelModule } from '../types';

const roles: Role[] = ['OWNER', 'ADMIN', 'SELLER', 'CHAT_AGENT', 'WAREHOUSE'];

export const aiModule: PanelModule = {
  name: 'ai',
  routes: [{ path: '/ia', name: 'ai', component: () => import('./AiPage.vue'), meta: { roles, title: 'Inteligencia artificial' } }],
  nav: [{ id: 'ai', label: 'IA', to: { name: 'ai' }, icon: Sparkles, order: 60, roles, feature: 'ai', keywords: ['inteligencia artificial', 'creditos', 'foto', 'comprobantes'] }],
};
