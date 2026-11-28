<script setup lang="ts">
import { money } from '~/utils/format';
import { ArrowDown, Clock, MapPin } from 'lucide-vue-next';
import type { StoreInfo, StoreSection } from '~/types/api';

const props = defineProps<{ section: StoreSection; store: StoreInfo }>();
const theme = useStoreTheme();
const template = computed(() => theme.value.tokens.template);
const isVideo = computed(() => !!props.section.mediaUrl && /\.(mp4|webm)(\?|$)/i.test(props.section.mediaUrl));
const hasMedia = computed(() => !!props.section.mediaUrl);
const openState = computed(() => storeOpenState(props.store.locations));
const title = computed(() => props.section.title || props.store.name);
const mainZone = computed(() => props.store.zones[0]);
</script>

<template>
  <section
    class="relative isolate overflow-hidden"
    :class="[
      template === 'boutique' ? 'min-h-[68svh] sm:min-h-[74svh]' : template === 'wholesale' ? 'min-h-[220px]' : 'min-h-[300px] sm:min-h-[380px]',
      hasMedia ? 'text-white' : 'text-on-primary',
    ]"
    aria-labelledby="hero-title"
  >
    <!-- Fondo: imagen/video del comercio o degradado de marca -->
    <template v-if="hasMedia">
      <video v-if="isVideo" :src="section.mediaUrl!" class="absolute inset-0 -z-10 h-full w-full object-cover" autoplay muted loop playsinline aria-hidden="true" />
      <img v-else :src="section.mediaUrl!" alt="" class="absolute inset-0 -z-10 h-full w-full object-cover" fetchpriority="high" decoding="async" />
      <div class="absolute inset-0 -z-10 bg-gradient-to-t from-black/70 via-black/35 to-black/10" />
    </template>
    <div v-else class="absolute inset-0 -z-10 bg-primary">
      <div class="absolute -right-24 -top-24 h-96 w-96 rounded-full bg-accent/40 blur-3xl" />
      <div class="absolute -bottom-32 -left-16 h-80 w-80 rounded-full bg-on-primary/10 blur-3xl" />
      <svg class="absolute inset-0 h-full w-full opacity-[.07]" aria-hidden="true">
        <defs>
          <pattern id="hero-dots" width="22" height="22" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.4" fill="currentColor" /></pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#hero-dots)" />
      </svg>
    </div>

    <div
      class="wrap relative flex h-full flex-col justify-end"
      :class="[
        template === 'boutique' ? 'min-h-[68svh] items-center pb-14 pt-24 text-center sm:min-h-[74svh] sm:pb-20' : template === 'wholesale' ? 'min-h-[220px] py-8' : 'min-h-[300px] py-10 sm:min-h-[380px] sm:py-14',
      ]"
    >
      <p v-if="template === 'boutique'" class="mb-4 text-xs font-semibold uppercase tracking-[.3em] opacity-85">{{ store.city || 'Colombia' }} · Nueva colección</p>
      <h1
        id="hero-title"
        class="max-w-3xl font-heading font-bold leading-[1.02] !text-current"
        :class="template === 'boutique' ? 'text-5xl sm:text-7xl' : template === 'wholesale' ? 'text-3xl sm:text-4xl' : 'text-4xl sm:text-6xl'"
      >
        {{ title }}
      </h1>
      <p v-if="section.subtitle" class="mt-3 max-w-xl text-base opacity-90 sm:text-lg" :class="template === 'boutique' && 'mx-auto'">{{ section.subtitle }}</p>

      <div class="mt-6 flex flex-wrap items-center gap-3" :class="template === 'boutique' && 'justify-center'">
        <a href="#productos" class="btn bg-bg text-ink shadow-lg hover:brightness-95">
          {{ section.ctaLabel || (template === 'menu' ? 'Ver el menú' : 'Ver productos') }}
          <ArrowDown class="h-4 w-4" aria-hidden="true" />
        </a>
        <span v-if="openState && (template === 'menu' || template === 'grid')" class="inline-flex items-center gap-1.5 rounded-full bg-black/25 px-3 py-2 text-sm font-medium backdrop-blur">
          <span class="h-2 w-2 rounded-full" :class="openState.open ? 'bg-emerald-400' : 'bg-red-400'" aria-hidden="true" />
          {{ openState.text }}
        </span>
        <span v-if="mainZone && template !== 'boutique'" class="hidden items-center gap-1.5 rounded-full bg-black/20 px-3 py-2 text-sm backdrop-blur sm:inline-flex">
          <MapPin class="h-4 w-4" aria-hidden="true" /> Domicilios desde {{ money(Math.min(...store.zones.map((z) => z.cost))) }}
        </span>
        <span v-if="mainZone?.etaMinutes && template === 'menu'" class="inline-flex items-center gap-1.5 rounded-full bg-black/20 px-3 py-2 text-sm backdrop-blur">
          <Clock class="h-4 w-4" aria-hidden="true" /> ~{{ mainZone.etaMinutes }} min
        </span>
      </div>
    </div>
  </section>
</template>
