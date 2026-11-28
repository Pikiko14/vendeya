import type { Role } from '@vendeya/shared';
import { BarChart3, MessageSquareText, MessagesSquare } from 'lucide-vue-next';
import type { PanelModule } from '../types';

const agents: Role[] = ['OWNER', 'ADMIN', 'SELLER', 'CHAT_AGENT', 'READONLY'];

export const chatModule: PanelModule = {
  name: 'chat',
  routes: [
    { path: '/chat', name: 'chat', component: () => import('./ChatPage.vue'), meta: { roles: agents, title: 'Chat Center', fullHeight: true } },
    { path: '/chat/c/:id', name: 'chat-conversation', component: () => import('./ChatPage.vue'), meta: { roles: agents, title: 'Chat Center', fullHeight: true } },
    { path: '/chat/metricas', name: 'chat-metrics', component: () => import('./ChatMetricsPage.vue'), meta: { roles: ['OWNER', 'ADMIN', 'CHAT_AGENT'], title: 'Métricas del chat' } },
    { path: '/chat/respuestas', name: 'chat-settings', component: () => import('./ChatSettingsPage.vue'), meta: { roles: agents, title: 'Respuestas rápidas' } },
  ],
  nav: [{ id: 'chat', label: 'Chat', to: { name: 'chat' }, icon: MessagesSquare, order: 20, roles: agents, mobile: true, shortcut: 'h', keywords: ['whatsapp', 'conversaciones', 'bandeja', 'mensajes'] }],
  commands: [
    { id: 'chat-metrics', label: 'Métricas del Chat Center', icon: BarChart3, roles: ['OWNER', 'ADMIN', 'CHAT_AGENT'], keywords: ['sla', 'tiempo de respuesta'], to: { name: 'chat-metrics' } },
    { id: 'chat-settings', label: 'Respuestas rápidas y etiquetas', icon: MessageSquareText, roles: agents, to: { name: 'chat-settings' } },
  ],
};
