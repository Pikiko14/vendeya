<script setup lang="ts">
import { inject, type Component } from 'vue';
import { useRouter, type RouteLocationRaw } from 'vue-router';
import { cn } from '@/lib/utils';

const props = defineProps<{ icon?: Component; to?: RouteLocationRaw; danger?: boolean; disabled?: boolean; shortcut?: string }>();
const emit = defineEmits<{ select: [] }>();
const close = inject<() => void>('dropdown-close', () => undefined);
const router = useRouter();

function onSelect() {
  if (props.disabled) return;
  close();
  if (props.to) void router.push(props.to);
  emit('select');
}
</script>

<template>
  <button
    type="button"
    role="menuitem"
    tabindex="-1"
    :disabled="disabled"
    :class="
      cn(
        'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm outline-none transition-colors',
        'hover:bg-muted focus:bg-muted disabled:opacity-50',
        danger ? 'text-danger' : 'text-fg',
      )
    "
    @click="onSelect"
  >
    <component :is="icon" v-if="icon" class="h-4 w-4 shrink-0 opacity-80" aria-hidden="true" />
    <span class="flex-1 truncate"><slot /></span>
    <span v-if="shortcut" class="kbd">{{ shortcut }}</span>
  </button>
</template>
