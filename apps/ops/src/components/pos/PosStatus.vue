<script setup lang="ts">
import { formatDateTime } from '@vendeya/shared';
import { Cloud, CloudOff, RefreshCw, RotateCcw, TriangleAlert } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import { isOnline, network, setSimulatedOffline } from '@/lib/network';
import { timeAgo } from '@/lib/text';
import { usePosStore } from '@/stores/pos';
import PosModal from './PosModal.vue';

/** Indicador siempre visible: en línea / sin conexión / sincronizando + pendientes, con detalle por operación. */
const pos = usePosStore();
const open = ref(false);
const pending = computed(() => pos.pendingOps.length);
const failed = computed(() => pos.failedOps.length);
const kindLabel = { openSession: 'Apertura', movement: 'Movimiento', sale: 'Venta', closeSession: 'Cierre' } as const;
const unsynced = computed(() => pos.ops.filter((o) => o.status !== 'synced'));

const state = computed(() => {
  if (!isOnline.value) return { label: 'Sin conexión', cls: 'bg-warning/15 text-warning', icon: CloudOff };
  if (pos.syncing) return { label: 'Sincronizando', cls: 'bg-primary/10 text-primary', icon: RefreshCw };
  if (failed.value) return { label: 'Con errores', cls: 'bg-danger/10 text-danger', icon: TriangleAlert };
  return { label: 'En línea', cls: 'bg-success/10 text-success', icon: Cloud };
});
</script>

<template>
  <button
    class="flex min-h-10 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm font-semibold"
    :class="state.cls"
    :aria-label="`${state.label}. ${pending} pendientes, ${failed} con error. Ver sincronización`"
    data-testid="pos-status"
    @click="open = true"
  >
    <component :is="state.icon" class="h-4 w-4" :class="pos.syncing && 'animate-spin'" />
    <span class="hidden md:inline">{{ state.label }}</span>
    <span v-if="pending" class="rounded-full bg-accent px-1.5 text-xs text-white" title="Pendientes">{{ pending }}</span>
    <span v-if="failed" class="rounded-full bg-danger px-1.5 text-xs text-white" title="Con error">{{ failed }}</span>
  </button>

  <PosModal v-if="open" title="Sincronización del punto de venta" size="lg" @close="open = false">
    <div class="space-y-4">
      <dl class="grid grid-cols-2 gap-y-1 text-sm">
        <dt class="text-fg-muted">Conexión</dt>
        <dd class="font-semibold" :class="isOnline ? 'text-success' : 'text-warning'">{{ isOnline ? 'En línea' : 'Sin conexión' }}</dd>
        <dt class="text-fg-muted">Pendientes</dt>
        <dd>{{ pending }}</dd>
        <dt class="text-fg-muted">Con error</dt>
        <dd>{{ failed }}</dd>
        <dt class="text-fg-muted">Última sincronización</dt>
        <dd>{{ pos.lastSyncAt ? timeAgo(pos.lastSyncAt) : 'Nunca en esta sesión' }}</dd>
        <dt class="text-fg-muted">Catálogo</dt>
        <dd>{{ pos.catalog ? `${pos.catalog.products.length} productos · ${timeAgo(pos.catalog.savedAt)}` : 'Sin descargar' }}</dd>
        <dt class="text-fg-muted">Equipo</dt>
        <dd class="truncate font-mono text-xs">{{ pos.deviceId }}</dd>
      </dl>
      <p v-if="pos.lastSyncError" class="rounded-xl bg-warning/10 p-3 text-sm text-warning">{{ pos.lastSyncError }}</p>

      <div v-if="unsynced.length" class="divide-y divide-border rounded-xl border border-border">
        <div v-for="o in unsynced" :key="o.seq" class="flex items-start gap-3 p-3 text-sm">
          <span class="mt-0.5 w-8 shrink-0 text-right font-mono text-xs text-fg-muted">#{{ o.seq }}</span>
          <div class="min-w-0 flex-1">
            <p class="font-semibold">{{ kindLabel[o.kind] }} · {{ o.label }}</p>
            <p class="text-xs text-fg-muted">{{ formatDateTime(o.createdAt) }} · {{ o.attempts }} intento(s)</p>
            <p v-if="o.lastError" class="mt-1 text-xs font-medium" :class="o.status === 'failed' ? 'text-danger' : 'text-warning'">{{ o.lastError }}</p>
          </div>
          <span v-if="o.status !== 'failed'" class="chip bg-accent/15 text-accent">{{ o.status === 'sending' ? 'Enviando' : 'Pendiente' }}</span>
          <button v-else class="btn-secondary min-h-11 px-3 text-sm" :disabled="!isOnline" @click="pos.retry(o.seq)"><RotateCcw class="h-4 w-4" /> Reintentar</button>
        </div>
      </div>
      <p v-else class="rounded-xl bg-success/10 p-3 text-sm font-medium text-success">Todo está sincronizado.</p>

      <label v-if="network.debugEnabled" class="flex items-center justify-between rounded-xl bg-muted p-3 text-sm">
        <span>Simular sin conexión (pruebas)</span>
        <input type="checkbox" class="h-5 w-5" :checked="network.simulatedOffline" @change="setSimulatedOffline(($event.target as HTMLInputElement).checked)" />
      </label>
    </div>
    <template #footer>
      <div class="flex flex-wrap justify-end gap-2">
        <button v-if="failed" class="btn-secondary" :disabled="!isOnline || pos.syncing" @click="pos.retry()"><RotateCcw class="h-4 w-4" /> Reintentar todo</button>
        <button class="btn-primary" :disabled="!isOnline || pos.syncing" @click="pos.sync({ notify: true })"><RefreshCw class="h-4 w-4" :class="pos.syncing && 'animate-spin'" /> Sincronizar ahora</button>
      </div>
    </template>
  </PosModal>
</template>
