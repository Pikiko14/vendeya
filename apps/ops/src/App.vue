<script setup lang="ts">
import { ClipboardList, Map as MapIcon, PackageSearch, RefreshCcw, Settings, ShoppingCart, Warehouse } from 'lucide-vue-next';
import { computed, watch, type Component } from 'vue';
import { RouterLink, RouterView, useRoute, useRouter } from 'vue-router';
import OfflineBanner from '@/components/OfflineBanner.vue';
import SyncBadge from '@/components/SyncBadge.vue';
import Toaster from '@/components/Toaster.vue';
import { useAuthStore } from '@/stores/auth';
import { useSyncStore } from '@/stores/sync';

const auth = useAuthStore();
const sync = useSyncStore();
const route = useRoute();
const router = useRouter();
const base = import.meta.env.BASE_URL;

const showChrome = computed(() => auth.canUseApp && !route.meta.public && !route.meta.fullscreen);

// Si la sesión se pierde (refresh rechazado al reconectar), se pide ingresar de nuevo.
// La cola local se conserva para el mismo usuario y se envía tras el nuevo ingreso.
watch(
  () => auth.canUseApp,
  (ok) => {
    if (!ok && auth.booted && !route.meta.public) {
      void router.replace({ name: 'login', query: { redirect: route.fullPath } });
    }
  },
);

const nav = computed(() => {
  const items: Array<{ to: string; label: string; icon: Component; badge?: number }> = [];
  if (auth.isSeller) items.push({ to: '/ruta', label: 'Ruta', icon: MapIcon });
  if (auth.isSeller) items.push({ to: '/cola', label: 'Cola', icon: RefreshCcw, badge: sync.pending.length + sync.failed.length });
  if (auth.isWarehouse) items.push({ to: '/bodega', label: 'Bodega', icon: Warehouse });
  if (auth.isWarehouse && !auth.isSeller) items.push({ to: '/bodega/escanear', label: 'Escanear', icon: PackageSearch });
  if (auth.isWarehouse && !auth.isSeller) items.push({ to: '/bodega/conteos', label: 'Conteos', icon: ClipboardList });
  if (auth.isPosUser && auth.can('pos')) items.push({ to: '/pos', label: 'Caja', icon: ShoppingCart });
  items.push({ to: '/ajustes', label: 'Ajustes', icon: Settings });
  return items;
});

function isActive(to: string) {
  return route.path === to || (to !== '/' && route.path.startsWith(`${to}/`) && !nav.value.some((n) => n.to !== to && route.path.startsWith(n.to) && n.to.length > to.length));
}
</script>

<template>
  <div class="min-h-dvh">
    <header v-if="showChrome" class="sticky top-0 z-30 border-b border-border bg-surface/90 backdrop-blur" style="padding-top: env(safe-area-inset-top)">
      <div class="mx-auto flex h-14 max-w-xl items-center gap-2 px-4">
        <RouterLink to="/" class="flex min-w-0 flex-1 items-center gap-2">
          <img :src="base + 'favicon.svg'" alt="" class="h-8 w-8" />
          <div class="min-w-0">
            <p class="truncate text-sm font-bold leading-tight">{{ auth.merchantName || 'VendeYa Ops' }}</p>
            <p class="truncate text-xs text-fg-muted">{{ auth.userName }}</p>
          </div>
        </RouterLink>
        <SyncBadge />
      </div>
      <OfflineBanner />
    </header>

    <main>
      <RouterView />
    </main>

    <nav
      v-if="showChrome && !route.meta.hideNav"
      class="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface/95 backdrop-blur"
      aria-label="Navegación principal"
    >
      <div class="mx-auto flex max-w-xl">
        <RouterLink
          v-for="n in nav"
          :key="n.to"
          :to="n.to"
          class="relative flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 pt-1 text-xs font-medium"
          :class="isActive(n.to) ? 'text-primary' : 'text-fg-muted'"
          :aria-current="isActive(n.to) ? 'page' : undefined"
        >
          <component :is="n.icon" class="h-6 w-6" aria-hidden="true" />
          {{ n.label }}
          <span v-if="n.badge" class="absolute right-1/2 top-1 translate-x-5 rounded-full bg-accent px-1.5 text-[10px] font-bold text-white">{{ n.badge }}</span>
        </RouterLink>
      </div>
    </nav>
    <Toaster />
  </div>
</template>
