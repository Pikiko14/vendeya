<script setup lang="ts">
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-vue-next';
import { sectionVariant } from '@vendeya/shared';
import type { StoreInfo, StoreSection } from '~/types/api';

/**
 * Banner de imagen / carrusel (imageBanner). SOLO imágenes: nunca se dibuja texto encima (los banners
 * del comercio suelen traer su propio texto). Ajuste por banner (utils/banner.ts):
 *  - natural: a todo lo ancho con alto automático (nunca recorta) · cover: alto por dispositivo +
 *    punto focal · contain: completa, con franjas del fondo de la sección.
 * <picture> con imagen móvil opcional, ancho/alto explícitos (sin CLS) y carga diferida salvo el
 * primer banner de la primera sección (eager + fetchpriority=high: suele ser el LCP).
 * Enlace opcional (productos, producto, categoría, URL externa re-validada, WhatsApp); sin enlace la
 * imagen va sola. Carrusel: pista con scroll-snap (deslizable), flechas y puntos opcionales,
 * teclado (← →), región con aria-roledescription="carrusel" y "Banner N de M"; avance automático solo
 * si el comercio lo activó, nunca con reduced motion / motion none, pausado al pasar el cursor, con
 * el foco dentro o la pestaña oculta, y con botón visible de pausa/reproducción.
 * Sin banners no se dibuja nada (en la vista previa, un aviso para poder seleccionarla).
 */
const props = withDefaults(defineProps<{ section: StoreSection; store: StoreInfo; priority?: boolean }>(), { priority: false });
const pv = usePreviewAttrs();
const theme = useStoreTheme();
const { to } = useStoreLinks();

const slides = computed(() => normalizeSlides(props.section.slides));
const opts = computed(() => bannerOptions(props.section.banner));
const carousel = computed(() => sectionVariant(props.section) === 'carousel' && slides.value.length > 1);
const waHref = computed(() => waLink(props.store.whatsappPhone, `Hola ${props.store.name}, vi su catálogo y quiero hacer un pedido.`));
const categorySlugs = computed(() => props.store.categories.map((c) => c.slug));
const NuxtLinkC = resolveComponent('NuxtLink');
/** Banner listo para dibujar: enlace (o ninguno) y caja (alto/ajuste/punto focal/radio). */
const items = computed(() =>
  slides.value.map((s) => {
    const link = bannerLink(s, { to, waHref: waHref.value, categories: categorySlugs.value });
    const box = bannerBox(s.fit, opts.value, s.focalX, s.focalY);
    const tag = link ? (link.internal ? NuxtLinkC : 'a') : 'div';
    const attrs: Record<string, string | undefined> = { ...box.attrs };
    if (link?.internal) attrs.to = link.href;
    else if (link) {
      attrs.href = link.href;
      if (link.external) {
        attrs.target = '_blank';
        attrs.rel = 'noopener noreferrer nofollow';
        attrs['aria-label'] = `${s.alt} (se abre en otra pestaña)`;
      }
    }
    return { ...s, link, tag, attrs, style: box.style, eager: props.priority && s.index === 0 };
  }),
);
const gapClass = computed(() => BANNER_GAP_CLASS[opts.value.gap] ?? '');
const label = computed(() => props.section.title || 'Banners');
const regionId = `bn-${props.section.id}`;

// ─────────── Carrusel ───────────
const track = ref<HTMLElement | null>(null);
const current = ref(0);
const count = computed(() => slides.value.length);
const reducedMotion = ref(false);
const userPaused = ref(false);
const hovering = ref(false);
const focusWithin = ref(false);
const pageHidden = ref(false);
const autoplayOn = computed(() => carousel.value && carouselAutoplay(opts.value, count.value, theme.value.tokens.motion, reducedMotion.value));
const running = computed(() => autoplayOn.value && !userPaused.value && !hovering.value && !focusWithin.value && !pageHidden.value);

function go(i: number, smooth = true) {
  const el = track.value;
  if (!el || !count.value) return;
  const idx = wrapIndex(i, count.value);
  current.value = idx;
  el.scrollTo({ left: idx * el.clientWidth, behavior: smooth && !reducedMotion.value ? 'smooth' : 'auto' });
}
const next = () => go(current.value + 1);
const prev = () => go(current.value - 1);

let raf = 0;
function onScroll() {
  if (raf) return;
  raf = requestAnimationFrame(() => {
    raf = 0;
    const el = track.value;
    if (!el || !el.clientWidth) return;
    current.value = wrapIndex(Math.round(el.scrollLeft / el.clientWidth), count.value);
  });
}
function onKey(e: KeyboardEvent) {
  if (e.key === 'ArrowRight') {
    e.preventDefault();
    next();
  } else if (e.key === 'ArrowLeft') {
    e.preventDefault();
    prev();
  }
}
function onFocusOut(e: FocusEvent) {
  const root = e.currentTarget as HTMLElement | null;
  focusWithin.value = !!root && !!e.relatedTarget && root.contains(e.relatedTarget as Node);
}

let timer: ReturnType<typeof setInterval> | null = null;
function stop() {
  if (timer) clearInterval(timer);
  timer = null;
}
watch(
  [running, () => opts.value.intervalMs],
  ([on]) => {
    stop();
    if (on && import.meta.client) timer = setInterval(next, carouselInterval(opts.value.intervalMs));
  },
);

let mq: MediaQueryList | null = null;
const onMq = () => (reducedMotion.value = !!mq?.matches);
const onVisibility = () => (pageHidden.value = document.visibilityState === 'hidden');
onMounted(() => {
  mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  onMq();
  mq.addEventListener?.('change', onMq);
  onVisibility();
  document.addEventListener('visibilitychange', onVisibility);
  if (running.value) timer = setInterval(next, carouselInterval(opts.value.intervalMs));
});
onBeforeUnmount(() => {
  stop();
  if (raf) cancelAnimationFrame(raf);
  mq?.removeEventListener?.('change', onMq);
  document.removeEventListener('visibilitychange', onVisibility);
});
</script>

<template>
  <SectionShell
    v-if="slides.length || pv.on.value"
    :section="section"
    :labelledby="false"
    :label="section.title || 'Banner de imagen'"
    class="vy-imgbanner"
    :data-variant="carousel ? 'carousel' : 'single'"
  >
    <p v-if="!slides.length" class="wrap py-12 text-center text-sm text-muted">Agrega al menos un banner con imagen para mostrar esta sección.</p>

    <!-- Banner único (o varios uno debajo de otro si la variante es "single") -->
    <div v-else-if="!carousel" :class="gapClass">
      <div :class="opts.gap !== 'none' && 'flex flex-col gap-3 sm:gap-4'">
        <div v-for="s in items" :key="s.id" v-bind="{ ...pv.field(`slides.${s.index}`), ...pv.item(s.index) }">
          <component :is="s.tag" v-bind="s.attrs" class="vy-bn-media block" :class="s.link && 'vy-bn-link'" :style="s.style">
            <picture>
              <source v-if="s.srcMobile" media="(max-width: 767px)" :srcset="s.srcMobile" />
              <img
                :src="s.src"
                :alt="s.alt"
                :width="s.width"
                :height="s.height"
                sizes="100vw"
                :loading="s.eager ? 'eager' : 'lazy'"
                :fetchpriority="s.eager ? 'high' : undefined"
                decoding="async"
              />
            </picture>
          </component>
        </div>
      </div>
    </div>

    <!-- Carrusel -->
    <div v-else :class="gapClass">
      <div
        :id="regionId"
        class="relative"
        role="region"
        aria-roledescription="carrusel"
        :aria-label="label"
        @keydown="onKey"
        @mouseenter="hovering = true"
        @mouseleave="hovering = false"
        @focusin="focusWithin = true"
        @focusout="onFocusOut"
      >
        <div
          ref="track"
          class="vy-bn-track"
          :aria-live="running ? 'off' : 'polite'"
          :style="opts.radius ? { borderRadius: `${opts.radius}px` } : undefined"
          @scroll.passive="onScroll"
        >
          <div
            v-for="s in items"
            :key="s.id"
            role="group"
            aria-roledescription="diapositiva"
            :aria-label="`Banner ${s.index + 1} de ${items.length}`"
            :aria-hidden="s.index !== current ? 'true' : undefined"
            :inert="s.index !== current ? true : undefined"
            v-bind="{ ...pv.field(`slides.${s.index}`), ...pv.item(s.index) }"
          >
            <component :is="s.tag" v-bind="s.attrs" class="vy-bn-media block h-full" :class="s.link && 'vy-bn-link'" :style="s.style">
              <picture>
                <source v-if="s.srcMobile" media="(max-width: 767px)" :srcset="s.srcMobile" />
                <img
                  :src="s.src"
                  :alt="s.alt"
                  :width="s.width"
                  :height="s.height"
                  sizes="100vw"
                  :loading="s.eager ? 'eager' : 'lazy'"
                  :fetchpriority="s.eager ? 'high' : undefined"
                  decoding="async"
                />
              </picture>
            </component>
          </div>
        </div>

        <template v-if="opts.arrows">
          <button type="button" class="vy-bn-ctrl absolute left-2 top-1/2 -translate-y-1/2 sm:left-4" :aria-controls="regionId" aria-label="Banner anterior" @click="prev">
            <ChevronLeft class="h-5 w-5" aria-hidden="true" />
          </button>
          <button type="button" class="vy-bn-ctrl absolute right-2 top-1/2 -translate-y-1/2 sm:right-4" :aria-controls="regionId" aria-label="Banner siguiente" @click="next">
            <ChevronRight class="h-5 w-5" aria-hidden="true" />
          </button>
        </template>

        <div v-if="opts.dots || autoplayOn" class="pointer-events-none absolute inset-x-0 bottom-2 flex items-center justify-center gap-2 sm:bottom-4">
          <button
            v-if="autoplayOn"
            type="button"
            class="vy-bn-ctrl pointer-events-auto !h-9 !w-9"
            :aria-label="userPaused ? 'Reproducir carrusel' : 'Pausar carrusel'"
            :aria-pressed="userPaused ? 'true' : 'false'"
            @click="userPaused = !userPaused"
          >
            <Play v-if="userPaused" class="h-4 w-4" aria-hidden="true" />
            <Pause v-else class="h-4 w-4" aria-hidden="true" />
          </button>
          <div v-if="opts.dots" class="vy-bn-dots pointer-events-auto">
            <button
              v-for="s in slides"
              :key="s.id"
              type="button"
              class="vy-bn-dot"
              :aria-label="`Ir al banner ${s.index + 1} de ${slides.length}`"
              :aria-current="s.index === current ? 'true' : 'false'"
              :aria-controls="regionId"
              @click="go(s.index)"
            >
              <span aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </div>
  </SectionShell>
</template>
