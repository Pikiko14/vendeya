<script setup lang="ts">
import { sectionVariant, type StoreTemplate } from '@vendeya/shared';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { fontStack, loadFont } from './api';
import { buttonCss, cardCss, headingCss, paletteOf } from './look';
import { resolveHeader, surfaceCss } from './navbar';
import PatternBg from './PatternBg.vue';

/** Miniatura visual de una plantilla, compuesta solo con sus tokens (sin capturas de pantalla). */
const props = defineProps<{ template: StoreTemplate }>();
const t = computed(() => props.template.tokens);
const p = computed(() => paletteOf(t.value));
const hero = computed(() => props.template.sections.find((s) => s.type === 'hero' && s.enabled));
const variant = computed<string>(() => (hero.value ? sectionVariant(hero.value) : 'gradient'));
const heroTitle = computed(() => hero.value?.title ?? props.template.name);
const announcement = computed(() => props.template.sections.find((s) => s.type === 'announcement' && s.enabled));
/** Primera lista de productos destacada (define cómo se dibujan las tarjetas de abajo). */
const listSection = computed(() => props.template.sections.find((s) => s.enabled && (s.type === 'featured' || s.type === 'offers' || s.type === 'bestsellers')));
const listVariant = computed<string>(() => (listSection.value ? sectionVariant(listSection.value) : 'grid'));
const btn = computed(() => ({ ...buttonCss(t.value, p.value, 0.5), padding: '2px 7px', fontSize: '6px', fontWeight: '600', fontFamily: fontStack(t.value.fontBody) }));
const head = computed(() => headingCss(t.value));
const rPx = computed(() => Math.round(t.value.radius / 2.5));
const r = computed(() => `${rPx.value}px`);
const cols = computed(() => {
  if (t.value.template === 'wholesale' || t.value.template === 'menu') return 1;
  const n = t.value.gridColumns === 'auto' ? (t.value.template === 'boutique' ? 3 : 4) : Number(t.value.gridColumns);
  return Math.min(n, 4);
});
const ratio = computed(() => ({ auto: '1 / 1', square: '1 / 1', portrait: '3 / 4', landscape: '4 / 3' })[t.value.imageRatio]);
const card = computed(() => cardCss(t.value.cardStyle, p.value, rPx.value));
/** La cabecera flotante y la transparente van sobre la portada (que sube hasta arriba). */
const overHero = computed(() => t.value.headerStyle === 'floating' || t.value.headerStyle === 'transparent');
const glow = computed(() => t.value.pattern === 'mesh' || t.value.pattern === 'aurora');
const patternColors = computed(() => [p.value.accent, p.value.primary, p.value.primarySoft]);

const heroBg = computed((): Record<string, string> => {
  const v = variant.value;
  if (v === 'gradient') return { background: `linear-gradient(135deg, ${p.value.primary}, ${p.value.accent})`, color: p.value.onPrimary };
  if (v === 'image') return { background: `linear-gradient(160deg, ${p.value.text}cc, ${p.value.primary})`, color: '#ffffff' };
  if (v === 'mesh') return { background: p.value.background, color: p.value.text };
  if (v === 'minimal' || v === 'editorial' || v === 'marquee' || v === 'bento') return { background: p.value.background, color: p.value.text };
  return { background: p.value.primarySoft, color: p.value.text };
});
/** Patrón de la portada: la malla siempre lleva manchas de color (si el patrón no lo es, usa malla). */
const heroPattern = computed(() => (variant.value === 'mesh' && !glow.value ? 'mesh' : t.value.pattern));
const showHeroPattern = computed(() => !['image', 'editorial', 'bento'].includes(variant.value));

/** Navbar efectivo de la plantilla (distribución, fondo, buscador, botón…). */
const nb = computed(() => resolveHeader(t.value));
const headerH = computed(() => ({ compact: 13, normal: 16, tall: 19 })[nb.value.height] + (nb.value.layout === 'stacked' ? 6 : 0));
const logoPx = computed(() => ({ sm: 6, md: 8, lg: 10 })[nb.value.logoSize]);
const headerBg = computed((): Record<string, string> => {
  const base = headerBase.value;
  const css: Record<string, string> = { ...base, ...(surfaceCss(nb.value.surface, p.value, t.value.mode === 'dark') ?? {}), height: `${t.value.headerStyle === 'floating' ? headerH.value - 3 : headerH.value}px` };
  if (t.value.headerStyle !== 'floating') {
    if (nb.value.divider) css.borderBottom = `1px solid ${p.value.border}`;
    else delete css.borderBottom;
  }
  return css;
});
const headerBase = computed((): Record<string, string> => {
  const hs = t.value.headerStyle;
  if (hs === 'bold') return { background: p.value.primary, color: p.value.onPrimary };
  if (hs === 'transparent') return { background: 'transparent', color: heroBg.value.color! };
  if (hs === 'floating') {
    return {
      background: t.value.mode === 'dark' ? 'rgb(24 24 27 / .62)' : 'rgb(255 255 255 / .72)',
      color: t.value.mode === 'dark' ? '#ffffff' : '#111827',
      borderRadius: '999px',
      border: t.value.mode === 'dark' ? '1px solid rgb(255 255 255 / .14)' : '1px solid rgb(255 255 255 / .7)',
      boxShadow: '0 2px 6px rgb(15 23 42 / .18)',
      backdropFilter: 'blur(6px)',
    };
  }
  if (hs === 'minimal') return { background: p.value.background, color: p.value.text };
  return { background: p.value.surface, color: p.value.text, borderBottom: `1px solid ${p.value.border}` };
});
const announcementBg = computed(() => {
  const bg = announcement.value?.background;
  if (bg === 'accent') return { background: p.value.accent, color: p.value.onAccent };
  if (bg === 'primary') return { background: p.value.primary, color: p.value.onPrimary };
  return { background: p.value.text, color: p.value.background };
});
const announcementMarquee = computed(() => !!announcement.value && sectionVariant(announcement.value) === 'marquee');
const listItems = computed(() => (listVariant.value === 'bento' ? 4 : listVariant.value === 'rail' ? 3 : cols.value));

// Carga perezosa de tipografías: solo cuando la miniatura entra en pantalla.
const el = ref<HTMLElement | null>(null);
let io: IntersectionObserver | null = null;
function load() {
  loadFont(t.value.fontHeading);
  loadFont(t.value.fontBody);
}
onMounted(() => {
  if (typeof IntersectionObserver === 'undefined') return load();
  io = new IntersectionObserver(
    (entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        load();
        io?.disconnect();
        io = null;
      }
    },
    { rootMargin: '200px' },
  );
  if (el.value) io.observe(el.value);
});
onBeforeUnmount(() => io?.disconnect());
</script>

<template>
  <div
    ref="el"
    class="relative aspect-[4/3] w-full select-none overflow-hidden"
    :style="{ background: p.background, color: p.text, fontFamily: fontStack(t.fontBody) }"
    aria-hidden="true"
    :data-header="t.headerStyle"
    :data-hero="variant"
    :data-card="t.cardStyle"
    :data-pattern="t.pattern"
    :data-list="listVariant"
  >
    <!-- Anuncio -->
    <div v-if="announcement" class="flex h-[6px] w-full items-center overflow-hidden whitespace-nowrap text-[4px] font-bold uppercase leading-none" :style="announcementBg" data-part="announcement">
      <template v-if="announcementMarquee"><span v-for="n in 6" :key="n" class="px-[3px] opacity-90">{{ announcement.title?.split('·')[0] ?? 'Nuevo' }} ✦</span></template>
    </div>

    <div class="relative">
      <!-- Encabezado -->
      <div
        class="z-[2] flex flex-col justify-center px-2"
        :class="overHero ? (t.headerStyle === 'floating' ? 'absolute inset-x-[6px] top-[4px]' : 'absolute inset-x-0 top-0') : 'relative'"
        :style="headerBg"
        data-part="header"
        :data-layout="nb.layout"
        :data-surface="nb.surface"
      >
        <!-- Dos filas -->
        <template v-if="nb.layout === 'stacked'">
          <span class="flex items-center justify-center gap-1">
            <span class="block shrink-0" :style="{ width: `${logoPx}px`, height: `${logoPx}px`, background: 'currentColor', borderRadius: r }" />
            <span v-if="nb.showName" class="truncate text-[7px] font-bold leading-none" :style="head">{{ template.name }}</span>
          </span>
          <span v-if="nb.navStyle !== 'none'" class="mt-[2px] flex justify-center gap-1.5"><i v-for="n in 4" :key="n" class="block h-[2px] w-2.5 rounded opacity-60" :style="{ background: 'currentColor' }" /></span>
        </template>
        <span v-else class="relative flex items-center gap-1">
          <span v-if="nb.layout === 'split' && nb.navStyle !== 'none'" class="flex gap-1"><i v-for="n in 2" :key="n" class="block h-[2px] w-3 rounded opacity-50" :style="{ background: 'currentColor' }" /></span>
          <span class="flex items-center gap-1" :class="(nb.layout === 'centered' || nb.layout === 'split') && 'absolute left-1/2 -translate-x-1/2'">
            <span class="block shrink-0" :style="{ width: `${logoPx}px`, height: `${logoPx}px`, background: t.headerStyle === 'bold' || overHero || nb.surface !== 'auto' ? 'currentColor' : p.primary, borderRadius: t.headerStyle === 'floating' ? '999px' : r }" />
            <span v-if="nb.showName" class="truncate text-[7px] font-bold leading-none" :style="head">{{ template.name }}</span>
          </span>
          <span v-if="nb.layout === 'search' || nb.search === 'bar'" class="mx-auto block h-[7px] rounded-full opacity-30" :class="nb.layout === 'search' ? 'w-[45%]' : 'w-[25%]'" :style="{ border: '1px solid currentColor' }" data-part="search-bar" />
          <span v-else-if="nb.layout === 'inline' && nb.navStyle !== 'none'" class="mx-auto flex gap-1.5" data-part="nav">
            <i v-for="n in 3" :key="n" class="block w-2.5 rounded opacity-60" :class="nb.navStyle === 'pill' && n === 1 ? 'h-[5px] opacity-30' : 'h-[2px]'" :style="{ background: 'currentColor', borderBottom: nb.navStyle === 'underline' && n === 1 ? '1px solid currentColor' : undefined }" />
          </span>
          <span class="ml-auto flex items-center gap-1">
            <i v-if="nb.search === 'icon' && nb.layout !== 'search'" class="block h-[5px] w-[5px] rounded-full opacity-60" :style="{ background: 'currentColor' }" />
            <i class="block h-[5px] w-[5px] rounded-full opacity-60" :style="{ background: 'currentColor' }" />
            <span v-if="nb.cta !== 'none'" class="rounded-full px-[4px] py-[1px] text-[5px] font-bold leading-none" :style="nb.cta === 'whatsapp' ? { background: '#25D366', color: '#fff' } : { background: p.accent, color: p.onAccent }" data-part="cta">{{ nb.ctaLabel }}</span>
          </span>
        </span>
      </div>

      <!-- Portada -->
      <div
        class="relative overflow-hidden"
        :class="overHero ? '' : 'mx-1.5 mt-1.5'"
        :style="{ ...heroBg, borderRadius: overHero ? '0' : r, aspectRatio: overHero ? '4 / 1.6' : '4 / 1.3' }"
        data-part="hero"
      >
        <PatternBg v-if="showHeroPattern" :pattern="heroPattern" :scale="0.45" :opacity="variant === 'mesh' ? 0.24 : 0.18" :colors="patternColors" />

        <!-- Bento: mosaico de bloques -->
        <div v-if="variant === 'bento'" class="relative grid h-full grid-cols-4 grid-rows-2 gap-[3px] p-[3px]" :class="overHero && 'pt-[20px]'">
          <div class="col-span-2 row-span-2 flex flex-col justify-end gap-1 p-1.5" :style="{ background: p.primary, color: p.onPrimary, borderRadius: r }">
            <span class="line-clamp-2 text-[8px] font-bold leading-tight" :style="head">{{ heroTitle }}</span>
            <span class="w-fit" :style="{ ...btn, background: p.onPrimary, color: p.primary }">Ver</span>
          </div>
          <div :style="{ background: p.accent, borderRadius: r }" />
          <div class="relative overflow-hidden" :style="{ background: p.primarySoft, borderRadius: r, color: p.primaryText }"><PatternBg :pattern="t.pattern === 'none' ? 'dots' : t.pattern" :scale="0.4" :opacity="0.25" :colors="patternColors" /></div>
          <div class="col-span-2" :style="{ background: p.surface, borderRadius: r, border: `1px solid ${p.border}` }" />
        </div>

        <!-- Dividida -->
        <div v-else-if="variant === 'split'" class="relative flex h-full" :class="overHero && 'pt-[16px]'">
          <div class="flex flex-1 flex-col justify-center gap-1 px-2">
            <span class="line-clamp-2 text-[9px] font-bold leading-tight" :style="head">{{ heroTitle }}</span>
            <span class="w-fit" :style="btn">Ver</span>
          </div>
          <div class="w-[42%]" :style="{ background: `linear-gradient(135deg, ${p.primary}, ${p.accent})` }" />
        </div>

        <!-- Cinta en movimiento: título gigante + franja -->
        <div v-else-if="variant === 'marquee'" class="relative flex h-full flex-col justify-center" :class="overHero && 'pt-[14px]'">
          <span class="truncate px-2 text-[15px] font-black leading-none tracking-tight" :style="head">{{ heroTitle }}</span>
          <span class="mt-1 px-2"><span class="inline-block" :style="btn">Ver</span></span>
          <div class="absolute inset-x-0 bottom-[3px] flex -rotate-2 items-center overflow-hidden whitespace-nowrap py-[2px] text-[5px] font-bold uppercase leading-none" :style="{ background: p.accent, color: p.onAccent }" data-part="marquee">
            <span v-for="n in 8" :key="n" class="px-[3px]">{{ template.name }} ✦</span>
          </div>
        </div>

        <!-- Degradado, imagen, malla, minimal, centrada, editorial -->
        <div
          v-else
          class="relative flex h-full flex-col justify-center gap-1 px-2.5"
          :class="[variant === 'centered' || variant === 'editorial' || variant === 'mesh' ? 'items-center text-center' : variant === 'image' ? 'justify-end pb-2' : '', overHero && 'pt-[14px]']"
        >
          <span v-if="variant === 'editorial'" class="block h-px w-6" :style="{ background: p.text }" />
          <span class="line-clamp-2 font-bold leading-tight" :class="variant === 'editorial' || variant === 'mesh' ? 'text-[11px]' : 'text-[9px]'" :style="head">{{ heroTitle }}</span>
          <span class="w-fit" :style="btn">Ver</span>
        </div>
      </div>
    </div>

    <!-- Productos -->
    <div class="relative mx-1.5 mt-1.5" data-part="products">
      <!-- Con tarjetas de vidrio, un fondo de color deja ver el efecto -->
      <PatternBg v-if="t.cardStyle === 'glass'" pattern="mesh" :opacity="0.12" :colors="patternColors" />
      <div v-if="cols === 1" class="relative grid gap-[3px]">
        <div v-for="n in 3" :key="n" class="flex items-center gap-1 p-[3px]" :style="card">
          <span class="block h-[10px] w-[10px] shrink-0" :style="{ background: p.border, borderRadius: r }" />
          <span class="block h-[3px] flex-1 rounded opacity-40" :style="{ background: p.text }" />
          <span class="block h-[3px] w-4 rounded" :style="{ background: p.primaryText }" />
        </div>
      </div>
      <div
        v-else
        class="relative"
        :class="listVariant === 'rail' || listVariant === 'carousel' ? 'flex' : 'grid'"
        :style="
          listVariant === 'rail' || listVariant === 'carousel'
            ? { gap: '4px' }
            : listVariant === 'bento'
              ? { gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '4px' }
              : { gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gap: '4px' }
        "
      >
        <div
          v-for="n in listItems"
          :key="n"
          class="relative"
          :class="[listVariant === 'bento' && n === 1 && 'col-span-2 row-span-2', listVariant === 'rail' && 'w-[46%] shrink-0', listVariant === 'carousel' && 'w-[30%] shrink-0']"
          :style="card"
        >
          <div
            class="relative w-full"
            :style="{ aspectRatio: listVariant === 'rail' ? '16 / 9' : listVariant === 'bento' && n === 1 ? '1 / 1' : ratio, background: t.cardStyle === 'glass' ? 'rgb(255 255 255 / .18)' : n % 2 ? p.primarySoft : p.border }"
          >
            <span v-if="n === 1" class="absolute left-[2px] top-[2px] block h-[4px] w-[7px] rounded-sm" :style="{ background: p.accent }" />
            <span v-if="t.cardStyle === 'full-image'" class="absolute inset-x-0 bottom-0 block h-1/3 bg-gradient-to-t from-black/50" />
          </div>
          <div v-if="t.cardStyle !== 'full-image'" class="space-y-[2px] p-[2px]">
            <span class="block h-[2px] w-4/5 rounded opacity-40" :style="{ background: 'currentColor' }" />
            <span class="block h-[2px] w-1/2 rounded" :style="{ background: p.primaryText }" />
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
