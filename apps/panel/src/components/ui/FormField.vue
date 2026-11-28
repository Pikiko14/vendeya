<script setup lang="ts">
defineProps<{
  label?: string;
  for?: string;
  error?: string | null;
  hint?: string;
  required?: boolean;
  optional?: boolean;
}>();
</script>

<template>
  <div class="space-y-1.5">
    <div v-if="label" class="flex items-baseline justify-between gap-2">
      <label :for="$props.for" class="text-[13px] font-medium text-fg">
        {{ label }}<span v-if="required" class="ml-0.5 text-danger" aria-hidden="true">*</span>
      </label>
      <span v-if="optional" class="text-xs text-fg-muted">Opcional</span>
      <slot name="label-extra" />
    </div>
    <slot />
    <p v-if="error" :id="$props.for ? `${$props.for}-error` : undefined" class="text-xs text-danger" role="alert">{{ error }}</p>
    <p v-else-if="hint" class="text-xs text-fg-muted">{{ hint }}</p>
  </div>
</template>
