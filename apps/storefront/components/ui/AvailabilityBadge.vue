<script setup lang="ts">
import { availabilityLabel } from '~/utils/availability';
import type { Availability } from '~/types/api';

const props = defineProps<{ value: Availability | string; onDemandDays?: number | null; quiet?: boolean }>();
const tone = computed(() => availabilityTone(props.value));
</script>

<template>
  <span v-if="!(quiet && value === 'AVAILABLE')" :class="`badge-${tone}`">
    <span class="h-1.5 w-1.5 rounded-full bg-current opacity-70" aria-hidden="true" />
    {{ availabilityLabel(value, onDemandDays) }}
  </span>
</template>
