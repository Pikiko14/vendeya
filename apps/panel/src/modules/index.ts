import type { CommandAction, NavItem, PanelModule } from './types';
import { authModule } from './auth/routes';
import { dashboardModule } from './dashboard/routes';
import { onboardingModule } from './onboarding/routes';
import { profileModule } from './profile/routes';
import { settingsModule } from './settings/routes';

/**
 * Registro de módulos del panel. Para agregar un módulo nuevo:
 *   1. Crea `src/modules/<area>/routes.ts` exportando un `PanelModule`.
 *   2. Impórtalo y agrégalo a esta lista. Rutas, navegación y comandos se conectan solos.
 */
export const modules: PanelModule[] = [authModule, onboardingModule, dashboardModule, settingsModule, profileModule];

export const navItems: NavItem[] = modules.flatMap((m) => m.nav ?? []).sort((a, b) => a.order - b.order);

export const commandActions: CommandAction[] = modules.flatMap((m) => m.commands ?? []);
