<script setup lang="ts">
const model = defineModel<boolean>({ default: false });
defineProps<{ id?: string; disabled?: boolean; invalid?: boolean }>();
</script>

<template>
  <label class="flex cursor-pointer items-start gap-2.5 text-sm">
    <input
      :id="id"
      v-model="model"
      type="checkbox"
      :disabled="disabled"
      :aria-invalid="invalid || undefined"
      class="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-border text-primary accent-[rgb(var(--primary))] focus-visible:ring-2 focus-visible:ring-ring"
    />
    <span class="text-fg"><slot /></span>
  </label>
</template>
