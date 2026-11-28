import { computed } from 'vue';
import { commandActions, navItems } from '@/modules';
import type { NavItem } from '@/modules/types';
import { useAuthStore } from '@/stores/auth';

export interface VisibleNavItem extends NavItem {
  locked: boolean;
}

/** Navegación filtrada por rol, con candado para las funciones fuera del plan. */
export function useNav() {
  const auth = useAuthStore();

  const items = computed<VisibleNavItem[]>(() =>
    navItems
      .filter((i) => (i.platformAdmin ? !!auth.user?.isPlatformAdmin : !i.roles || auth.hasRole(...i.roles)))
      .map((i) => ({ ...i, locked: !!i.feature && !auth.can(i.feature) })),
  );

  const main = computed(() => items.value.filter((i) => !i.hideInSidebar && (i.group ?? 'main') === 'main'));
  const admin = computed(() => items.value.filter((i) => !i.hideInSidebar && i.group === 'admin'));
  const mobilePrimary = computed(() => items.value.filter((i) => i.mobile).slice(0, 4));
  const mobileMore = computed(() => items.value.filter((i) => !mobilePrimary.value.includes(i)));

  const actions = computed(() => commandActions.filter((a) => !a.roles || auth.hasRole(...a.roles)));

  return { items, main, admin, mobilePrimary, mobileMore, actions };
}
