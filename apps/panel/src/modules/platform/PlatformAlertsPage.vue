<script setup lang="ts">
import { formatDateTime } from '@vendeya/shared';
import { ChevronLeft, ChevronRight, ShieldCheck } from 'lucide-vue-next';
import { ref, watch } from 'vue';
import PageHeader from '@/components/PageHeader.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import { notifyError } from '@/lib/notify';
import { ALERT_LABELS, platformApi, type Alert } from './api';

const page = ref(1);
const items = ref<Alert[] | null>(null);
watch(
  page,
  async (p) => {
    items.value = null;
    try {
      items.value = await platformApi.alerts({ page: p, pageSize: 30 });
    } catch (e) {
      notifyError(e);
      items.value = [];
    }
  },
  { immediate: true },
);
const detail = (d: Record<string, unknown> | null) => (d ? Object.entries(d).map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`).join(' · ') : '');
</script>

<template>
  <div>
    <PageHeader title="Alertas de seguridad" description="Eventos anómalos: fallos de login, picos de pedidos públicos, ajustes de stock grandes, consumo de WhatsApp." />
    <Card :padded="false">
      <div v-if="!items" class="space-y-2 p-4"><Skeleton v-for="i in 6" :key="i" class="h-10" /></div>
      <EmptyState v-else-if="!items.length" :icon="ShieldCheck" title="Sin alertas" />
      <ul v-else class="divide-y divide-border">
        <li v-for="a in items" :key="a.id" class="flex items-start gap-3 px-5 py-3">
          <Badge :variant="a.severity === 'HIGH' ? 'danger' : a.severity === 'MEDIUM' ? 'warning' : 'default'">{{ a.severity }}</Badge>
          <div class="min-w-0 flex-1">
            <p class="text-sm font-medium text-fg">{{ ALERT_LABELS[a.type] ?? a.type }}</p>
            <p class="truncate font-mono text-xs text-fg-muted" :title="detail(a.details)">{{ detail(a.details) }}</p>
          </div>
          <span class="whitespace-nowrap text-xs text-fg-muted">{{ formatDateTime(a.createdAt) }}</span>
        </li>
      </ul>
      <div class="flex justify-end gap-1 border-t border-border p-3">
        <Button variant="outline" size="icon-sm" :disabled="page <= 1" aria-label="Página anterior" @click="page--"><ChevronLeft class="h-4 w-4" /></Button>
        <Button variant="outline" size="icon-sm" :disabled="(items?.length ?? 0) < 30" aria-label="Página siguiente" @click="page++"><ChevronRight class="h-4 w-4" /></Button>
      </div>
    </Card>
  </div>
</template>
