<script setup lang="ts">
import { formatCOP } from '@vendeya/shared';
import { Bot, Clock, ShoppingBag, UserRound } from 'lucide-vue-next';
import { computed, ref, watch } from 'vue';
import PageHeader from '@/components/PageHeader.vue';
import Card from '@/components/ui/Card.vue';
import Select from '@/components/ui/Select.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import { notifyError } from '@/lib/notify';
import { chatApi, type ChatMetrics } from './api';

const days = ref(30);
const m = ref<ChatMetrics | null>(null);
watch(
  days,
  async (d) => {
    m.value = null;
    try {
      m.value = await chatApi.metrics(d);
    } catch (e) {
      notifyError(e, 'No pudimos cargar las métricas');
    }
  },
  { immediate: true },
);
const resolved = computed(() => (m.value ? m.value.resolvedByBot + m.value.resolvedByHuman : 0));
const botShare = computed(() => (resolved.value ? Math.round(((m.value?.resolvedByBot ?? 0) / resolved.value) * 100) : 0));
const maxChannel = computed(() => Math.max(1, ...(m.value?.byChannel.map((c) => c.conversations) ?? [1])));
</script>

<template>
  <div class="page-container max-w-5xl space-y-6">
    <PageHeader title="Métricas del Chat Center" description="Conversaciones por canal, tiempo de primera respuesta y ventas originadas en el chat." :back="{ name: 'chat' }" back-label="Chat">
      <template #actions>
        <Select v-model="days" :options="[{ value: 7, label: 'Últimos 7 días' }, { value: 30, label: 'Últimos 30 días' }, { value: 90, label: 'Últimos 90 días' }]" aria-label="Periodo" class="w-44" />
      </template>
    </PageHeader>
    <div v-if="!m" class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"><Skeleton v-for="i in 4" :key="i" class="h-24" /></div>
    <template v-else>
      <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <p class="flex items-center gap-1.5 text-xs text-fg-muted"><Clock class="h-3.5 w-3.5" aria-hidden="true" /> Primera respuesta promedio</p>
          <p class="mt-1 text-2xl font-semibold tabular-nums">{{ m.avgFirstResponseMinutes.toLocaleString('es-CO') }} <span class="text-sm font-normal text-fg-muted">min</span></p>
        </Card>
        <Card>
          <p class="flex items-center gap-1.5 text-xs text-fg-muted"><Bot class="h-3.5 w-3.5" aria-hidden="true" /> Resueltas por el bot</p>
          <p class="mt-1 text-2xl font-semibold tabular-nums">{{ m.resolvedByBot }} <span class="text-sm font-normal text-fg-muted">({{ botShare }}%)</span></p>
        </Card>
        <Card>
          <p class="flex items-center gap-1.5 text-xs text-fg-muted"><UserRound class="h-3.5 w-3.5" aria-hidden="true" /> Resueltas por agentes</p>
          <p class="mt-1 text-2xl font-semibold tabular-nums">{{ m.resolvedByHuman }}</p>
        </Card>
        <Card>
          <p class="flex items-center gap-1.5 text-xs text-fg-muted"><ShoppingBag class="h-3.5 w-3.5" aria-hidden="true" /> Ventas desde el chat</p>
          <p class="mt-1 text-2xl font-semibold tabular-nums">{{ formatCOP(m.salesFromChat) }}</p>
          <p class="text-xs text-fg-muted">{{ m.ordersFromChat }} pedido(s)</p>
        </Card>
      </div>
      <Card title="Conversaciones por canal">
        <p v-if="!m.byChannel.length" class="text-sm text-fg-muted">Sin conversaciones en el periodo.</p>
        <ul v-else class="space-y-3">
          <li v-for="c in m.byChannel" :key="c.channel?.id ?? 'x'">
            <div class="mb-1 flex justify-between text-sm"><span class="font-medium">{{ c.channel?.name ?? 'Canal eliminado' }}</span><span class="tabular-nums text-fg-muted">{{ c.conversations }}</span></div>
            <div class="h-2 overflow-hidden rounded-full bg-muted"><div class="h-full rounded-full bg-primary" :style="{ width: `${(c.conversations / maxChannel) * 100}%` }" /></div>
          </li>
        </ul>
      </Card>
    </template>
  </div>
</template>
