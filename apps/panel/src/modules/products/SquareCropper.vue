<script setup lang="ts">
import { Minus, Plus } from 'lucide-vue-next';
import { computed, ref, watch } from 'vue';
import { clampCrop, coverScale, CROP_MAX_ZOOM, cropRect, initialCrop, panBy, renderCrop, zoomTo, type CropState } from './crop';

/**
 * Encuadre cuadrado liviano: arrastra para mover y usa el control de zoom (o la rueda / teclado).
 * `exportBlob()` devuelve el recorte cuadrado (≥ 800 px, WebP o JPEG, ≤ 5 MB).
 */
const props = withDefaults(defineProps<{ img: HTMLImageElement; src: string; viewport?: number; alt?: string }>(), { viewport: 280, alt: 'Imagen a recortar' });

const nat = computed(() => ({ w: props.img.naturalWidth || 1, h: props.img.naturalHeight || 1 }));
const state = ref<CropState>(initialCrop(nat.value.w, nat.value.h, props.viewport));
watch(
  () => props.src,
  () => (state.value = initialCrop(nat.value.w, nat.value.h, props.viewport)),
);

const scale = computed(() => coverScale(nat.value.w, nat.value.h, props.viewport) * state.value.zoom);
/** Estilo de la imagen dentro de un visor de `size` px (el editor o las miniaturas de vista previa). */
function imgStyle(size: number) {
  const f = size / props.viewport;
  return {
    width: `${nat.value.w * scale.value * f}px`,
    height: `${nat.value.h * scale.value * f}px`,
    transform: `translate(${state.value.x * f}px, ${state.value.y * f}px)`,
  };
}

const zoom = computed({
  get: () => state.value.zoom,
  set: (z: number) => (state.value = zoomTo(state.value, Number(z), nat.value.w, nat.value.h, props.viewport)),
});

let drag: { id: number; x: number; y: number } | null = null;
function onDown(e: PointerEvent) {
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
  (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
}
function onMove(e: PointerEvent) {
  if (!drag || drag.id !== e.pointerId) return;
  state.value = panBy(state.value, e.clientX - drag.x, e.clientY - drag.y, nat.value.w, nat.value.h, props.viewport);
  drag = { ...drag, x: e.clientX, y: e.clientY };
}
function onUp() {
  drag = null;
}
function onWheel(e: WheelEvent) {
  const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
  const next = state.value.zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08);
  state.value = zoomTo(state.value, next, nat.value.w, nat.value.h, props.viewport, e.clientX - box.left, e.clientY - box.top);
}
function onKey(e: KeyboardEvent) {
  const step = e.shiftKey ? 40 : 10;
  const moves: Record<string, [number, number]> = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
  if (moves[e.key]) {
    e.preventDefault();
    state.value = panBy(state.value, moves[e.key]![0], moves[e.key]![1], nat.value.w, nat.value.h, props.viewport);
  } else if (e.key === '+' || e.key === '=') zoom.value = state.value.zoom + 0.1;
  else if (e.key === '-') zoom.value = state.value.zoom - 0.1;
}

async function exportBlob(): Promise<Blob> {
  return renderCrop(props.img, cropRect(clampCrop(state.value, nat.value.w, nat.value.h, props.viewport), nat.value.w, nat.value.h, props.viewport));
}
defineExpose({ exportBlob, state });
</script>

<template>
  <div class="flex flex-col items-center gap-3 sm:flex-row sm:items-start">
    <div class="space-y-2">
      <div
        class="relative cursor-grab touch-none select-none overflow-hidden rounded-xl bg-muted outline-none ring-offset-2 ring-offset-bg focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing"
        :style="{ width: `${viewport}px`, height: `${viewport}px` }"
        tabindex="0"
        role="application"
        aria-label="Encuadre de la imagen. Arrastra o usa las flechas para mover; + y − para acercar o alejar."
        data-testid="crop-viewport"
        @pointerdown="onDown"
        @pointermove="onMove"
        @pointerup="onUp"
        @pointercancel="onUp"
        @wheel.prevent="onWheel"
        @keydown="onKey"
      >
        <img :src="src" :alt="alt" draggable="false" class="pointer-events-none absolute left-0 top-0 max-w-none" :style="imgStyle(viewport)" />
        <!-- Guías de tercios -->
        <div class="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3" aria-hidden="true">
          <span v-for="i in 9" :key="i" class="border border-white/25" />
        </div>
      </div>
      <div class="flex items-center gap-2" :style="{ width: `${viewport}px` }">
        <button type="button" class="rounded-md p-1 text-fg-muted hover:bg-muted" aria-label="Alejar" @click="zoom = zoom - 0.25"><Minus class="h-4 w-4" /></button>
        <input v-model.number="zoom" type="range" min="1" :max="CROP_MAX_ZOOM" step="0.01" class="flex-1 accent-[rgb(var(--primary))]" aria-label="Zoom" />
        <button type="button" class="rounded-md p-1 text-fg-muted hover:bg-muted" aria-label="Acercar" @click="zoom = zoom + 0.25"><Plus class="h-4 w-4" /></button>
      </div>
    </div>
    <div class="space-y-2 text-center sm:text-left">
      <p class="text-xs font-medium text-fg-muted">Así se verá</p>
      <div class="flex gap-3">
        <div v-for="shape in ['rounded-full', 'rounded-lg']" :key="shape" class="relative h-16 w-16 overflow-hidden bg-muted" :class="shape" aria-hidden="true">
          <img :src="src" alt="" class="absolute left-0 top-0 max-w-none" :style="imgStyle(64)" />
        </div>
      </div>
    </div>
  </div>
</template>
