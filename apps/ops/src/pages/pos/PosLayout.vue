<script setup lang="ts">
import { Lock, LogOut, Receipt, ShoppingCart, Vault } from 'lucide-vue-next';
import { computed, onMounted, ref } from 'vue';
import { RouterLink, RouterView, useRoute, useRouter } from 'vue-router';
import PosStatus from '@/components/pos/PosStatus.vue';
import Modal from '@/components/pos/PosModal.vue';
import { useAuthStore } from '@/stores/auth';
import { usePosStore } from '@/stores/pos';
import { useSyncStore } from '@/stores/sync';

const auth = useAuthStore();
const pos = usePosStore();
const sync = useSyncStore();
const route = useRoute();
const router = useRouter();
const base = import.meta.env.BASE_URL;

const locked = computed(() => !auth.can('pos'));
onMounted(() => {
  if (!locked.value) void pos.init();
});

const tabs = [
  { to: '/pos', label: 'Vender', icon: ShoppingCart },
  { to: '/pos/ventas', label: 'Ventas', icon: Receipt },
  { to: '/pos/caja', label: 'Caja', icon: Vault },
];

// Cerrar sesión: con operaciones sin sincronizar exige una confirmación explícita (se borran del equipo).
const logoutOpen = ref(false);
const acknowledged = ref(false);
const unsent = computed(() => pos.unsyncedCount + sync.pending.length + sync.failed.length);
const busy = ref(false);
async function logout() {
  if (unsent.value && !acknowledged.value) return;
  busy.value = true;
  try {
    pos.stopTimers();
    await auth.logout();
    await router.replace('/login');
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="flex h-dvh flex-col bg-bg">
    <header class="flex h-14 shrink-0 items-center gap-2 border-b border-border bg-surface px-3" style="padding-top: env(safe-area-inset-top)">
      <RouterLink :to="auth.role === 'CASHIER' ? '/pos' : '/'" class="flex shrink-0 items-center gap-2" aria-label="Inicio">
        <img :src="base + 'favicon.svg'" alt="" class="h-8 w-8" />
      </RouterLink>
      <div class="min-w-0 flex-1">
        <p class="truncate text-sm font-bold leading-tight">
          {{ pos.session ? `${pos.session.registerName} · ${pos.session.locationName}` : auth.merchantName || 'Punto de venta' }}
        </p>
        <p class="truncate text-xs text-fg-muted">{{ auth.userName }}<template v-if="pos.session"> · Caja abierta {{ new Date(pos.session.openedAt).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' }) }}</template></p>
      </div>
      <nav v-if="!locked" class="hidden items-center gap-1 sm:flex" aria-label="Secciones del POS">
        <RouterLink
          v-for="t in tabs"
          :key="t.to"
          :to="t.to"
          class="flex min-h-10 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold"
          :class="route.path === t.to ? 'bg-primary/10 text-primary' : 'text-fg-muted hover:bg-muted'"
          :aria-current="route.path === t.to ? 'page' : undefined"
        >
          <component :is="t.icon" class="h-4 w-4" /> {{ t.label }}
        </RouterLink>
      </nav>
      <PosStatus v-if="!locked" />
      <button class="flex h-10 w-10 items-center justify-center rounded-lg text-fg-muted hover:bg-muted" aria-label="Cerrar sesión" title="Cerrar sesión" @click="logoutOpen = true; acknowledged = false">
        <LogOut class="h-5 w-5" />
      </button>
    </header>

    <div v-if="locked" class="flex flex-1 flex-col items-center justify-center p-6 text-center">
      <div class="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-warning/15 text-warning"><Lock class="h-8 w-8" /></div>
      <h1 class="text-2xl font-bold">El punto de venta no está en tu plan</h1>
      <p class="mt-2 max-w-md text-fg-muted">Cajas, cobro con varios medios de pago, tirilla, arqueo y modo sin conexión están disponibles en los planes Pro y Distribuidor. Pide al dueño del comercio que mejore el plan desde el panel.</p>
      <RouterLink to="/ajustes" class="btn-secondary mt-6">Ir a ajustes</RouterLink>
    </div>
    <div v-else-if="!pos.ready" class="flex flex-1 items-center justify-center text-fg-muted">Cargando caja…</div>
    <RouterView v-else class="min-h-0 flex-1" />

    <nav v-if="!locked" class="safe-bottom flex shrink-0 border-t border-border bg-surface sm:hidden" aria-label="Secciones del POS">
      <RouterLink v-for="t in tabs" :key="t.to" :to="t.to" class="flex min-h-12 flex-1 flex-col items-center justify-center text-xs font-medium" :class="route.path === t.to ? 'text-primary' : 'text-fg-muted'">
        <component :is="t.icon" class="h-5 w-5" /> {{ t.label }}
      </RouterLink>
    </nav>

    <Modal v-if="logoutOpen" title="Cerrar sesión" @close="logoutOpen = false">
      <div class="space-y-4">
        <div v-if="unsent" class="rounded-xl border border-danger/40 bg-danger/10 p-3 text-sm text-danger" role="alert">
          <p class="font-bold">Hay {{ unsent }} operaciones sin sincronizar.</p>
          <p class="mt-1">Si cierras sesión ahora se BORRARÁN de este equipo (ventas, movimientos o cierres que el servidor aún no tiene). Conéctate y sincroniza primero.</p>
          <label class="mt-3 flex items-center gap-2 font-semibold">
            <input v-model="acknowledged" type="checkbox" class="h-5 w-5" />
            Entiendo y quiero borrar lo pendiente
          </label>
        </div>
        <p v-else class="text-sm text-fg-muted">Se borrarán de este equipo el catálogo, los clientes, las ventas guardadas y la cola del punto de venta.</p>
        <p v-if="pos.session" class="text-sm text-fg-muted">La caja sigue abierta en el servidor; al volver a ingresar en este equipo se retoma.</p>
        <div class="flex justify-end gap-2">
          <button class="btn-secondary" @click="logoutOpen = false">Cancelar</button>
          <button class="btn-danger" :disabled="busy || (unsent > 0 && !acknowledged)" @click="logout">Cerrar sesión</button>
        </div>
      </div>
    </Modal>
  </div>
</template>
