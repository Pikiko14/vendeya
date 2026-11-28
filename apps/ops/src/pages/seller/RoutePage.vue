<script setup lang="ts">
import { formatCOP, formatDate } from '@vendeya/shared';
import { CalendarDays, ChevronRight, Clock, MapPin, Search, UserPlus, Users } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import { RouterLink } from 'vue-router';
import EmptyState from '@/components/EmptyState.vue';
import SkeletonList from '@/components/SkeletonList.vue';
import { isOnline } from '@/lib/network';
import { bogotaWeekday, routeOfDay, WEEKDAYS } from '@/lib/route';
import { matches, timeAgo } from '@/lib/text';
import { useDataStore } from '@/stores/data';
import { useSyncStore } from '@/stores/sync';

const data = useDataStore();
const sync = useSyncStore();
const tab = ref<'today' | 'all'>('today');
const q = ref('');
const today = WEEKDAYS[bogotaWeekday()];

const todays = computed(() => routeOfDay(data.customers));
const list = computed(() => {
  const base = tab.value === 'today' && !q.value.trim() ? todays.value : data.customers;
  return q.value.trim() ? base.filter((c) => matches(c.search, q.value)) : base;
});
const pendingByCustomer = computed(() => {
  const m = new Map<string, number>();
  for (const e of sync.entries) if (e.kind === 'order') m.set(e.payload.customerId, (m.get(e.payload.customerId) ?? 0) + 1);
  return m;
});
const loading = computed(() => !data.customersAt && (data.refreshing || sync.syncing));
</script>

<template>
  <div class="page">
    <div class="mb-3 flex items-end justify-between gap-2">
      <div>
        <h1 class="text-2xl font-bold">Mi ruta de hoy</h1>
        <p class="flex items-center gap-1 text-sm text-fg-muted"><CalendarDays class="h-4 w-4" /> {{ today }} · {{ todays.length }} clientes</p>
      </div>
      <RouterLink v-if="isOnline" to="/clientes/nuevo" class="btn-secondary min-h-11 px-3 text-sm"><UserPlus class="h-4 w-4" /> Nuevo</RouterLink>
    </div>

    <label class="relative mb-3 block">
      <span class="sr-only">Buscar cliente</span>
      <Search class="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-fg-muted" aria-hidden="true" />
      <input v-model="q" class="input pl-11" type="search" placeholder="Buscar en todos los clientes" enterkeyhint="search" />
    </label>

    <div v-if="!q.trim()" class="mb-3 grid grid-cols-2 gap-1 rounded-xl bg-muted p-1" role="tablist">
      <button role="tab" :aria-selected="tab === 'today'" class="min-h-10 rounded-lg text-sm font-semibold" :class="tab === 'today' ? 'bg-surface shadow-card' : 'text-fg-muted'" @click="tab = 'today'">Hoy ({{ todays.length }})</button>
      <button role="tab" :aria-selected="tab === 'all'" class="min-h-10 rounded-lg text-sm font-semibold" :class="tab === 'all' ? 'bg-surface shadow-card' : 'text-fg-muted'" @click="tab = 'all'">Todos ({{ data.customers.length }})</button>
    </div>

    <p class="mb-3 flex items-center gap-1 text-xs text-fg-muted"><Clock class="h-3.5 w-3.5" /> Datos de {{ timeAgo(data.customersAt) }}<span v-if="data.refreshing"> · actualizando…</span></p>

    <SkeletonList v-if="loading" />
    <EmptyState
      v-else-if="!list.length"
      :icon="Users"
      :title="q.trim() ? 'Sin resultados' : tab === 'today' ? 'No tienes visitas programadas hoy' : 'Aún no hay clientes'"
      :description="q.trim() ? 'Prueba con otro nombre, celular o barrio.' : tab === 'today' ? 'Busca cualquier cliente arriba o revisa la pestaña Todos.' : 'Sincroniza con conexión para descargar tus clientes.'"
    />
    <ul v-else class="space-y-2">
      <li v-for="c in list" :key="c.id">
        <RouterLink :to="`/clientes/${c.id}`" class="card flex items-center gap-3 p-4 active:scale-[0.99]">
          <div class="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary/10 font-bold text-primary">{{ c.name.slice(0, 1).toUpperCase() }}</div>
          <div class="min-w-0 flex-1">
            <p class="truncate font-semibold">{{ c.name }}</p>
            <p class="flex items-center gap-1 truncate text-sm text-fg-muted">
              <MapPin v-if="c.neighborhood" class="h-3.5 w-3.5 shrink-0" />{{ c.neighborhood ?? 'Sin barrio' }}
              <span v-if="c.lastOrderAt"> · últ. {{ formatDate(c.lastOrderAt) }}</span>
            </p>
            <p class="mt-0.5 flex flex-wrap gap-1 text-xs">
              <span v-if="c.avgTicket" class="chip bg-muted text-fg-muted">Ticket {{ formatCOP(c.avgTicket) }}</span>
              <span v-if="c.priceListId && data.priceListById.get(c.priceListId)" class="chip bg-primary/10 text-primary">{{ data.priceListById.get(c.priceListId)!.name }}</span>
              <span v-if="pendingByCustomer.get(c.id)" class="chip bg-accent/15 text-accent">{{ pendingByCustomer.get(c.id) }} en cola</span>
            </p>
          </div>
          <ChevronRight class="h-5 w-5 shrink-0 text-fg-muted" />
        </RouterLink>
      </li>
    </ul>
  </div>
</template>
