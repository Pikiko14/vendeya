<script setup lang="ts">
import { formatCOP } from '@vendeya/shared';
import { saleUnitPrice } from '@/pos/logic';
import { checkAdd, stockText } from '@/pos/stock';
import type { CartLine, PosProduct, PosSaleUnit } from '@/pos/types';
import { usePosStore } from '@/stores/pos';
import PosModal from './PosModal.vue';

/** Elige variante (talla, color…) y unidad de venta (unidad, paca x12…) de un producto. */
const props = defineProps<{ title: string; variants: PosProduct[]; lines?: CartLine[] }>();
const emit = defineEmits<{ close: []; pick: [p: PosProduct, unit: PosSaleUnit | null] }>();
const pos = usePosStore();
/** Una unidad de venta se deshabilita si agregarla supera el disponible (salvo bajo pedido o sobreventa permitida). */
const blocked = (v: PosProduct, u: PosSaleUnit | null) => !checkAdd(v, u, 1, props.lines ?? [], pos.stockRules).ok;
</script>

<template>
  <PosModal :title="title" size="md" @close="emit('close')">
    <div class="space-y-3">
      <div v-for="v in variants" :key="v.variantId" class="rounded-xl border border-border p-3">
        <div class="mb-2 flex items-baseline justify-between gap-2">
          <p class="font-semibold">{{ v.variantTitle || v.name }}</p>
          <p class="text-xs" :class="blocked(v, null) ? 'text-danger' : 'text-fg-muted'">{{ v.sku }}<template v-if="stockText(v)"> · {{ stockText(v) }}</template></p>
        </div>
        <div class="flex flex-wrap gap-2">
          <button class="btn-secondary min-h-11 flex-col gap-0 px-4 leading-tight" :disabled="blocked(v, null)" @click="emit('pick', v, null)">
            <span class="text-sm">Unidad</span><span class="text-xs font-bold text-primary">{{ formatCOP(v.price) }}</span>
          </button>
          <button v-for="u in v.saleUnits" :key="u.id" class="btn-secondary min-h-11 flex-col gap-0 px-4 leading-tight" :disabled="blocked(v, u)" :title="blocked(v, u) ? 'Sin existencias suficientes' : ''" @click="emit('pick', v, u)">
            <span class="text-sm">{{ u.name }} ×{{ u.factor }}</span><span class="text-xs font-bold text-primary">{{ formatCOP(saleUnitPrice(v, u)) }}</span>
          </button>
        </div>
      </div>
    </div>
  </PosModal>
</template>
