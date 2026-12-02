<script setup lang="ts">
import { formatDateTime, ROLE_LABELS } from '@vendeya/shared';
import { Bug, Database, LogOut, Monitor, Moon, RefreshCw, ShoppingBag, Sun } from 'lucide-vue-next';
import { onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { isOnline, network, setSimulatedOffline } from '@/lib/network';
import { timeAgo } from '@/lib/text';
import { useAuthStore } from '@/stores/auth';
import { useDataStore } from '@/stores/data';
import { usePosStore } from '@/stores/pos';
import { useSyncStore } from '@/stores/sync';
import { toast } from '@/stores/toast';

const auth = useAuthStore();
const data = useDataStore();
const sync = useSyncStore();
const router = useRouter();
const pos = usePosStore();
onMounted(() => void pos.reloadOps().catch(() => undefined));

type Theme = 'light' | 'dark' | 'system';
function readTheme(): Theme {
  try {
    return (localStorage.getItem('vy-ops-theme') as Theme) ?? 'system';
  } catch {
    return 'system';
  }
}
const theme = ref<Theme>(readTheme());
function setTheme(t: Theme) {
  theme.value = t;
  try {
    localStorage.setItem('vy-ops-theme', t);
  } catch {
    /* sin almacenamiento */
  }
  const dark = t === 'dark' || (t === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
}

const confirming = ref(false);
async function logout() {
  const unsent = sync.pending.length + sync.failed.length + pos.unsyncedCount;
  if (unsent && !confirming.value) {
    confirming.value = true;
    toast.warning(`Tienes ${unsent} operaciones sin sincronizar`, 'Si cierras sesión se borrarán de este equipo. Toca de nuevo para confirmar.');
    return;
  }
  pos.stopTimers();
  await auth.logout();
  await router.replace('/login');
}
</script>

<template>
  <div class="page space-y-4">
    <h1 class="text-xl font-bold">Ajustes</h1>

    <section class="card p-4">
      <p class="font-semibold">{{ auth.userName }}</p>
      <p class="text-sm text-fg-muted">{{ auth.profile?.email }}</p>
      <p class="mt-2 text-sm">
        {{ auth.merchantName }} · <span class="chip bg-primary/10 text-primary">{{ auth.role ? ROLE_LABELS[auth.role] : '' }}</span>
      </p>
    </section>

    <section class="card space-y-3 p-4">
      <h2 class="flex items-center gap-2 font-semibold"><Database class="h-5 w-5" /> Datos y sincronización</h2>
      <dl class="grid grid-cols-2 gap-y-2 text-sm">
        <dt class="text-fg-muted">Conexión</dt>
        <dd :class="isOnline ? 'text-success' : 'text-warning'" class="font-medium">{{ isOnline ? 'En línea' : 'Sin conexión' }}</dd>
        <dt class="text-fg-muted">Última sincronización</dt>
        <dd>{{ sync.lastSyncAt ? formatDateTime(sync.lastSyncAt) : 'Nunca' }}</dd>
        <dt class="text-fg-muted">Catálogo</dt>
        <dd>{{ data.products.length }} productos · {{ timeAgo(data.catalogAt) }}</dd>
        <template v-if="auth.isSeller">
          <dt class="text-fg-muted">Clientes</dt>
          <dd>{{ data.customers.length }} · {{ timeAgo(data.customersAt) }}</dd>
        </template>
        <dt class="text-fg-muted">En cola</dt>
        <dd>{{ sync.pending.length }} pendientes · {{ sync.failed.length }} con error</dd>
      </dl>
      <button class="btn-secondary w-full" :disabled="!isOnline || sync.syncing || data.refreshing" @click="sync.sync({ notify: true, forceData: true })">
        <RefreshCw class="h-5 w-5" :class="(sync.syncing || data.refreshing) && 'animate-spin'" /> Sincronizar y actualizar datos
      </button>
    </section>

    <section class="card p-4">
      <h2 class="mb-3 font-semibold">Tema</h2>
      <div class="grid grid-cols-3 gap-2">
        <button v-for="t in [{ v: 'light', l: 'Claro', i: Sun }, { v: 'dark', l: 'Oscuro', i: Moon }, { v: 'system', l: 'Sistema', i: Monitor }] as const" :key="t.v" class="btn border" :class="theme === t.v ? 'border-primary bg-primary/10 text-primary' : 'border-border'" @click="setTheme(t.v)">
          <component :is="t.i" class="h-4 w-4" /> {{ t.l }}
        </button>
      </div>
    </section>

    <!-- Bolsas plásticas: mientras el catálogo del POS no informe si el comercio tiene el impuesto activado. -->
    <section v-if="auth.isPosUser && pos.bagsFlagFromServer === null" class="card p-4" data-testid="settings-bags">
      <h2 class="mb-2 flex items-center gap-2 font-semibold"><ShoppingBag class="h-5 w-5" /> Punto de venta</h2>
      <label class="flex min-h-12 items-center justify-between gap-3">
        <span>
          Contador de bolsas plásticas
          <span class="block text-xs text-fg-muted">Actívalo si el negocio cobra el impuesto a las bolsas (Impuestos → Configuración en el panel).</span>
        </span>
        <input type="checkbox" aria-label="Contador de bolsas plásticas" class="h-6 w-6 accent-[rgb(var(--primary))]" :checked="pos.bagsDevicePref" @change="pos.setBagsDevicePref(($event.target as HTMLInputElement).checked)" />
      </label>
    </section>

    <section v-if="network.debugEnabled" class="card p-4">
      <h2 class="mb-2 flex items-center gap-2 font-semibold"><Bug class="h-5 w-5" /> Pruebas</h2>
      <label class="flex min-h-12 items-center justify-between gap-3">
        <span>Simular sin conexión</span>
        <input type="checkbox" aria-label="Simular sin conexión" class="h-6 w-6 accent-[rgb(var(--primary))]" :checked="network.simulatedOffline" @change="setSimulatedOffline(($event.target as HTMLInputElement).checked)" />
      </label>
    </section>

    <button class="btn-danger w-full" @click="logout"><LogOut class="h-5 w-5" /> {{ confirming ? 'Confirmar: cerrar sesión y borrar datos' : 'Cerrar sesión' }}</button>
    <p class="text-center text-xs text-fg-muted">Al cerrar sesión se borran de este equipo el catálogo, los clientes, la cola y los datos del punto de venta.</p>
  </div>
</template>
