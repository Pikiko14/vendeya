<script setup lang="ts">
import { ChevronLeft, ChevronRight } from 'lucide-vue-next';
import Button from './Button.vue';

const page = defineModel<number>({ required: true });
const props = defineProps<{ pages: number; total: number; pageSize: number }>();

const from = () => (props.total === 0 ? 0 : (page.value - 1) * props.pageSize + 1);
const to = () => Math.min(page.value * props.pageSize, props.total);
</script>

<template>
  <nav class="flex items-center justify-between gap-3 px-1 py-3 text-sm" aria-label="Paginación">
    <p class="text-fg-muted">
      {{ from().toLocaleString('es-CO') }}–{{ to().toLocaleString('es-CO') }} de {{ total.toLocaleString('es-CO') }}
    </p>
    <div class="flex items-center gap-1">
      <Button variant="outline" size="icon-sm" :disabled="page <= 1" aria-label="Página anterior" @click="page--">
        <ChevronLeft class="h-4 w-4" />
      </Button>
      <span class="px-2 tabular-nums text-fg-muted">{{ page }} / {{ pages }}</span>
      <Button variant="outline" size="icon-sm" :disabled="page >= pages" aria-label="Página siguiente" @click="page++">
        <ChevronRight class="h-4 w-4" />
      </Button>
    </div>
  </nav>
</template>
