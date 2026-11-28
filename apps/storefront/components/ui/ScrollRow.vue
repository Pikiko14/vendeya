<script setup lang="ts">
import { ChevronLeft, ChevronRight } from 'lucide-vue-next';

/**
 * Carrusel liviano: desplazamiento nativo con scroll-snap (táctil y teclado con flechas sobre la
 * lista enfocable) y botones anterior/siguiente en pantallas medianas. Sin dependencias.
 */
const props = withDefaults(defineProps<{ label: string; edge?: boolean }>(), { edge: true });
const track = ref<HTMLElement | null>(null);
const canPrev = ref(false);
const canNext = ref(true);

function update() {
  const el = track.value;
  if (!el) return;
  canPrev.value = el.scrollLeft > 4;
  canNext.value = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
}
function go(dir: 1 | -1) {
  const el = track.value;
  if (!el) return;
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  el.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: reduce ? 'auto' : 'smooth' });
}
onMounted(() => {
  update();
  window.addEventListener('resize', update, { passive: true });
});
onBeforeUnmount(() => window.removeEventListener('resize', update));
</script>

<template>
  <div class="relative" role="region" aria-roledescription="carrusel" :aria-label="props.label">
    <ul
      ref="track"
      class="vy-track flex gap-3 overflow-x-auto pb-2 sm:gap-4"
      :class="edge && '-mx-4 scroll-px-4 px-4 sm:mx-0 sm:scroll-px-0 sm:px-0'"
      tabindex="0"
      @scroll.passive="update"
    >
      <slot />
    </ul>
    <div class="pointer-events-none absolute inset-y-0 -left-3 -right-3 hidden items-center justify-between sm:flex" :class="!canPrev && !canNext && '!hidden'">
      <button type="button" class="vy-nav pointer-events-auto" :class="!canPrev && 'invisible'" aria-label="Ver anteriores" :disabled="!canPrev" @click="go(-1)">
        <ChevronLeft class="h-5 w-5" aria-hidden="true" />
      </button>
      <button type="button" class="vy-nav pointer-events-auto" :class="!canNext && 'invisible'" aria-label="Ver siguientes" :disabled="!canNext" @click="go(1)">
        <ChevronRight class="h-5 w-5" aria-hidden="true" />
      </button>
    </div>
  </div>
</template>

<style scoped>
.vy-nav {
  display: inline-flex;
  height: 2.75rem;
  width: 2.75rem;
  align-items: center;
  justify-content: center;
  border-radius: 9999px;
  background: rgb(var(--c-bg) / 0.95);
  color: rgb(var(--c-text));
  box-shadow: 0 6px 20px -6px rgb(0 0 0 / 0.35), 0 0 0 1px rgb(var(--c-border));
  transition: transform 0.15s ease;
}
.vy-nav:hover { transform: scale(1.06); }
.vy-nav:active { transform: scale(0.96); }
</style>
