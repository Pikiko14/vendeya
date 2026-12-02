<script setup lang="ts">
import Badge from '@/components/ui/Badge.vue';
import { UNVERIFIED_LABEL } from '../api-b';

/** Dato que no se ha confirmado contra la norma oficial (tarifa, calendario, formulario…): lo valida el contador. */
withDefaults(defineProps<{ source?: string | null; text?: string }>(), { source: null, text: UNVERIFIED_LABEL });
</script>

<template>
  <Badge variant="warning" :title="source ? `Fuente: ${source}` : 'Aún no se ha confirmado contra la norma oficial.'" data-testid="unverified">{{ text }}</Badge>
</template>
