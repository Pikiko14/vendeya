<script setup lang="ts">
import { computed } from 'vue';
import { passwordStrength } from '@/lib/validation';

const props = defineProps<{ value: string | undefined }>();
const score = computed(() => passwordStrength(props.value ?? ''));
const labels = ['Muy débil', 'Débil', 'Aceptable', 'Buena', 'Excelente'];
const colors = ['bg-danger', 'bg-danger', 'bg-warning', 'bg-success', 'bg-success'];
</script>

<template>
  <div v-if="value" class="flex items-center gap-2" aria-live="polite">
    <div class="flex flex-1 gap-1">
      <span v-for="i in 4" :key="i" :class="['h-1 flex-1 rounded-full transition-colors', i <= score ? colors[score] : 'bg-border']" />
    </div>
    <span class="w-20 text-right text-xs text-fg-muted">{{ labels[score] }}</span>
  </div>
</template>
