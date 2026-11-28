<script setup lang="ts">
import { cn } from '@/lib/utils';

const props = withDefaults(defineProps<{ title?: string; description?: string; class?: string; padded?: boolean }>(), { padded: true });
</script>

<template>
  <section :class="cn('rounded-xl border border-border bg-surface shadow-card', props.class)">
    <header v-if="title || $slots.header || $slots.actions" class="flex flex-wrap items-start justify-between gap-3 px-5 pt-5">
      <slot name="header">
        <div class="min-w-0">
          <h3 class="text-[15px] font-semibold text-fg">{{ title }}</h3>
          <p v-if="description" class="mt-0.5 text-sm text-fg-muted">{{ description }}</p>
        </div>
      </slot>
      <div v-if="$slots.actions" class="flex items-center gap-2"><slot name="actions" /></div>
    </header>
    <div :class="padded ? 'p-5' : ''">
      <slot />
    </div>
    <footer v-if="$slots.footer" class="flex flex-wrap items-center justify-end gap-2 rounded-b-xl border-t border-border bg-muted/40 px-5 py-3">
      <slot name="footer" />
    </footer>
  </section>
</template>
