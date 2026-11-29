<script setup lang="ts">
import { ArrowLeft, ArrowRight } from 'lucide-vue-next';
import { scrollProgress } from '~/utils/visual';
import type { ProductCard } from '~/types/api';

/**
 * Carril de tarjetas grandes a sangre (scroll-snap nativo, táctil y con flechas del teclado sobre la
 * lista enfocable), botones anterior/siguiente y barra de progreso del desplazamiento. Sin
 * dependencias; el progreso se calcula con un listener pasivo (solo transform en la barra).
 */
const props = withDefaults(defineProps<{ items: ProductCard[]; label: string; ratio?: string; eagerFirst?: number }>(), { ratio: '4/5', eagerFirst: 0 });
const track = ref<HTMLElement | null>(null);
const progress = ref(0);
const canPrev = ref(false);
const canNext = ref(true);
let frame = 0;

function update() {
  frame = 0;
  const el = track.value;
  if (!el) return;
  progress.value = scrollProgress(el.scrollLeft, el.scrollWidth, el.clientWidth);
  canPrev.value = el.scrollLeft > 4;
  canNext.value = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
}
const onScroll = () => {
  if (!frame) frame = requestAnimationFrame(update);
};
function go(dir: 1 | -1) {
  const el = track.value;
  if (!el) return;
  const first = el.querySelector('li');
  const step = first ? first.getBoundingClientRect().width + 16 : el.clientWidth * 0.8;
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  el.scrollBy({ left: dir * step, behavior: reduce ? 'auto' : 'smooth' });
}
onMounted(() => {
  update();
  window.addEventListener('resize', onScroll, { passive: true });
});
onBeforeUnmount(() => {
  window.removeEventListener('resize', onScroll);
  if (frame) cancelAnimationFrame(frame);
});
const bar = computed(() => ({ transform: `scaleX(${Math.max(0.06, props.items.length ? progress.value : 0).toFixed(3)})` }));
</script>

<template>
  <div class="vy-reveal" role="region" aria-roledescription="carrusel" :aria-label="label">
    <ul ref="track" class="vy-rail vy-track vy-rail-bleed flex gap-4 overflow-x-auto pb-3" tabindex="0" @scroll.passive="onScroll">
      <li v-for="(p, i) in items" :key="p.id" class="w-[80%] shrink-0 sm:w-[44%] lg:w-[min(32%,25rem)]">
        <ProductTile :product="p" size="lg" :ratio="ratio" :eager="i < eagerFirst" sizes="(max-width: 640px) 80vw, (max-width: 1024px) 44vw, 400px" />
      </li>
    </ul>
    <div v-if="items.length > 1" class="wrap mt-4 flex items-center gap-4">
      <div class="vy-progress flex-1" aria-hidden="true"><span :style="bar" /></div>
      <div class="flex gap-2">
        <button type="button" class="vy-rail-btn" aria-label="Ver anteriores" :disabled="!canPrev" @click="go(-1)"><ArrowLeft class="h-5 w-5" aria-hidden="true" /></button>
        <button type="button" class="vy-rail-btn" aria-label="Ver siguientes" :disabled="!canNext" @click="go(1)"><ArrowRight class="h-5 w-5" aria-hidden="true" /></button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.vy-rail-btn {
  display: inline-flex;
  height: 2.75rem;
  width: 2.75rem;
  align-items: center;
  justify-content: center;
  border-radius: 9999px;
  color: rgb(var(--c-text));
  box-shadow: inset 0 0 0 1px rgb(var(--c-text) / 0.22);
  transition: background-color 0.2s, color 0.2s, transform 0.2s var(--ease-out), opacity 0.2s;
}
.vy-rail-btn:hover:not(:disabled) { background: rgb(var(--c-text)); color: rgb(var(--c-bg)); }
.vy-rail-btn:active:not(:disabled) { transform: scale(0.94); }
.vy-rail-btn:disabled { opacity: 0.35; cursor: default; }
</style>
