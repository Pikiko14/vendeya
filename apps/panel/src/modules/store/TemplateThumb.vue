<script setup lang="ts">
import type { StoreTemplate } from '@vendeya/shared';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { fontStack, loadFont } from './api';
import { buttonCss, headingCss, paletteOf } from './look';
import PatternBg from './PatternBg.vue';

/** Miniatura visual de una plantilla, compuesta solo con sus tokens (sin capturas de pantalla). */
const props = defineProps<{ template: StoreTemplate }>();
const t = computed(() => props.template.tokens);
const p = computed(() => paletteOf(t.value));
const hero = computed(() => props.template.sections.find((s) => s.type === 'hero'));
const variant = computed(() => hero.value?.variant ?? 'gradient');
const heroTitle = computed(() => hero.value?.title ?? props.template.name);
const hasAnnouncement = computed(() => props.template.sections.some((s) => s.type === 'announcement' && s.enabled));
const btn = computed(() => ({ ...buttonCss(t.value, p.value, 0.5), padding: '2px 7px', fontSize: '6px', fontWeight: '600', fontFamily: fontStack(t.value.fontBody) }));
const head = computed(() => headingCss(t.value));
const r = computed(() => `${Math.round(t.value.radius / 2.5)}px`);
const cols = computed(() => {
  if (t.value.template === 'wholesale' || t.value.template === 'menu') return 1;
  const n = t.value.gridColumns === 'auto' ? (t.value.template === 'boutique' ? 3 : 4) : Number(t.value.gridColumns);
  return Math.min(n, 4);
});
const ratio = computed(() => ({ auto: '1 / 1', square: '1 / 1', portrait: '3 / 4', landscape: '4 / 3' })[t.value.imageRatio]);
const card = computed(() => {
  const c: Record<string, string> = { borderRadius: r.value, overflow: 'hidden', background: p.value.surface };
  if (t.value.cardStyle === 'shadow') c.boxShadow = '0 1px 3px rgb(15 23 42 / .18)';
  if (t.value.cardStyle === 'border') c.border = `1px solid ${p.value.border}`;
  if (t.value.cardStyle === 'minimal') c.background = 'transparent';
  return c;
});
const heroBg = computed(() => {
  const v = variant.value;
  if (v === 'gradient') return { background: `linear-gradient(135deg, ${p.value.primary}, ${p.value.accent})`, color: p.value.onPrimary };
  if (v === 'image') return { background: `linear-gradient(160deg, ${p.value.text}cc, ${p.value.primary})`, color: '#ffffff' };
  if (v === 'minimal' || v === 'editorial') return { background: p.value.background, color: p.value.text };
  return { background: p.value.primarySoft, color: p.value.text };
});
const headerBg = computed(() =>
  t.value.headerStyle === 'bold' ? { background: p.value.primary, color: p.value.onPrimary } : { background: t.value.headerStyle === 'minimal' ? p.value.background : p.value.surface, color: p.value.text, borderBottom: t.value.headerStyle === 'minimal' ? 'none' : `1px solid ${p.value.border}` },
);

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
  <div ref="el" class="relative aspect-[4/3] w-full select-none overflow-hidden" :style="{ background: p.background, color: p.text, fontFamily: fontStack(t.fontBody) }" aria-hidden="true">
    <!-- Anuncio -->
    <div v-if="hasAnnouncement" class="h-[5px] w-full" :style="{ background: p.text }" />
    <!-- Encabezado -->
    <div class="relative flex h-[16px] items-center gap-1 px-2" :style="headerBg">
      <template v-if="t.headerStyle === 'centered' || t.headerStyle === 'split'">
        <span v-if="t.headerStyle === 'split'" class="flex gap-1"><i class="block h-[2px] w-3 rounded opacity-50" :style="{ background: 'currentColor' }" /><i class="block h-[2px] w-3 rounded opacity-50" :style="{ background: 'currentColor' }" /></span>
        <span class="absolute left-1/2 -translate-x-1/2 text-[7px] font-bold leading-none" :style="head">{{ template.name }}</span>
        <span class="ml-auto flex gap-1"><i class="block h-[5px] w-[5px] rounded-full opacity-60" :style="{ background: 'currentColor' }" /><i class="block h-[5px] w-[5px] rounded-full opacity-60" :style="{ background: 'currentColor' }" /></span>
      </template>
      <template v-else>
        <span class="block h-[8px] w-[8px]" :style="{ background: t.headerStyle === 'bold' ? p.onPrimary : p.primary, borderRadius: r }" />
        <span class="text-[7px] font-bold leading-none" :style="head">{{ template.name }}</span>
        <span class="ml-auto flex gap-1"><i class="block h-[5px] w-[5px] rounded-full opacity-60" :style="{ background: 'currentColor' }" /><i class="block h-[5px] w-[5px] rounded-full opacity-60" :style="{ background: 'currentColor' }" /></span>
      </template>
    </div>
    <!-- Portada -->
    <div class="relative mx-1.5 mt-1.5 overflow-hidden" :style="{ ...heroBg, borderRadius: r, height: '42%' }">
      <PatternBg v-if="variant !== 'image' && variant !== 'editorial'" :pattern="t.pattern" :scale="0.45" :opacity="0.18" />
      <div v-if="variant === 'split'" class="relative flex h-full">
        <div class="flex flex-1 flex-col justify-center gap-1 px-2">
          <span class="line-clamp-2 text-[9px] font-bold leading-tight" :style="head">{{ heroTitle }}</span>
          <span class="w-fit" :style="btn">Ver</span>
        </div>
        <div class="w-[42%]" :style="{ background: `linear-gradient(135deg, ${p.primary}, ${p.accent})` }" />
      </div>
      <div
        v-else
        class="relative flex h-full flex-col justify-center gap-1 px-2.5"
        :class="variant === 'centered' || variant === 'editorial' ? 'items-center text-center' : variant === 'image' ? 'justify-end pb-2' : ''"
      >
        <span v-if="variant === 'editorial'" class="block h-px w-6" :style="{ background: p.text }" />
        <span class="line-clamp-2 font-bold leading-tight" :class="variant === 'editorial' ? 'text-[11px]' : 'text-[9px]'" :style="head">{{ heroTitle }}</span>
        <span class="w-fit" :style="btn">Ver</span>
      </div>
    </div>
    <!-- Productos -->
    <div v-if="cols === 1" class="mx-1.5 mt-1.5 grid gap-[3px]">
      <div v-for="n in 3" :key="n" class="flex items-center gap-1 p-[3px]" :style="card">
        <span class="block h-[10px] w-[10px] shrink-0" :style="{ background: p.border, borderRadius: r }" />
        <span class="block h-[3px] flex-1 rounded opacity-40" :style="{ background: p.text }" />
        <span class="block h-[3px] w-4 rounded" :style="{ background: p.primaryText }" />
      </div>
    </div>
    <div v-else class="mx-1.5 mt-1.5 grid gap-[4px]" :style="{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }">
      <div v-for="n in cols" :key="n" :style="card">
        <div class="relative w-full" :style="{ aspectRatio: ratio, background: n % 2 ? p.primarySoft : p.border }">
          <span v-if="n === 1" class="absolute left-[2px] top-[2px] block h-[4px] w-[7px] rounded-sm" :style="{ background: p.accent }" />
        </div>
        <div v-if="t.cardStyle !== 'full-image'" class="space-y-[2px] p-[2px]">
          <span class="block h-[2px] w-4/5 rounded opacity-40" :style="{ background: p.text }" />
          <span class="block h-[2px] w-1/2 rounded" :style="{ background: p.primaryText }" />
        </div>
      </div>
    </div>
  </div>
</template>
