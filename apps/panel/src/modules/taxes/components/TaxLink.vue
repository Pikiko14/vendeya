<script setup lang="ts">
import { computed } from 'vue';
import { taxLink } from '../api';

/** Enlace que manda el API (`/contabilidad/comprobantes/:id`, `/compras/facturas/:id`…) como ruta del panel. */
const props = defineProps<{ to: string | null | undefined; label?: string }>();
const target = computed(() => taxLink(props.to));
</script>

<template>
  <RouterLink v-if="target" :to="target" class="font-medium text-primary hover:underline" :aria-label="label"><slot /></RouterLink>
  <span v-else><slot /></span>
</template>
