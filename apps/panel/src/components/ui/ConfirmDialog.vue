<script setup lang="ts">
import { computed } from 'vue';
import { confirmState, settleConfirm } from '@/composables/useConfirm';
import Button from './Button.vue';
import Dialog from './Dialog.vue';

const open = computed({
  get: () => confirmState.open,
  set: (v: boolean) => {
    if (!v) settleConfirm(false);
  },
});
</script>

<template>
  <Dialog v-model:open="open" :title="confirmState.options.title" size="sm">
    <p v-if="confirmState.options.description" class="text-sm text-fg-muted">{{ confirmState.options.description }}</p>
    <template #footer>
      <Button variant="outline" @click="settleConfirm(false)">{{ confirmState.options.cancelLabel ?? 'Cancelar' }}</Button>
      <Button :variant="confirmState.options.danger ? 'danger' : 'primary'" data-autofocus @click="settleConfirm(true)">
        {{ confirmState.options.confirmLabel ?? 'Confirmar' }}
      </Button>
    </template>
  </Dialog>
</template>
