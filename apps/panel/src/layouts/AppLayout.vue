<script setup lang="ts">
import { CircleHelp, Lock, MoreHorizontal, PanelLeftClose, PanelLeftOpen, Search } from 'lucide-vue-next';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter, type RouteLocationRaw } from 'vue-router';
import Logo from '@/components/Logo.vue';
import ShortcutsDialog from '@/components/ShortcutsDialog.vue';
import ThemeToggle from '@/components/ThemeToggle.vue';
import UpgradeDialog from '@/components/UpgradeDialog.vue';
import Button from '@/components/ui/Button.vue';
import CommandPalette from '@/components/ui/CommandPalette.vue';
import Sheet from '@/components/ui/Sheet.vue';
import TourOverlay from '@/modules/help/components/TourOverlay.vue';
import { helpTargetFor } from '@/modules/help/guides';
import { useTourStore } from '@/modules/help/tourStore';
import { useNav, type VisibleNavItem } from '@/composables/useNav';
import { useShortcuts } from '@/composables/useShortcuts';
import { cn, isMac } from '@/lib/utils';
import { useAuthStore } from '@/stores/auth';
import { useLocationsStore } from '@/stores/locations';
import { useRealtimeStore } from '@/stores/realtime';
import { useUiStore } from '@/stores/ui';
import AppBanners from './parts/AppBanners.vue';
import MerchantSwitcher from './parts/MerchantSwitcher.vue';
import UserMenu from './parts/UserMenu.vue';

const ui = useUiStore();
const nav = useNav();
const route = useRoute();
const router = useRouter();
const moreOpen = ref(false);

useShortcuts();

// Tiempo real: conecta al entrar al panel y reconecta al cambiar de comercio.
const auth = useAuthStore();
const realtime = useRealtimeStore();
const locations = useLocationsStore();
onMounted(() => realtime.start());

// Recorrido guiado: se ofrece una sola vez por usuario (lo puede repetir desde Ayuda).
const tour = useTourStore();
onMounted(() => tour.offerIfNew());
watch(
  () => [auth.user?.id, auth.currentMerchantId, auth.onboardingPending],
  () => tour.offerIfNew(),
);
/** El botón de ayuda abre la guía de la pantalla actual (si hay una) o el centro de ayuda. */
const helpTarget = computed(() => helpTargetFor(route.path));
onBeforeUnmount(() => realtime.stop());
watch(
  () => auth.currentMerchantId,
  (id, old) => {
    if (id === old) return;
    locations.reset();
    if (id) realtime.restart();
    else realtime.stop();
  },
);

watch(
  () => route.fullPath,
  () => (moreOpen.value = false),
);

/** Activo si la ruta actual está "dentro" del destino del ítem (p. ej. /configuracion/sedes ⊂ /configuracion). */
function isActive(to: RouteLocationRaw) {
  const target = router.resolve(to).path;
  return target === '/' ? route.path === '/' : route.path === target || route.path.startsWith(`${target}/`);
}

const groups = computed(() =>
  [
    { id: 'main', label: '', items: nav.main.value },
    { id: 'admin', label: 'Administración', items: nav.admin.value },
  ].filter((g) => g.items.length),
);

const moreActive = computed(() => nav.mobileMore.value.some((i: VisibleNavItem) => isActive(i.to)));
</script>

<template>
  <div class="min-h-dvh bg-bg" :style="{ '--vy-sidebar': ui.sidebarCollapsed ? '68px' : '16rem' }">
    <a href="#contenido" class="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[70] focus:rounded-lg focus:bg-surface focus:px-4 focus:py-2 focus:shadow-pop">
      Saltar al contenido
    </a>

    <!-- Sidebar (escritorio) -->
    <aside
      :class="
        cn(
          'fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-border bg-surface transition-[width] duration-200 md:flex',
          ui.sidebarCollapsed ? 'w-[68px]' : 'w-64',
        )
      "
      aria-label="Navegación principal"
    >
      <div class="flex h-14 items-center border-b border-border px-3">
        <RouterLink to="/" class="flex items-center rounded-lg px-1.5" aria-label="VendeYa, inicio">
          <Logo :compact="ui.sidebarCollapsed" />
        </RouterLink>
      </div>
      <div class="p-2.5">
        <MerchantSwitcher :collapsed="ui.sidebarCollapsed" />
      </div>
      <nav class="flex-1 space-y-5 overflow-y-auto px-2.5 pb-4 pt-1">
        <div v-for="g in groups" :key="g.id">
          <p v-if="g.label && !ui.sidebarCollapsed" class="px-2.5 pb-1.5 text-[11px] font-medium uppercase tracking-wide text-fg-muted">{{ g.label }}</p>
          <ul class="space-y-0.5">
            <li v-for="item in g.items" :key="item.id">
              <RouterLink
                :to="item.to"
                :data-tour="`nav-${item.id}`"
                :title="ui.sidebarCollapsed ? item.label : undefined"
                :aria-current="isActive(item.to) ? 'page' : undefined"
                :class="
                  cn(
                    'group flex h-9 items-center gap-3 rounded-lg px-2.5 text-sm font-medium transition-colors',
                    isActive(item.to) ? 'bg-primary/10 text-primary' : 'text-fg-muted hover:bg-muted hover:text-fg',
                    ui.sidebarCollapsed && 'justify-center px-0',
                  )
                "
              >
                <component :is="item.icon" class="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                <span v-if="!ui.sidebarCollapsed" class="flex-1 truncate">{{ item.label }}</span>
                <Lock v-if="item.locked && !ui.sidebarCollapsed" class="h-3.5 w-3.5 opacity-70" aria-label="Requiere mejorar el plan" />
              </RouterLink>
            </li>
          </ul>
        </div>
      </nav>
      <div class="border-t border-border p-2.5">
        <button
          type="button"
          :class="cn('flex h-9 w-full items-center gap-3 rounded-lg px-2.5 text-sm text-fg-muted hover:bg-muted hover:text-fg', ui.sidebarCollapsed && 'justify-center px-0')"
          :aria-label="ui.sidebarCollapsed ? 'Expandir barra lateral' : 'Contraer barra lateral'"
          :aria-expanded="!ui.sidebarCollapsed"
          @click="ui.sidebarCollapsed = !ui.sidebarCollapsed"
        >
          <PanelLeftOpen v-if="ui.sidebarCollapsed" class="h-[18px] w-[18px]" aria-hidden="true" />
          <PanelLeftClose v-else class="h-[18px] w-[18px]" aria-hidden="true" />
          <span v-if="!ui.sidebarCollapsed" class="flex-1 text-left">Contraer</span>
          <span v-if="!ui.sidebarCollapsed" class="kbd">[</span>
        </button>
      </div>
    </aside>

    <div :class="cn('flex flex-col', route.meta.fullHeight ? 'h-dvh' : 'min-h-dvh', ui.sidebarCollapsed ? 'md:pl-[68px]' : 'md:pl-64')">
      <!-- Encabezado -->
      <header class="sticky top-0 z-20 flex h-14 items-center gap-2 border-b border-border bg-surface/80 px-3 backdrop-blur-md sm:px-4 md:px-6">
        <div class="min-w-0 flex-1 md:hidden">
          <MerchantSwitcher />
        </div>
        <button
          type="button"
          class="hidden h-9 w-full max-w-sm items-center gap-2 rounded-lg border border-border bg-bg px-3 text-sm text-fg-muted transition-colors hover:border-fg-muted/40 md:flex"
          @click="ui.commandOpen = true"
        >
          <Search class="h-4 w-4" aria-hidden="true" />
          <span class="flex-1 text-left">Buscar o ir a…</span>
          <span class="kbd">{{ isMac ? '⌘' : 'Ctrl' }}</span><span class="kbd">K</span>
        </button>
        <div class="flex-1" />
        <Button variant="ghost" size="icon" class="md:hidden" aria-label="Buscar" @click="ui.commandOpen = true">
          <Search class="h-4 w-4" />
        </Button>
        <Button variant="ghost" size="icon" :to="helpTarget" aria-label="Ayuda" title="Ayuda" data-tour="help-button">
          <CircleHelp class="h-[18px] w-[18px]" />
        </Button>
        <ThemeToggle />
        <UserMenu />
      </header>

      <AppBanners />

      <main id="contenido" :class="cn('flex-1 pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pb-0', route.meta.fullHeight && 'flex min-h-0 flex-col')" tabindex="-1">
        <slot />
      </main>
    </div>

    <!-- Barra inferior (celular) -->
    <nav
      class="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
      aria-label="Navegación principal"
    >
      <ul class="mx-auto flex max-w-md">
        <li v-for="item in nav.mobilePrimary.value" :key="item.id" class="flex-1">
          <RouterLink
            :to="item.to"
            :data-tour="`nav-${item.id}`"
            :aria-current="isActive(item.to) ? 'page' : undefined"
            :class="cn('flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium', isActive(item.to) ? 'text-primary' : 'text-fg-muted')"
          >
            <component :is="item.icon" class="h-5 w-5" aria-hidden="true" />
            <span class="max-w-full truncate px-1">{{ item.label }}</span>
          </RouterLink>
        </li>
        <li v-if="nav.mobileMore.value.length" class="flex-1">
          <button
            type="button"
            :class="cn('flex h-16 w-full flex-col items-center justify-center gap-1 text-[11px] font-medium', moreActive ? 'text-primary' : 'text-fg-muted')"
            :aria-expanded="moreOpen"
            data-tour="nav-more"
            @click="moreOpen = true"
          >
            <MoreHorizontal class="h-5 w-5" aria-hidden="true" />
            <span>Más</span>
          </button>
        </li>
      </ul>
    </nav>

    <Sheet v-model:open="moreOpen" title="Más opciones">
      <ul class="grid grid-cols-3 gap-2">
        <li v-for="item in nav.mobileMore.value" :key="item.id">
          <RouterLink
            :to="item.to"
            :class="cn('relative flex flex-col items-center gap-2 rounded-xl border border-border p-3 text-center text-xs font-medium', isActive(item.to) ? 'border-primary text-primary' : 'text-fg')"
          >
            <component :is="item.icon" class="h-5 w-5" aria-hidden="true" />
            {{ item.label }}
            <Lock v-if="item.locked" class="absolute right-2 top-2 h-3 w-3 text-fg-muted" aria-label="Requiere mejorar el plan" />
          </RouterLink>
        </li>
      </ul>
    </Sheet>

    <CommandPalette />
    <ShortcutsDialog />
    <UpgradeDialog />
    <TourOverlay />
  </div>
</template>
