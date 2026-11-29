<script setup lang="ts">
/** Cuenta regresiva (se calcula solo en el navegador para evitar desajustes de hidratación). */
const props = withDefaults(defineProps<{ endsAt: string | null | undefined; prefix?: string; endedLabel?: string; compact?: boolean }>(), {
  prefix: 'Termina en',
  endedLabel: 'Oferta finalizada',
  compact: false,
});
const emit = defineEmits<{ done: [] }>();
const now = ref<number | null>(null);
let timer: ReturnType<typeof setInterval> | undefined;

const end = computed(() => (props.endsAt ? new Date(props.endsAt).getTime() : NaN));
const parts = computed(() => {
  if (now.value === null || !Number.isFinite(end.value)) return null;
  const diff = Math.max(0, end.value - now.value);
  const s = Math.floor(diff / 1000);
  return { d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600), m: Math.floor((s % 3600) / 60), s: s % 60, over: diff <= 0 };
});
const pad = (n: number) => String(n).padStart(2, '0');

onMounted(() => {
  now.value = Date.now();
  timer = setInterval(() => {
    now.value = Date.now();
    if (parts.value?.over) {
      clearInterval(timer);
      emit('done');
    }
  }, 1000);
});
onBeforeUnmount(() => clearInterval(timer));
</script>

<template>
  <span v-if="parts && !parts.over" class="inline-flex items-center gap-1.5 tabular-nums" role="timer" aria-live="off">
    <span class="text-xs font-medium uppercase tracking-wide opacity-80">{{ prefix }}</span>
    <span class="font-bold">
      <template v-if="parts.d > 0">{{ parts.d }}d </template>{{ pad(parts.h) }}:{{ pad(parts.m) }}<template v-if="!compact">:{{ pad(parts.s) }}</template>
    </span>
  </span>
  <span v-else-if="parts?.over" class="text-xs font-semibold">{{ endedLabel }}</span>
</template>
