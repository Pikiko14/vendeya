import { Landmark, Settings } from 'lucide-vue-next';
import type { Role } from '@vendeya/shared';
import { useAuthStore } from '@/stores/auth';
import type { PanelModule } from '../types';
import { SETTINGS_ADMINS, SETTINGS_FISCAL_VIEWERS, SETTINGS_SECTIONS, sectionRoles } from './sections';

const admins: Role[] = SETTINGS_ADMINS;
/** Datos fiscales y sedes: el contador edita y solo lectura consulta, sin ver el resto de Configuración. */
const fiscalViewers: Role[] = SETTINGS_FISCAL_VIEWERS;

export const settingsModule: PanelModule = {
  name: 'settings',
  routes: [
    {
      path: '/configuracion',
      component: () => import('./SettingsLayout.vue'),
      meta: { roles: fiscalViewers },
      children: [
        {
          path: '',
          name: 'settings',
          // El contador y solo lectura entran directo a Datos fiscales.
          redirect: () => (useAuthStore().hasRole(...admins) ? { name: 'settings-business' } : { name: 'settings-fiscal' }),
        },
        { path: 'negocio', name: 'settings-business', component: () => import('./pages/BusinessPage.vue'), meta: { roles: admins, title: 'Negocio' } },
        { path: 'fiscal', name: 'settings-fiscal', component: () => import('../fiscal/pages/FiscalDataPage.vue'), meta: { roles: fiscalViewers, title: 'Datos fiscales' } },
        { path: 'sedes', name: 'settings-locations', component: () => import('./pages/LocationsPage.vue'), meta: { roles: fiscalViewers, title: 'Sedes' } },
        { path: 'sedes/nueva', name: 'settings-location-new', component: () => import('./pages/LocationDetailPage.vue'), meta: { roles: admins, title: 'Nueva sede' } },
        { path: 'sedes/:id', name: 'settings-location', component: () => import('./pages/LocationDetailPage.vue'), meta: { roles: fiscalViewers, title: 'Sede' } },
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
    {
      // El contador (y solo lectura) no ve Configuración, pero sí los datos fiscales y las sedes.
      id: 'fiscal-data',
      label: 'Datos fiscales',
      to: { name: 'settings-fiscal' },
      icon: Landmark,
      order: 905,
      group: 'admin',
      roles: ['ACCOUNTANT', 'READONLY'],
      keywords: ['nit', 'rut', 'regimen', 'dian', 'perfil tributario', 'sedes', 'ica', 'ciiu'],
    },
  ],
  commands: [
    ...SETTINGS_SECTIONS.map((s) => ({
      id: s.name,
      label: `Configuración: ${s.label}`,
      icon: s.icon,
      roles: sectionRoles(s),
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
