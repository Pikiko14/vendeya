<script setup lang="ts">
import { focalFromPoint } from './editor';

/**
 * Punto focal de una imagen recortada («cubrir»): clic sobre la miniatura (o flechas del teclado)
 * para elegir qué parte de la foto se mantiene visible. Valores 0-100 %.
 */
const props = defineProps<{ url?: string | null; x?: number; y?: number; label?: string }>();
const emit = defineEmits<{ change: [v: { focalX: number; focalY: number }] }>();

function onClick(e: MouseEvent) {
  const el = e.currentTarget as HTMLElement;
  emit('change', focalFromPoint(e.clientX, e.clientY, el.getBoundingClientRect()));
}
function onKey(e: KeyboardEvent) {
  const step = e.shiftKey ? 10 : 5;
  let x = props.x ?? 50;
  let y = props.y ?? 50;
  if (e.key === 'ArrowLeft') x -= step;
  else if (e.key === 'ArrowRight') x += step;
  else if (e.key === 'ArrowUp') y -= step;
  else if (e.key === 'ArrowDown') y += step;
  else return;
  e.preventDefault();
  emit('change', { focalX: Math.max(0, Math.min(100, x)), focalY: Math.max(0, Math.min(100, y)) });
}
</script>

<template>
  <div>
    <p class="mb-1 text-xs font-medium text-fg">{{ label ?? 'Punto focal' }}</p>
    <div
      class="relative w-full cursor-crosshair overflow-hidden rounded-lg border border-border bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      role="slider"
      tabindex="0"
      :aria-label="`${label ?? 'Punto focal'}: horizontal ${x ?? 50} %, vertical ${y ?? 50} %`"
      :aria-valuenow="x ?? 50"
      aria-valuemin="0"
      aria-valuemax="100"
      data-focal
      @click="onClick"
      @keydown="onKey"
    >
      <img v-if="url" :src="url" alt="" class="block h-auto w-full select-none" draggable="false" />
      <div v-else class="h-24" />
      <span
        class="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-primary shadow-[0_0_0_2px_rgba(0,0,0,0.45)]"
        :style="{ left: `${x ?? 50}%`, top: `${y ?? 50}%` }"
        data-focal-dot
      />
    </div>
    <p class="mt-1 text-xs text-fg-muted">Haz clic en la parte más importante de la foto: al recortar, esa zona siempre se verá.</p>
  </div>
</template>
