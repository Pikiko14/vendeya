<script setup lang="ts">
import { formatCOP } from '@vendeya/shared';
import { onMounted, ref } from 'vue';
import PageHeader from '@/components/PageHeader.vue';
import Card from '@/components/ui/Card.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Table from '@/components/ui/Table.vue';
import { notifyError } from '@/lib/notify';
import { platformApi, type Costs } from './api';

const c = ref<Costs | null>(null);
onMounted(async () => {
  try {
    c.value = await platformApi.costs();
  } catch (e) {
    notifyError(e);
  }
});
const usd = (n: number) => `US$ ${n.toLocaleString('es-CO', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
</script>

<template>
  <div class="space-y-6">
    <PageHeader title="Costos por comercio" :description="c ? `Mes ${c.month}: IA en dólares (costo real del proveedor) y WhatsApp en pesos (estimado).` : ''" />
    <Skeleton v-if="!c" class="h-48" />
    <template v-else>
      <Card title="Inteligencia artificial" :padded="false">
        <p v-if="!c.ai.length" class="px-5 py-6 text-sm text-fg-muted">Sin uso de IA este mes.</p>
        <Table v-else caption="Costos de IA" class="mt-4">
          <thead><tr><th>Comercio</th><th class="text-right">Llamadas</th><th class="text-right">Tokens</th><th class="text-right">Créditos</th><th class="text-right">Costo</th></tr></thead>
          <tbody>
            <tr v-for="r in c.ai" :key="r.merchant">
              <td class="font-medium">{{ r.merchant }}</td>
              <td class="text-right tabular-nums">{{ r.calls.toLocaleString('es-CO') }}</td>
              <td class="text-right tabular-nums">{{ r.tokens.toLocaleString('es-CO') }}</td>
              <td class="text-right tabular-nums">{{ (r.credits ?? 0).toLocaleString('es-CO') }}</td>
              <td class="text-right tabular-nums">{{ usd(r.costUsd) }}</td>
            </tr>
          </tbody>
        </Table>
      </Card>
      <Card title="WhatsApp" :padded="false">
        <p v-if="!c.whatsapp.length" class="px-5 py-6 text-sm text-fg-muted">Sin consumo este mes.</p>
        <Table v-else caption="Costos de WhatsApp" class="mt-4">
          <thead><tr><th>Comercio</th><th class="text-right">Servicio</th><th class="text-right">Marketing</th><th class="text-right">Costo estimado</th></tr></thead>
          <tbody>
            <tr v-for="r in c.whatsapp" :key="r.merchant">
              <td class="font-medium">{{ r.merchant }}</td>
              <td class="text-right tabular-nums">{{ (r.serviceMessages ?? 0).toLocaleString('es-CO') }}</td>
              <td class="text-right tabular-nums">{{ (r.templatesMarketing ?? 0).toLocaleString('es-CO') }}</td>
              <td class="text-right tabular-nums">{{ formatCOP(r.estimatedCostCOP ?? 0) }}</td>
            </tr>
          </tbody>
        </Table>
      </Card>
    </template>
  </div>
</template>
