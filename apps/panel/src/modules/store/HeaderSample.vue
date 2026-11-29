<script setup lang="ts">
import type { HeaderOptions, Palette, ThemeTokens } from '@vendeya/shared';
import { computed } from 'vue';
import { resolveHeader, surfaceCss } from './navbar';

/** Muestra diminuta de una cabecera (estilo + navbar) sobre el inicio de la portada (dibujo fijo). */
const props = defineProps<{ headerStyle: ThemeTokens['headerStyle']; palette: Palette; header?: HeaderOptions; dark?: boolean }>();
const p = computed(() => props.palette);
const h = computed(() => resolveHeader({ headerStyle: props.headerStyle, header: props.header }));
const overHero = computed(() => props.headerStyle === 'floating' || props.headerStyle === 'transparent');
const barH = computed(() => ({ compact: 8, normal: 10, tall: 12 })[h.value.height] + (h.value.layout === 'stacked' ? 5 : 0));
const bar = computed((): Record<string, string> => {
  const hs = props.headerStyle;
  let css: Record<string, string>;
  if (hs === 'bold') css = { background: p.value.primary, color: p.value.onPrimary };
  else if (hs === 'minimal') css = { background: p.value.background, color: p.value.text };
  else if (hs === 'transparent') css = { background: 'transparent', color: '#ffffff' };
  else if (hs === 'floating')
    css = { background: 'rgb(255 255 255 / .72)', color: '#111827', borderRadius: '999px', boxShadow: '0 1px 3px rgb(15 23 42 / .25)', border: '1px solid rgb(255 255 255 / .6)', backdropFilter: 'blur(4px)', margin: '3px 4px 0' };
  else css = { background: p.value.surface, color: p.value.text };
  css = { ...css, ...(surfaceCss(h.value.surface, p.value, props.dark) ?? {}), height: `${barH.value}px` };
  if (h.value.divider && hs !== 'floating') css.borderBottom = `1px solid ${p.value.border}`;
  return css;
});
const logo = computed(() => ({ sm: 3, md: 4, lg: 6 })[h.value.logoSize]);
const nav = computed(() => h.value.navStyle !== 'none');
</script>

<template>
  <span class="relative block h-7 w-full overflow-hidden rounded" :style="{ background: p.background }" aria-hidden="true" :data-header="headerStyle" :data-layout="h.layout">
    <!-- Inicio de la portada (detrás de la cabecera en flotante/transparente) -->
    <span class="absolute inset-x-0 bottom-0" :style="{ top: overHero ? '0' : `${barH + 1}px`, background: `linear-gradient(135deg, ${p.primary}, ${p.accent})` }" />
    <span class="relative flex flex-col justify-center px-[4px]" :style="bar">
      <!-- Dos filas: logo arriba, menú abajo -->
      <template v-if="h.layout === 'stacked'">
        <span class="flex items-center justify-center gap-[2px]">
          <i class="block rounded-sm" :style="{ width: `${logo}px`, height: `${logo}px`, background: 'currentColor' }" />
          <i v-if="h.showName" class="block h-[2px] w-[8px] rounded opacity-80" :style="{ background: 'currentColor' }" />
        </span>
        <span v-if="nav" class="mt-[2px] flex justify-center gap-[2px]"><i v-for="n in 3" :key="n" class="block h-px w-[5px] opacity-60" :style="{ background: 'currentColor' }" /></span>
      </template>
      <span v-else class="relative flex items-center gap-[2px]">
        <i v-if="h.layout === 'split' && nav" class="block h-px w-[7px] opacity-60" :style="{ background: 'currentColor' }" />
        <span :class="h.layout === 'centered' || h.layout === 'split' ? 'absolute left-1/2 flex -translate-x-1/2 items-center gap-[2px]' : 'flex items-center gap-[2px]'">
          <i class="block rounded-sm" :style="{ width: `${logo}px`, height: `${logo}px`, background: headerStyle === 'bold' || overHero || h.surface !== 'auto' ? 'currentColor' : p.primary }" />
          <i v-if="h.showName" class="block h-[2px] w-[7px] rounded opacity-80" :style="{ background: 'currentColor' }" />
        </span>
        <i v-if="h.layout === 'search' || h.search === 'bar'" class="mx-auto block h-[4px] rounded-full opacity-30" :class="h.layout === 'search' ? 'w-[45%]' : 'w-[22%]'" :style="{ background: 'currentColor' }" data-part="search-bar" />
        <i v-else-if="h.layout === 'inline' && nav" class="ml-[3px] block h-px w-[9px] opacity-60" :style="{ background: 'currentColor' }" />
        <span class="ml-auto flex items-center gap-[2px]">
          <i v-if="h.search === 'icon' && h.layout !== 'search'" class="block h-[3px] w-[3px] rounded-full opacity-70" :style="{ background: 'currentColor' }" />
          <i class="block h-[3px] w-[3px] rounded-full opacity-70" :style="{ background: 'currentColor' }" />
          <i v-if="h.cta !== 'none'" class="block h-[4px] w-[7px] rounded-full" :style="{ background: h.cta === 'whatsapp' ? '#25D366' : p.accent }" data-part="cta" />
        </span>
      </span>
    </span>
  </span>
</template>
