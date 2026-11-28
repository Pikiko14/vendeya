<script setup lang="ts">
import { computed } from 'vue';
import { cn, initials } from '@/lib/utils';

const props = withDefaults(defineProps<{ name?: string | null; size?: 'sm' | 'md' | 'lg'; square?: boolean }>(), { size: 'md' });

const palette = ['bg-indigo-500', 'bg-emerald-500', 'bg-amber-500', 'bg-rose-500', 'bg-sky-500', 'bg-violet-500', 'bg-teal-500'];
const color = computed(() => {
  const s = props.name ?? '';
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return palette[h % palette.length];
});
const sizes = { sm: 'h-7 w-7 text-[11px]', md: 'h-8 w-8 text-xs', lg: 'h-10 w-10 text-sm' };
</script>

<template>
  <span
    :class="cn('inline-flex shrink-0 select-none items-center justify-center font-semibold text-white', color, sizes[size], square ? 'rounded-lg' : 'rounded-full')"
    aria-hidden="true"
  >
    {{ initials(name) }}
  </span>
</template>
