<script setup lang="ts">
import Dialog from './Dialog.vue';

const open = defineModel<boolean>('open', { default: false });
defineProps<{ title?: string; description?: string; size?: 'md' | 'lg' }>();
</script>

<template>
  <Dialog v-model:open="open" variant="sheet" :title="title" :description="description" :size="size ?? 'md'">
    <slot />
    <template v-if="$slots.footer" #footer><slot name="footer" /></template>
  </Dialog>
</template>
