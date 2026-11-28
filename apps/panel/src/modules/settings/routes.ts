import { Settings } from 'lucide-vue-next';
import type { Role } from '@vendeya/shared';
import type { PanelModule } from '../types';
import { SETTINGS_SECTIONS } from './sections';

const admins: Role[] = ['OWNER', 'ADMIN'];

export const settingsModule: PanelModule = {
  name: 'settings',
  routes: [
    {
      path: '/configuracion',
      component: () => import('./SettingsLayout.vue'),
      meta: { roles: admins },
      children: [
        { path: '', name: 'settings', redirect: { name: 'settings-business' } },
        { path: 'negocio', name: 'settings-business', component: () => import('./pages/BusinessPage.vue'), meta: { roles: admins, title: 'Negocio' } },
        { path: 'sedes', name: 'settings-locations', component: () => import('./pages/LocationsPage.vue'), meta: { roles: admins, title: 'Sedes' } },
        { path: 'sedes/nueva', name: 'settings-location-new', component: () => import('./pages/LocationDetailPage.vue'), meta: { roles: admins, title: 'Nueva sede' } },
        { path: 'sedes/:id', name: 'settings-location', component: () => import('./pages/LocationDetailPage.vue'), meta: { roles: admins, title: 'Sede' } },
        { path: 'zonas', name: 'settings-zones', component: () => import('./pages/ZonesPage.vue'), meta: { roles: admins, title: 'Zonas de entrega' } },
        { path: 'pagos', name: 'settings-payments', component: () => import('./pages/PaymentsPage.vue'), meta: { roles: admins, title: 'Métodos de pago' } },
        { path: 'whatsapp', name: 'settings-whatsapp', component: () => import('../whatsapp/WhatsappPage.vue'), meta: { roles: admins, title: 'WhatsApp' } },
        { path: 'equipo', name: 'settings-team', component: () => import('./pages/TeamPage.vue'), meta: { roles: admins, title: 'Equipo' } },
        { path: 'ajustes', name: 'settings-preferences', component: () => import('./pages/PreferencesPage.vue'), meta: { roles: admins, title: 'Ajustes' } },
        { path: 'auditoria', name: 'settings-audit', component: () => import('./pages/AuditPage.vue'), meta: { roles: admins, title: 'Auditoría' } },
        { path: 'plan', name: 'settings-plan', component: () => import('./pages/PlanPage.vue'), meta: { roles: admins, title: 'Plan' } },
      ],
    },
  ],
  nav: [
    {
      id: 'settings',
      label: 'Configuración',
      to: { name: 'settings' },
      icon: Settings,
      order: 900,
      group: 'admin',
      roles: admins,
      mobile: true,
      shortcut: 'c',
      keywords: ['ajustes', 'configuracion'],
    },
  ],
  commands: [
    ...SETTINGS_SECTIONS.map((s) => ({
      id: s.name,
      label: `Configuración: ${s.label}`,
      icon: s.icon,
      roles: admins,
      keywords: [s.description, ...(s.keywords ?? [])],
      to: { name: s.name },
    })),
    {
      id: 'new-location',
      label: 'Crear sede',
      icon: Settings,
      roles: admins,
      keywords: ['nueva sede', 'bodega'],
      to: { name: 'settings-location-new' },
    },
  ],
};
