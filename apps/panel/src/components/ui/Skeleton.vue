<script setup lang="ts">
import { cn } from '@/lib/utils';

const props = defineProps<{ class?: string; lines?: number }>();
</script>

<template>
  <div v-if="lines" class="space-y-2" aria-hidden="true">
    <div v-for="i in lines" :key="i" :class="cn('skeleton h-4', i === lines ? 'w-2/3' : 'w-full')" />
  </div>
  <div v-else :class="cn('skeleton h-4 w-full', props.class)" aria-hidden="true" />
</template>
