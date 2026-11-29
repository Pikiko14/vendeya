<script setup lang="ts">
import { Pause, Play } from 'lucide-vue-next';
import { marqueeDuration } from '~/utils/visual';

/**
 * Marquesina en CSS puro (translateX en bucle). El contenido real se dibuja UNA vez; la copia que
 * cierra el bucle va con aria-hidden + inert (y el slot recibe `clone` para quitar el tabindex de
 * sus enlaces). Se pausa con el cursor encima, con foco dentro o con el botón visible de pausa. Con
 * prefers-reduced-motion o motion 'none' se convierte en una lista estática envuelta (sin copia).
 */
const props = withDefaults(
  defineProps<{
    count: number;
    speed?: 'slow' | 'normal' | 'fast';
    reverse?: boolean;
    fade?: boolean;
    pausable?: boolean;
    gap?: 'sm' | 'md' | 'lg';
    tag?: 'ul' | 'div';
    listLabel?: string;
    /** Mínimo de elementos por vuelta: con pocos, se repiten (copias ocultas) para no dejar huecos. */
    fill?: number;
  }>(),
  { speed: 'normal', reverse: false, fade: true, pausable: true, gap: 'md', tag: 'ul', listLabel: undefined, fill: 8 },
);
/** Copias extra dentro de cada vuelta (aria-hidden + inert; desaparecen en modo estático). */
const extra = computed(() => Math.max(0, Math.min(5, Math.ceil((props.fill || 0) / Math.max(1, props.count)) - 1)));
const repTag = computed(() => (props.tag === 'ul' ? 'li' : 'div'));
const repInner = computed(() => (props.tag === 'ul' ? 'ul' : 'div'));
const GAPS = { sm: '1rem', md: '2.5rem', lg: '4rem' } as const;
const paused = ref(false);
const style = computed(() => ({ '--vy-mq-dur': `${marqueeDuration(props.count * (extra.value + 1), props.speed)}s`, '--vy-mq-gap': GAPS[props.gap] ?? GAPS.md }));
</script>

<template>
  <div class="relative">
    <div class="vy-mq" :data-reverse="reverse || undefined" :data-fade="fade || undefined" :data-paused="paused || undefined" :style="style">
      <div class="vy-mq-track">
        <component :is="tag" class="vy-mq-group" :aria-label="listLabel">
          <slot :clone="false" />
          <component :is="repTag" v-for="n in extra" :key="n" class="vy-mq-rep contents" aria-hidden="true" inert>
            <component :is="repInner" class="contents"><slot :clone="true" /></component>
          </component>
        </component>
        <component :is="tag" class="vy-mq-group" aria-hidden="true" inert>
          <slot :clone="true" />
          <component :is="repTag" v-for="n in extra" :key="n" class="contents">
            <component :is="repInner" class="contents"><slot :clone="true" /></component>
          </component>
        </component>
      </div>
    </div>
    <button
      v-if="pausable"
      type="button"
      class="vy-mq-pause absolute bottom-1 right-1 z-10 transition hover:scale-105"
      :aria-pressed="paused"
      :aria-label="paused ? 'Reanudar animación' : 'Pausar animación'"
      :title="paused ? 'Reanudar animación' : 'Pausar animación'"
      @click="paused = !paused"
    >
      <Play v-if="paused" class="h-3.5 w-3.5" aria-hidden="true" />
      <Pause v-else class="h-3.5 w-3.5" aria-hidden="true" />
    </button>
  </div>
</template>
