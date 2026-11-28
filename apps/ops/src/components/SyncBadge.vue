<script setup lang="ts">
import { CloudOff, RefreshCw } from 'lucide-vue-next';
import { computed } from 'vue';
import { isOnline } from '@/lib/network';
import { useSyncStore } from '@/stores/sync';

const sync = useSyncStore();
const count = computed(() => sync.pending.length + sync.failed.length);
</script>

<template>
  <button
    class="relative flex h-11 w-11 items-center justify-center rounded-xl hover:bg-muted"
    :aria-label="isOnline ? `Sincronizar ahora (${count} pendientes)` : 'Sin conexión'"
    :disabled="sync.syncing"
    @click="sync.sync({ notify: true, forceData: true })"
  >
    <CloudOff v-if="!isOnline" class="h-5 w-5 text-warning" />
    <RefreshCw v-else class="h-5 w-5" :class="sync.syncing && 'animate-spin'" />
    <span v-if="count" class="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold text-white" :class="sync.failed.length ? 'bg-danger' : 'bg-accent'">{{ count }}</span>
  </button>
</template>
