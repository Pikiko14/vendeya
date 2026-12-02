<script setup lang="ts">
import type { PeriodFrequency, TaxObligation } from '@vendeya/shared';
import { ChevronLeft, ChevronRight } from 'lucide-vue-next';
import { computed } from 'vue';
import Button from '@/components/ui/Button.vue';
import Select from '@/components/ui/Select.vue';
import { nextTaxPeriod, periodOptions, previousTaxPeriod } from '../api';

/** Elegir periodo: flechas (anterior / siguiente) y lista de los periodos del año y el anterior. */
const model = defineModel<string>({ required: true });
const props = defineProps<{ obligation: TaxObligation; periodicity?: PeriodFrequency | null; id?: string }>();
const options = computed(() => periodOptions(props.obligation, model.value, props.periodicity));
const prev = computed(() => previousTaxPeriod(model.value));
const next = computed(() => {
  const n = nextTaxPeriod(model.value);
  return n && options.value.some((o) => o.value === n) ? n : null;
});
</script>

<template>
  <div class="flex items-center gap-1" role="group" aria-label="Periodo">
    <Button variant="outline" size="icon-sm" :disabled="!prev" aria-label="Periodo anterior" @click="prev && (model = prev)"><ChevronLeft class="h-4 w-4" aria-hidden="true" /></Button>
    <Select :id="id ?? `tax-period-${obligation}`" v-model="model" :options="options" aria-label="Elegir periodo" class="min-w-[12rem]" />
    <Button variant="outline" size="icon-sm" :disabled="!next" aria-label="Periodo siguiente" @click="next && (model = next)"><ChevronRight class="h-4 w-4" aria-hidden="true" /></Button>
  </div>
</template>
