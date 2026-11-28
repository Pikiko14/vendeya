import type { Role } from '@vendeya/shared';
import { Bot } from 'lucide-vue-next';
import type { PanelModule } from '../types';

const roles: Role[] = ['OWNER', 'ADMIN', 'CHAT_AGENT', 'SELLER'];

export const assistantModule: PanelModule = {
  name: 'assistant',
  routes: [{ path: '/asistente', name: 'assistant', component: () => import('./AssistantPage.vue'), meta: { roles, title: 'Asistente de ventas' } }],
  nav: [{ id: 'assistant', label: 'Asistente', to: { name: 'assistant' }, icon: Bot, order: 22, roles, feature: 'bot', shortcut: 'b', keywords: ['bot', 'simulador', 'preguntas frecuentes'] }],
};
