<script setup lang="ts">
import { formatCOP, formatDateTime } from '@vendeya/shared';
import { onMounted, ref } from 'vue';
import PageHeader from '@/components/PageHeader.vue';
import Badge from '@/components/ui/Badge.vue';
import Card from '@/components/ui/Card.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import { notifyError } from '@/lib/notify';
import { ALERT_LABELS, platformApi, type PlatformMetrics } from './api';

const m = ref<PlatformMetrics | null>(null);
onMounted(async () => {
  try {
    m.value = await platformApi.metrics();
  } catch (e) {
    notifyError(e, 'No pudimos cargar las métricas');
  }
});
const usd = (n: number) => `US$ ${n.toLocaleString('es-CO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const n = (v: number | null | undefined) => (v ?? 0).toLocaleString('es-CO');
</script>

<template>
  <div class="space-y-6">
    <PageHeader title="Métricas de la plataforma" description="Últimos 30 días, salvo indicación." />
    <div v-if="!m" class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><Skeleton v-for="i in 8" :key="i" class="h-24" /></div>
    <template v-else>
      <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card><p class="text-xs text-fg-muted">Comercios</p><p class="mt-1 text-2xl font-semibold tabular-nums">{{ n(m.merchants) }}</p></Card>
        <Card><p class="text-xs text-fg-muted">MRR</p><p class="mt-1 text-2xl font-semibold tabular-nums">{{ formatCOP(m.mrrCOP) }}</p></Card>
        <Card><p class="text-xs text-fg-muted">GMV (ventas de comercios)</p><p class="mt-1 text-2xl font-semibold tabular-nums">{{ formatCOP(m.gmvLast30DaysCOP) }}</p><p class="text-xs text-fg-muted">{{ n(m.ordersLast30Days) }} pedidos</p></Card>
        <Card><p class="text-xs text-fg-muted">Mensajes</p><p class="mt-1 text-2xl font-semibold tabular-nums">{{ n(m.messagesLast30Days) }}</p></Card>
        <Card><p class="text-xs text-fg-muted">Costo de IA</p><p class="mt-1 text-2xl font-semibold tabular-nums">{{ usd(m.ai.costUsd) }}</p><p class="text-xs text-fg-muted">{{ n(m.ai.calls) }} llamadas · {{ n(m.ai.credits) }} créditos</p></Card>
        <Card><p class="text-xs text-fg-muted">WhatsApp (mes, estimado)</p><p class="mt-1 text-2xl font-semibold tabular-nums">{{ formatCOP(m.whatsapp.estimatedCostCOP ?? 0) }}</p><p class="text-xs text-fg-muted">{{ n(m.whatsapp.serviceMessages) }} servicio · {{ n(m.whatsapp.templatesMarketing) }} marketing</p></Card>
      </div>
      <div class="grid gap-6 lg:grid-cols-2">
        <Card title="Comercios por plan">
          <ul class="space-y-3">
            <li v-for="p in m.byPlan" :key="p.code">
              <div class="mb-1 flex justify-between text-sm"><span>{{ p.name }}</span><span class="tabular-nums text-fg-muted">{{ p.count }}</span></div>
              <div class="h-2 overflow-hidden rounded-full bg-muted"><div class="h-full rounded-full bg-primary" :style="{ width: `${m.merchants ? (p.count / m.merchants) * 100 : 0}%` }" /></div>
            </li>
          </ul>
        </Card>
        <Card title="Alertas recientes" :padded="false">
          <p v-if="!m.recentAlerts.length" class="px-5 py-6 text-sm text-fg-muted">Sin alertas.</p>
          <ul v-else class="mt-4 divide-y divide-border border-t border-border">
            <li v-for="a in m.recentAlerts" :key="a.id" class="flex items-center gap-3 px-5 py-2.5 text-sm">
              <Badge :variant="a.severity === 'HIGH' ? 'danger' : a.severity === 'MEDIUM' ? 'warning' : 'default'">{{ a.severity }}</Badge>
              <span class="min-w-0 flex-1 truncate">{{ ALERT_LABELS[a.type] ?? a.type }}</span>
              <span class="whitespace-nowrap text-xs text-fg-muted">{{ formatDateTime(a.createdAt) }}</span>
            </li>
          </ul>
        </Card>
      </div>
    </template>
  </div>
</template>
