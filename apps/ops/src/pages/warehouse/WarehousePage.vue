<script setup lang="ts">
import { ArrowLeftRight, ChevronRight, ClipboardList, PackageSearch, TriangleAlert } from 'lucide-vue-next';
import { onMounted, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { http } from '@/lib/api';
import { isOnline } from '@/lib/network';
import { useAuthStore } from '@/stores/auth';

const auth = useAuthStore();
const counts = ref<Record<'transfers' | 'alerts' | 'openCounts', number | null>>({ transfers: null, alerts: null, openCounts: null });

onMounted(async () => {
  if (!isOnline.value || !auth.isAuthenticated) return;
  const [t, a, c] = await Promise.allSettled([
    auth.can('transfers') ? http.get<unknown[]>('/inventory/transfers', { params: { status: 'IN_TRANSIT' } }) : Promise.resolve([]),
    http.get<unknown[]>('/inventory/alerts'),
    auth.can('stockCounts') ? http.get<Array<{ status: string }>>('/inventory/counts') : Promise.resolve([]),
  ]);
  counts.value = {
    transfers: t.status === 'fulfilled' ? t.value.length : null,
    alerts: a.status === 'fulfilled' ? a.value.length : null,
    openCounts: c.status === 'fulfilled' ? c.value.filter((x) => x.status === 'OPEN').length : null,
  };
});

const tiles = [
  { to: '/bodega/escanear', title: 'Escanear producto', desc: 'Código de barras o SKU, stock por sede', icon: PackageSearch, key: null, tone: 'bg-primary/10 text-primary' },
  { to: '/bodega/conteos', title: 'Conteos físicos', desc: 'Funcionan sin conexión', icon: ClipboardList, key: 'openCounts', tone: 'bg-success/10 text-success' },
  { to: '/bodega/traslados', title: 'Recibir traslados', desc: 'Mercancía en tránsito', icon: ArrowLeftRight, key: 'transfers', tone: 'bg-accent/15 text-accent' },
  { to: '/bodega/alertas', title: 'Stock bajo', desc: 'Productos por reponer', icon: TriangleAlert, key: 'alerts', tone: 'bg-danger/10 text-danger' },
] as const;
</script>

<template>
  <div class="page">
    <h1 class="mb-1 text-2xl font-bold">Bodega</h1>
    <p class="mb-4 text-fg-muted">Hola, {{ auth.userName.split(' ')[0] }}</p>
    <div class="space-y-3">
      <RouterLink v-for="t in tiles" :key="t.to" :to="t.to" class="card flex items-center gap-4 p-4 active:scale-[0.99]">
        <div class="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl" :class="t.tone"><component :is="t.icon" class="h-6 w-6" /></div>
        <div class="min-w-0 flex-1">
          <p class="font-semibold">{{ t.title }}</p>
          <p class="text-sm text-fg-muted">{{ t.desc }}</p>
        </div>
        <span v-if="t.key && counts[t.key]" class="chip bg-muted text-base text-fg">{{ counts[t.key] }}</span>
        <ChevronRight class="h-5 w-5 text-fg-muted" />
      </RouterLink>
    </div>
  </div>
</template>
