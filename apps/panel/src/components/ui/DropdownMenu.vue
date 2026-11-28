<script setup lang="ts">
import { nextTick, onBeforeUnmount, provide, ref, useId, watch } from 'vue';
import { cn } from '@/lib/utils';

const props = withDefaults(defineProps<{ align?: 'start' | 'end'; side?: 'bottom' | 'top'; label?: string; class?: string }>(), {
  align: 'end',
  side: 'bottom',
});

const open = ref(false);
const root = ref<HTMLElement | null>(null);
const menu = ref<HTMLElement | null>(null);
const menuId = useId();

function items() {
  return Array.from(menu.value?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? []);
}

function close(focusTrigger = false) {
  open.value = false;
  if (focusTrigger) root.value?.querySelector<HTMLElement>('[data-dropdown-trigger] button, [data-dropdown-trigger]')?.focus();
}

provide('dropdown-close', () => close(true));

function toggle() {
  open.value = !open.value;
}

function onDocClick(e: MouseEvent) {
  if (root.value && !root.value.contains(e.target as Node)) close();
}

function onKey(e: KeyboardEvent) {
  const list = items();
  const idx = list.indexOf(document.activeElement as HTMLElement);
  if (e.key === 'Escape') {
    e.preventDefault();
    close(true);
  } else if (e.key === 'ArrowDown') {
    e.preventDefault();
    list[(idx + 1) % list.length]?.focus();
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    list[(idx - 1 + list.length) % list.length]?.focus();
  } else if (e.key === 'Tab') {
    close();
  }
}

watch(open, async (v) => {
  if (v) {
    document.addEventListener('mousedown', onDocClick);
    await nextTick();
    items()[0]?.focus();
  } else {
    document.removeEventListener('mousedown', onDocClick);
  }
});

onBeforeUnmount(() => document.removeEventListener('mousedown', onDocClick));
</script>

<template>
  <div ref="root" class="relative inline-block text-left" @keydown="onKey">
    <div data-dropdown-trigger :aria-expanded="open" :aria-controls="menuId" @click="toggle" @keydown.down.prevent="open = true">
      <slot name="trigger" :open="open" />
    </div>
    <Transition
      enter-active-class="transition duration-100 ease-out"
      enter-from-class="opacity-0 scale-95"
      leave-active-class="transition duration-75 ease-in"
      leave-to-class="opacity-0 scale-95"
    >
      <div
        v-if="open"
        :id="menuId"
        ref="menu"
        role="menu"
        :aria-label="label"
        :class="
          cn(
            'absolute z-40 min-w-[13rem] overflow-hidden rounded-xl border border-border bg-surface p-1 shadow-pop',
            props.align === 'end' ? 'right-0 origin-top-right' : 'left-0 origin-top-left',
            props.side === 'bottom' ? 'mt-1.5 top-full' : 'mb-1.5 bottom-full',
            props.class,
          )
        "
      >
        <slot />
      </div>
    </Transition>
  </div>
</template>
