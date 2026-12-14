import { CircleHelp, Compass } from 'lucide-vue-next';
import type { PanelModule } from '../types';
import { useTourStore } from './tourStore';

/** Centro de ayuda: lo puede leer cualquier usuario del comercio (las guías explican qué roles usan cada parte). */
export const helpModule: PanelModule = {
  name: 'help',
  routes: [
    { path: '/ayuda', name: 'help', component: () => import('./pages/HelpHomePage.vue'), meta: { title: 'Centro de ayuda', allowDuringOnboarding: true } },
    { path: '/ayuda/:slug', name: 'help-guide', component: () => import('./pages/HelpGuidePage.vue'), meta: { title: 'Ayuda', allowDuringOnboarding: true } },
  ],
  nav: [
    {
      id: 'help',
      label: 'Ayuda',
      to: { name: 'help' },
      icon: CircleHelp,
      order: 950,
      group: 'admin',
      keywords: ['ayuda', 'guias', 'como usar', 'tutorial', 'preguntas frecuentes', 'soporte', 'manual', 'recorrido'],
    },
  ],
  commands: [
    {
      id: 'help-tour',
      label: 'Ver el recorrido guiado del panel',
      icon: Compass,
      keywords: ['tour', 'recorrido', 'guia', 'bienvenida', 'como funciona'],
      run: () => useTourStore().start(),
    },
  ],
};
