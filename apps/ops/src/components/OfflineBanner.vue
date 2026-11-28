<script setup lang="ts">
import { WifiOff } from 'lucide-vue-next';
import { isOnline, network, setSimulatedOffline } from '@/lib/network';
import { useAuthStore } from '@/stores/auth';
import { useDataStore } from '@/stores/data';
import { timeAgo } from '@/lib/text';

const auth = useAuthStore();
const data = useDataStore();
</script>

<template>
  <div v-if="!isOnline" class="flex items-center gap-2 bg-warning px-4 py-2 text-sm font-semibold text-white" role="status">
    <WifiOff class="h-4 w-4 shrink-0" aria-hidden="true" />
    <span class="flex-1">Sin conexión · trabajando con datos de {{ timeAgo(data.dataAt) }}</span>
    <button v-if="network.simulatedOffline" class="rounded-lg bg-white/20 px-2 py-1 text-xs" @click="setSimulatedOffline(false)">Reconectar</button>
  </div>
  <div v-else-if="auth.offlineSession" class="bg-muted px-4 py-2 text-sm text-fg-muted" role="status">Reconectando tu sesión…</div>
</template>
