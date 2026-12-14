import type { CommandAction, NavItem, PanelModule } from './types';
import { accountingModule } from './accounting/routes';
import { aiModule } from './ai/routes';
import { assistantModule } from './assistant/routes';
import { authModule } from './auth/routes';
import { billingModule } from './billing/routes';
import { campaignsModule } from './campaigns/routes';
import { platformModule } from './platform/routes';
import { reportsModule } from './reports/routes';
import { chatModule } from './chat/routes';
import { dashboardModule } from './dashboard/routes';
import { einvoicingModule } from './einvoicing/routes';
import { helpModule } from './help/routes';
import { onboardingModule } from './onboarding/routes';
import { ordersModule } from './orders/routes';
import { posModule } from './pos/routes';
import { inventoryModule } from './inventory/routes';
import { productsModule } from './products/routes';
import { profileModule } from './profile/routes';
import { purchasesModule } from './purchases/routes';
import { settingsModule } from './settings/routes';
import { storeModule } from './store/routes';
import { taxesModule } from './taxes/routes';

/**
 * Registro de módulos del panel. Para agregar un módulo nuevo:
 *   1. Crea `src/modules/<area>/routes.ts` exportando un `PanelModule`.
 *   2. Impórtalo y agrégalo a esta lista. Rutas, navegación y comandos se conectan solos.
 */
export const modules: PanelModule[] = [authModule, onboardingModule, dashboardModule, ordersModule, posModule, chatModule, productsModule, inventoryModule, storeModule, assistantModule, campaignsModule, einvoicingModule, accountingModule, taxesModule, purchasesModule, reportsModule, aiModule, billingModule, settingsModule, helpModule, profileModule, platformModule];

export const navItems: NavItem[] = modules.flatMap((m) => m.nav ?? []).sort((a, b) => a.order - b.order);

export const commandActions: CommandAction[] = modules.flatMap((m) => m.commands ?? []);
