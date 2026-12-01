<script setup lang="ts">
import { money } from '~/utils/format';
import { initials } from '~/utils/availability';
import { ArrowDown, ArrowRight, ArrowUpRight, Clock, MapPin, Sparkles, Truck } from 'lucide-vue-next';
import { sectionVariant } from '@vendeya/shared';
import type { ProductList, StoreInfo, StoreSection } from '~/types/api';

/**
 * Portada. Variantes: gradient (color de marca + decoración), image (foto a todo lo ancho),
 * split (texto + imagen), minimal (solo tipografía), centered (centrada sobre color),
 * editorial (estilo revista), bento (cuadrícula asimétrica con titular, foto, producto destacado y
 * estado/domicilios), mesh (malla/aurora a sangre con titular enorme e imágenes flotantes) y
 * marquee (titular gigante en movimiento). El token `pattern` dibuja el fondo decorativo
 * (mesh / aurora / noise → BrandBackdrop). Nunca se anima al hacer scroll (LCP): solo una entrada
 * breve al cargar (.vy-intro, transform/opacity) que se desactiva con reduced motion / motion none.
 * Contenido editable: eyebrow (+ ícono), título, subtítulo, párrafo, botones y textos de las fichas.
 *
 * Opciones (section.hero, utils/hero.ts):
 *  - hideText: SOLO la imagen (para banners que ya traen su texto): sin título visible, botones ni
 *    fichas; la imagen va a todo lo ancho con alto natural (nunca se recorta) o, con `height`, recortada
 *    con el punto focal. El h1 sigue existiendo para lectores de pantalla.
 *  - textPosition (9 posiciones), height, titleSize, imagen móvil (<picture>) y punto focal.
 *  - Contraste: con texto sobre foto se aplica la capa (overlayColor, negro por defecto) con una
 *    opacidad mínima calculada para que el texto (blanco o casi negro según la capa) cumpla AA 4.5:1
 *    sobre cualquier píxel de la imagen (siempre ≥ 45 %).
 *  - headerMode: lo resuelve la cabecera (utils/visual.ts → headerOverlay).
 */
const props = defineProps<{ section: StoreSection; store: StoreInfo }>();
const theme = useStoreTheme();
const pv = usePreviewAttrs();
const template = computed(() => theme.value.tokens.template);
const pattern = computed(() => theme.value.tokens.pattern);
const variant = computed(() => sectionVariant(props.section));
const modern = computed(() => isModernPattern(pattern.value));
const media = computed(() => props.section.mediaUrl || null);
const opts = computed(() => heroOptions(props.section.hero));
const mediaMobile = computed(() => safeMediaUrl(props.section.mediaUrlMobile));
const focal = computed(() => (opts.value.focalX !== undefined || opts.value.focalY !== undefined ? focalPosition(opts.value.focalX, opts.value.focalY) : null));
/** Portada "solo imagen": nada de texto encima (la imagen del comercio ya trae el suyo). */
const imageOnly = computed(() => !!opts.value.hideText);
const isVideo = computed(() => !!media.value && /\.(mp4|webm)(\?|$)/i.test(media.value));
const openState = computed(() => storeOpenState(props.store.locations));
const title = computed(() => props.section.title || props.store.name);
const mainZone = computed(() => props.store.zones[0]);
const minCost = computed(() => (props.store.zones.length ? Math.min(...props.store.zones.map((z) => z.cost)) : 0));
const cta = computed(() => (template.value === 'menu' ? 'Ver el menú' : 'Ver productos'));
const eyebrow = computed(
  () => props.section.eyebrow || textOf(props.section, 'eyebrow') || (props.store.city ? `${props.store.city} · Colombia` : 'Tienda en línea'),
);
/** Estado abierto/cerrado con los textos editables ("Abierto ahora" / "Cerrado"). */
const openText = computed(() => {
  const st = openState.value;
  if (!st) return '';
  return st.open ? st.text.replace(/^Abierto ahora/, textOf(props.section, 'openNow')) : st.text.replace(/^Cerrado/, textOf(props.section, 'closedNow'));
});
const year = new Date().getFullYear();

/** Fondo efectivo: las variantes de color usan el principal; la foto siempre va con texto claro. */
const bg = computed<NonNullable<StoreSection['background']>>(() => heroBackground(variant.value, { background: props.section.background, mediaUrl: media.value }));
// Bento: la franja queda con el fondo de la página y el color (o el estilo propio) va en la celda del titular.
const bento = computed(() => variant.value === 'bento');
const tileBg = computed(() => (props.section.background && props.section.background !== 'default' ? props.section.background : 'primary'));
const shellSection = computed(() => ({ ...props.section, background: bento.value ? ('default' as const) : bg.value }));
const brandBg = computed(() => (bg.value !== 'default' && bg.value !== 'surface') || !!props.section.style?.bg);
const photo = computed(() => !imageOnly.value && variant.value === 'image' && !!media.value);
/** Capa de contraste sobre la foto (opacidad mínima AA) o, en "solo imagen", la que pidió el comercio. */
const overlay = computed(() => heroOverlay(opts.value, !imageOnly.value));
const photoLight = computed(() => photo.value && overlay.value.text === '#ffffff');
const showOverlay = computed(() => (imageOnly.value ? overlay.value.opacity > 0 : photo.value));
/** Posición del texto (gradient / image / centered). */
const posClass = computed(() =>
  opts.value.textPosition ? textPositionClass(opts.value.textPosition) : variant.value === 'centered' ? 'items-center justify-center text-center' : 'justify-end',
);
const pos = computed(() => opts.value.textPosition ?? (variant.value === 'centered' ? 'center' : undefined));
const blockAlign = computed(() => {
  const p = pos.value;
  if (!p) return '';
  return p.endsWith('right') ? 'ml-auto' : p === 'center' || p.endsWith('center') ? 'mx-auto' : '';
});
const heightClass = computed(() => (opts.value.height ? HERO_HEIGHT_CLASS[opts.value.height] : null));
/** Clase del titular: el tamaño elegido o el de la variante. */
const ts = (fallback: string) => (opts.value.titleSize ? TITLE_SIZE_CLASS[opts.value.titleSize] : fallback);

const tall = computed(() =>
  template.value === 'boutique' ? 'min-h-[68svh] sm:min-h-[74svh]' : template.value === 'wholesale' ? 'min-h-[240px]' : 'min-h-[320px] sm:min-h-[420px]',
);
const titleSize = computed(() => ts(template.value === 'wholesale' ? 'text-3xl sm:text-5xl font-heading font-bold leading-[1.02]' : 'vy-display'));
const chip = computed(() => (photoLight.value ? 'bg-black/35 text-white' : photo.value ? 'bg-white/45' : 'bg-ink/10'));
const showChips = computed(() => template.value !== 'boutique' && !imageOnly.value);

// Productos destacados para bento (celda de producto) y mesh (imágenes flotantes). Un fallo no rompe la portada.
const slug = useStoreSlug();
const { get } = useApi();
const needsProducts = computed(() => variant.value === 'bento' || variant.value === 'mesh');
const { data: picksData } = await useAsyncData(
  () => `hero:${slug.value}:${props.section.id}:${needsProducts.value ? 'p' : '-'}`,
  () => (needsProducts.value ? get<ProductList>(`/public/stores/${slug.value}/products`, { featured: true, pageSize: 4 }).catch(() => null) : Promise.resolve(null)),
  { default: () => null },
);
const picks = computed(() => (picksData.value?.items ?? []).filter((p) => p.availability !== 'SOLD_OUT'));
const withImage = computed(() => picks.value.filter((p) => !!p.image?.url));
const pick = computed(() => withImage.value[0] ?? picks.value[0] ?? null);
const floaters = computed(() => withImage.value.slice(0, media.value ? 2 : 3));
const rootCategories = computed(() => props.store.categories.filter((c) => !c.parentId));
const { to } = useStoreLinks();
const hasStatus = computed(() => !!openState.value || !!mainZone.value);
const FLOAT_POS = ['right-[6%] top-[8%] w-[46%] -rotate-3', 'left-[4%] top-[38%] w-[38%] rotate-[4deg]', 'right-[10%] bottom-[4%] w-[40%] rotate-2'];
/** Repeticiones del titular en la marquesina (más si es corto) para llenar la franja. */
const marqueeReps = computed(() => (title.value.length < 12 ? 4 : title.value.length < 24 ? 3 : 2));
</script>

<template>
  <SectionShell
    v-slot="{ colorClass }"
    :section="shellSection"
    :colors="bento ? 'inner' : 'shell'"
    :backdrop="false"
    class="relative isolate overflow-hidden"
    labelledby="hero-title"
    :data-variant="variant"
    :data-hero-bleed="imageOnly && media ? '' : undefined"
  >
    <!-- Solo imagen: sin texto encima (el banner del comercio ya trae el suyo) -->
    <div v-if="imageOnly" class="relative" v-bind="pv.field('media')">
      <h1 id="hero-title" class="sr-only">{{ title }}</h1>
      <p v-if="section.subtitle" class="sr-only">{{ section.subtitle }}</p>
      <div v-if="media" class="relative isolate w-full overflow-hidden" :class="opts.height && HERO_FIXED_HEIGHT_CLASS[opts.height]">
        <SectionMedia v-if="opts.height || isVideo" :src="media" :src-mobile="mediaMobile" :position="focal" eager />
        <picture v-else>
          <source v-if="mediaMobile" media="(max-width: 767px)" :srcset="mediaMobile" />
          <img :src="media" alt="" width="1600" height="700" class="block h-auto w-full" loading="eager" fetchpriority="high" decoding="async" />
        </picture>
        <div v-if="showOverlay" class="pointer-events-none absolute inset-0" :style="{ backgroundColor: overlay.color, opacity: overlay.opacity }" aria-hidden="true" />
      </div>
      <p v-else-if="pv.on.value" class="wrap py-16 text-center text-sm text-muted">Portada solo imagen: sube una imagen para mostrarla aquí.</p>
    </div>

    <!-- Fondo de vanguardia (mesh / aurora / noise) -->
    <div v-else-if="brandBg && !photo && modern && (variant === 'gradient' || variant === 'centered' || variant === 'image')" class="absolute inset-0 -z-10">
      <BrandBackdrop :pattern="pattern" />
    </div>
    <!-- Fondo decorativo (variantes con color) -->
    <div v-else-if="brandBg && !photo && (variant === 'gradient' || variant === 'centered' || variant === 'image')" class="absolute inset-0 -z-10" aria-hidden="true">
      <div v-if="variant !== 'centered'" class="absolute -right-24 -top-24 h-[26rem] w-[26rem] rounded-full bg-accent/40 blur-3xl" />
      <div class="absolute -bottom-32 -left-16 h-80 w-80 rounded-full bg-ink/10 blur-3xl" />
      <div v-if="variant === 'centered'" class="absolute left-1/2 top-1/2 h-[34rem] w-[34rem] -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent/25 blur-3xl" />
      <div class="absolute inset-0 opacity-[.09]"><DecorPattern :pattern="pattern" /></div>
      <span v-if="variant === 'image'" class="absolute -bottom-10 right-2 select-none font-heading text-[11rem] font-bold leading-none opacity-[.06] sm:text-[18rem]">{{ initials(store.name) }}</span>
    </div>

    <!-- Imagen a todo lo ancho + capa de contraste (opacidad mínima AA con texto encima) -->
    <template v-if="photo">
      <div class="vy-parallax absolute inset-0 -z-10" v-bind="pv.field('media')"><SectionMedia :src="media!" :src-mobile="mediaMobile" :position="focal" eager /></div>
      <div class="absolute inset-0 -z-10" :style="{ backgroundColor: overlay.color, opacity: overlay.opacity }" aria-hidden="true" />
    </template>

    <template v-if="!imageOnly">
    <!-- gradient / image / centered -->
    <div
      v-if="variant === 'gradient' || variant === 'image' || variant === 'centered'"
      class="wrap vy-head vy-intro relative flex flex-col"
      :class="[
        heightClass ?? (variant === 'image' ? 'min-h-[70svh] sm:min-h-[78svh]' : tall),
        variant === 'image' ? 'pb-12 pt-24 sm:pb-16' : variant === 'centered' ? 'py-16 sm:py-24' : 'py-10 sm:py-16',
        posClass,
      ]"
      :style="photo ? { color: overlay.text } : undefined"
    >
      <p class="vy-eyebrow mb-4 inline-flex items-center gap-2" :class="!photo && 'opacity-85'" v-bind="pv.field('eyebrow')"><StoreIcon :name="section.icon" class="h-4 w-4" />{{ eyebrow }}</p>
      <h1 id="hero-title" class="max-w-5xl !text-current" :class="titleSize" v-bind="pv.field('title')">
        {{ title }}
      </h1>
      <p v-if="section.subtitle" class="vy-sub mt-4 max-w-xl text-base sm:text-lg" :class="[blockAlign, !photo && 'opacity-90']" v-bind="pv.field('subtitle')">{{ section.subtitle }}</p>
      <p v-if="section.body" class="vy-body mt-3 max-w-xl whitespace-pre-line text-sm sm:text-base" :class="[blockAlign, !photo && 'opacity-85']" v-bind="pv.field('body')">{{ section.body }}</p>
      <SectionButtons
        :section="section"
        :store="store"
        :legacy-label="cta"
        :legacy-trailing="ArrowDown"
        legacy-class="shadow-lg"
        :on-photo="photoLight"
        class="mt-7"
        :class="buttonsAlignClass(pos)"
      >
        <template v-if="showChips">
          <span v-if="openState" class="inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-sm font-medium backdrop-blur" :class="chip">
            <span class="h-2 w-2 rounded-full" :class="openState.open ? 'bg-emerald-400' : 'bg-red-400'" aria-hidden="true" />
            {{ openText }}
          </span>
          <span v-if="mainZone" class="hidden items-center gap-1.5 rounded-full px-3 py-2 text-sm backdrop-blur sm:inline-flex" :class="chip">
            <MapPin class="h-4 w-4" aria-hidden="true" /> {{ textOf(section, 'deliveryFrom') }} {{ money(minCost) }}
          </span>
          <span v-if="mainZone?.etaMinutes && template === 'menu'" class="inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-sm backdrop-blur" :class="chip">
            <Clock class="h-4 w-4" aria-hidden="true" /> {{ textOf(section, 'eta') }} ~{{ mainZone.etaMinutes }} min
          </span>
        </template>
      </SectionButtons>
    </div>

    <!-- bento: titular + foto + producto destacado + estado/domicilios -->
    <div v-else-if="variant === 'bento'" class="wrap py-5 sm:py-8">
      <div class="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-4 md:grid-rows-[minmax(14rem,auto)_minmax(14rem,auto)]">
        <div
          class="vy-card vy-head relative isolate col-span-2 flex min-h-[22rem] flex-col justify-end overflow-hidden rounded-theme-lg p-6 sm:min-h-[24rem] sm:p-10 md:row-span-2"
          :class="colorClass || sectionBgClass(tileBg)"
        >
          <div class="absolute inset-0 -z-10"><BrandBackdrop :pattern="pattern" :force="modern ? null : 'mesh'" /></div>
          <div class="vy-intro">
            <p class="vy-eyebrow mb-4 inline-flex items-center gap-2 opacity-90" v-bind="pv.field('eyebrow')"><StoreIcon :name="section.icon" class="h-4 w-4" />{{ eyebrow }}</p>
            <h1 id="hero-title" class="!text-current" :class="ts('vy-display-md')" v-bind="pv.field('title')">{{ title }}</h1>
            <p v-if="section.subtitle" class="vy-sub mt-4 max-w-md text-base opacity-90 sm:text-lg" v-bind="pv.field('subtitle')">{{ section.subtitle }}</p>
            <p v-if="section.body" class="vy-body mt-3 max-w-md whitespace-pre-line text-sm opacity-85 sm:text-base" v-bind="pv.field('body')">{{ section.body }}</p>
            <SectionButtons :section="section" :store="store" :legacy-label="cta" :legacy-trailing="ArrowRight" class="mt-7" />
          </div>
        </div>
        <div
          class="vy-img vy-tile relative col-span-2 min-h-[12rem] sm:min-h-[15rem]"
          :class="[!media && sectionBgClass(tileBg === 'dark' ? 'accent' : 'dark'), !(pick || rootCategories.length || hasStatus) && 'md:row-span-2']"
          v-bind="pv.field('media')"
        >
          <SectionMedia v-if="media" :src="media" :src-mobile="mediaMobile" :position="focal" eager sizes="(max-width: 768px) 100vw, 50vw" class="vy-zoom absolute inset-0" />
          <div v-else class="absolute inset-0" aria-hidden="true">
            <BrandBackdrop :pattern="pattern === 'noise' ? 'noise' : 'aurora'" force="aurora" />
            <span class="absolute inset-0 flex items-center justify-center font-heading text-8xl font-bold tracking-tighter opacity-90 sm:text-9xl">{{ initials(store.name) }}</span>
          </div>
        </div>
        <ProductTile v-if="pick" :product="pick" size="md" class="min-h-[13rem] sm:min-h-[15rem]" :class="!hasStatus && rootCategories.length < 2 && 'col-span-2'" sizes="(max-width: 768px) 100vw, 25vw" />
        <NuxtLink
          v-else-if="rootCategories.length"
          :to="to(`/c/${rootCategories[0]!.slug}`)"
          class="vy-card vy-tile vy-bg-accent group flex min-h-[13rem] flex-col justify-between p-5 sm:min-h-[15rem]"
          :class="!hasStatus && rootCategories.length < 2 && 'col-span-2'"
        >
          <Sparkles class="h-6 w-6" aria-hidden="true" />
          <span>
            <span class="block font-heading text-2xl font-bold leading-tight">{{ rootCategories[0]!.name }}</span>
            <span class="mt-1 inline-flex items-center gap-1 text-sm opacity-85">{{ cta }} <ArrowUpRight class="h-4 w-4 transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden="true" /></span>
          </span>
        </NuxtLink>
        <div
          v-if="hasStatus"
          class="vy-card flex min-h-[13rem] flex-col justify-between gap-4 rounded-theme-lg border border-line bg-surface p-4 sm:min-h-[15rem] sm:p-5"
          :class="!(pick || rootCategories.length) && 'col-span-2'"
        >
          <div v-if="openState">
            <span class="relative mb-3 flex h-3 w-3" aria-hidden="true">
              <span class="absolute inset-0 rounded-full" :class="openState.open ? 'bg-emerald-500' : 'bg-red-500'" />
              <span v-if="openState.open" class="absolute inset-0 animate-ping rounded-full bg-emerald-500/60 motion-reduce:hidden" />
            </span>
            <p class="font-heading text-base font-bold leading-tight sm:text-xl">{{ openText }}</p>
          </div>
          <dl v-if="mainZone" class="space-y-2 text-xs sm:text-sm">
            <div class="flex items-center gap-2">
              <Truck class="h-4 w-4 shrink-0 text-primary-text" aria-hidden="true" />
              <dt class="text-muted">{{ textOf(section, 'deliveryFrom') }}</dt>
              <dd class="ml-auto font-bold tabular-nums">{{ money(minCost) }}</dd>
            </div>
            <div v-if="mainZone.etaMinutes" class="flex items-center gap-2">
              <Clock class="h-4 w-4 shrink-0 text-primary-text" aria-hidden="true" />
              <dt class="text-muted">{{ textOf(section, 'eta') }}</dt>
              <dd class="ml-auto font-bold tabular-nums">~{{ mainZone.etaMinutes }} min</dd>
            </div>
          </dl>
        </div>
        <nav
          v-else-if="rootCategories.length > 1"
          :aria-label="`Categorías de ${store.name}`"
          class="vy-card flex min-h-[13rem] flex-col justify-end gap-1 rounded-theme-lg border border-line bg-surface p-4 sm:min-h-[15rem] sm:p-5"
        >
          <NuxtLink
            v-for="c in rootCategories.slice(pick ? 0 : 1, pick ? 4 : 5)"
            :key="c.id"
            :to="to(`/c/${c.slug}`)"
            class="group flex min-h-[44px] items-center justify-between gap-2 border-b border-line font-semibold last:border-0"
          >
            {{ c.name }} <ArrowUpRight class="h-4 w-4 text-muted transition group-hover:text-ink" aria-hidden="true" />
          </NuxtLink>
        </nav>
      </div>
    </div>

    <!-- mesh: malla / aurora a sangre, titular enorme e imágenes flotantes -->
    <template v-else-if="variant === 'mesh'">
      <div class="absolute inset-0 -z-10"><BrandBackdrop :pattern="pattern" :force="pattern === 'aurora' ? null : 'mesh'" /></div>
      <div class="wrap grid min-h-[72svh] items-center gap-10 py-14 sm:py-20 lg:grid-cols-12">
        <div class="vy-head vy-intro relative z-10" :class="floaters.length || media ? 'lg:col-span-7' : 'lg:col-span-12'">
          <p class="vy-eyebrow mb-5 inline-flex items-center gap-2 rounded-full bg-ink/10 px-3 py-1.5" v-bind="pv.field('eyebrow')"><StoreIcon :name="section.icon" class="h-4 w-4" />{{ eyebrow }}</p>
          <h1 id="hero-title" class="!text-current" :class="ts(floaters.length || media ? 'vy-display' : 'vy-display-xl')" v-bind="pv.field('title')">{{ title }}</h1>
          <p v-if="section.subtitle" class="vy-sub mt-8 max-w-xl text-lg opacity-90 sm:text-xl" v-bind="pv.field('subtitle')">{{ section.subtitle }}</p>
          <p v-if="section.body" class="vy-body mt-3 max-w-xl whitespace-pre-line opacity-85" v-bind="pv.field('body')">{{ section.body }}</p>
          <SectionButtons :section="section" :store="store" :legacy-label="cta" :legacy-trailing="ArrowRight" legacy-class="shadow-lg" class="mt-8">
            <span v-if="openState && showChips" class="inline-flex items-center gap-1.5 rounded-full bg-ink/10 px-3 py-2 text-sm font-medium">
              <span class="h-2 w-2 rounded-full" :class="openState.open ? 'bg-emerald-400' : 'bg-red-400'" aria-hidden="true" />
              {{ openText }}
            </span>
          </SectionButtons>
        </div>
        <div v-if="media" class="vy-img relative aspect-[4/3] overflow-hidden rounded-theme-lg lg:hidden" v-bind="pv.field('media')">
          <SectionMedia :src="media" :src-mobile="mediaMobile" :position="focal" eager sizes="100vw" />
        </div>
        <div v-if="floaters.length || media" class="relative hidden aspect-square lg:col-span-5 lg:block">
          <div v-if="media" class="vy-float vy-img absolute left-[10%] top-[10%] w-[62%] overflow-hidden rounded-theme-lg shadow-2xl" style="--vy-rot: -2deg" v-bind="pv.field('media')">
            <div class="aspect-[4/5]"><SectionMedia :src="media" :position="focal" eager sizes="30vw" /></div>
          </div>
          <NuxtLink
            v-for="(p, i) in floaters"
            :key="p.id"
            :to="to(`/p/${p.slug}`)"
            class="vy-float vy-glass absolute overflow-hidden rounded-theme-lg p-2"
            :class="FLOAT_POS[(i + (media ? 1 : 0)) % FLOAT_POS.length]"
          >
            <img :src="p.image!.url" :alt="p.name" loading="eager" decoding="async" class="aspect-square w-full rounded-theme object-cover" />
            <span class="flex items-center justify-between gap-2 px-1 pb-0.5 pt-2 text-xs font-semibold"><span class="truncate">{{ p.name }}</span><span class="tabular-nums">{{ money(p.price) }}</span></span>
          </NuxtLink>
        </div>
      </div>
    </template>

    <!-- marquee: titular gigante en movimiento (el h1 real está una vez, para lectores de pantalla) -->
    <div v-else-if="variant === 'marquee'" class="py-10 sm:py-16">
      <h1 id="hero-title" class="sr-only">{{ title }}</h1>
      <div class="border-y border-ink/15 py-3 sm:py-5" aria-hidden="true" v-bind="pv.field('title')">
        <VyMarquee :count="marqueeReps * 2" :fill="0" speed="slow" gap="md" tag="div" :fade="false" :pausable="false">
          <span
            v-for="n in marqueeReps"
            :key="n"
            class="vy-display-xl inline-flex items-center gap-[.25em] whitespace-nowrap"
            :class="[n > 1 && 'vy-mq-rep', n % 2 === 0 && 'vy-outline-text']"
          >{{ title }}<StoreIcon :name="section.icon" :fallback="Sparkles" class="h-[.5em] w-[.5em] shrink-0 text-primary-text" /></span>
        </VyMarquee>
      </div>
      <div class="wrap mt-8 grid items-end gap-8 sm:mt-12 md:grid-cols-12">
        <div class="vy-head vy-intro md:col-span-7">
          <p class="vy-eyebrow mb-4 inline-flex items-center gap-2 text-primary-text" v-bind="pv.field('eyebrow')"><StoreIcon :name="section.icon" class="h-4 w-4" />{{ eyebrow }}</p>
          <p v-if="section.subtitle" class="vy-sub max-w-xl font-heading text-2xl font-semibold leading-snug sm:text-3xl" v-bind="pv.field('subtitle')">{{ section.subtitle }}</p>
          <p v-if="section.body" class="vy-body mt-3 max-w-xl whitespace-pre-line text-muted" v-bind="pv.field('body')">{{ section.body }}</p>
          <SectionButtons :section="section" :store="store" :legacy-label="cta" :legacy-trailing="ArrowRight" class="mt-7">
            <span v-if="openState && showChips" class="inline-flex items-center gap-1.5 text-sm font-medium text-muted">
              <span class="h-2 w-2 rounded-full" :class="openState.open ? 'bg-emerald-500' : 'bg-red-500'" aria-hidden="true" />
              {{ openText }}
            </span>
          </SectionButtons>
        </div>
        <div v-if="media" class="vy-img relative aspect-[4/3] overflow-hidden rounded-theme-lg md:col-span-5" v-bind="pv.field('media')">
          <SectionMedia :src="media" :src-mobile="mediaMobile" :position="focal" eager sizes="(max-width: 768px) 100vw, 40vw" />
        </div>
      </div>
    </div>

    <!-- split -->
    <div v-else-if="variant === 'split'" class="wrap grid items-center gap-8 py-10 sm:py-14 md:grid-cols-2 md:gap-12 lg:py-20">
      <div class="vy-head vy-intro">
        <p class="vy-eyebrow mb-4 inline-flex items-center gap-2 text-primary-text" v-bind="pv.field('eyebrow')"><StoreIcon :name="section.icon" class="h-4 w-4" />{{ eyebrow }}</p>
        <h1 id="hero-title" :class="ts(template === 'wholesale' ? 'font-heading text-3xl font-bold leading-[1.05] sm:text-5xl' : 'vy-display-md')" v-bind="pv.field('title')">{{ title }}</h1>
        <p v-if="section.subtitle" class="vy-sub mt-4 max-w-lg text-base text-muted sm:text-lg" v-bind="pv.field('subtitle')">{{ section.subtitle }}</p>
        <p v-if="section.body" class="vy-body mt-3 max-w-lg whitespace-pre-line text-muted" v-bind="pv.field('body')">{{ section.body }}</p>
        <SectionButtons :section="section" :store="store" :legacy-label="cta" :legacy-trailing="ArrowRight" class="mt-7">
          <span v-if="openState && showChips" class="inline-flex items-center gap-1.5 text-sm font-medium text-muted">
            <span class="h-2 w-2 rounded-full" :class="openState.open ? 'bg-emerald-500' : 'bg-red-500'" aria-hidden="true" />
            {{ openText }}
          </span>
        </SectionButtons>
      </div>
      <div
        class="vy-img relative aspect-[4/3] overflow-hidden rounded-theme-lg md:aspect-[4/5] lg:aspect-square"
        :class="!media && sectionBgClass(bg === 'primary' ? 'dark' : 'primary')"
        v-bind="pv.field('media')"
      >
        <SectionMedia v-if="media" :src="media" :src-mobile="mediaMobile" :position="focal" eager sizes="(max-width: 768px) 100vw, 50vw" />
        <div v-else class="absolute inset-0" aria-hidden="true">
          <div class="absolute inset-0 opacity-[.14]"><DecorPattern :pattern="pattern === 'none' ? 'circles' : pattern" :scale="1.4" /></div>
          <div class="absolute -right-10 -top-10 h-56 w-56 rounded-full bg-accent/70" />
          <div class="absolute -bottom-16 -left-10 h-64 w-64 rounded-full bg-ink/10" />
          <span class="absolute inset-0 flex items-center justify-center font-heading text-8xl font-bold tracking-tight sm:text-9xl">{{ initials(store.name) }}</span>
        </div>
      </div>
    </div>

    <!-- minimal -->
    <div v-else-if="variant === 'minimal'" class="wrap border-b border-line py-12 sm:py-20">
      <div class="vy-head vy-intro">
        <p class="vy-eyebrow mb-5 inline-flex items-center gap-2 text-muted" v-bind="pv.field('eyebrow')"><StoreIcon :name="section.icon" class="h-4 w-4" />{{ eyebrow }}</p>
        <h1 id="hero-title" class="max-w-5xl font-semibold" :class="ts('vy-display')" v-bind="pv.field('title')">{{ title }}</h1>
      </div>
      <div class="vy-head mt-6 flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
        <div v-if="section.subtitle || section.body">
          <p v-if="section.subtitle" class="vy-sub max-w-lg text-base text-muted sm:text-lg" v-bind="pv.field('subtitle')">{{ section.subtitle }}</p>
          <p v-if="section.body" class="vy-body mt-3 max-w-lg whitespace-pre-line text-muted" v-bind="pv.field('body')">{{ section.body }}</p>
        </div>
        <SectionButtons :section="section" :store="store" :legacy-label="cta" :legacy-trailing="ArrowRight" class="shrink-0 self-start sm:self-auto" />
      </div>
      <div v-if="media" class="vy-img mt-10 aspect-[16/9] overflow-hidden rounded-theme-lg sm:aspect-[21/9]" v-bind="pv.field('media')"><SectionMedia :src="media" :src-mobile="mediaMobile" :position="focal" eager /></div>
    </div>

    <!-- editorial -->
    <div v-else class="wrap py-8 sm:py-14">
      <div class="mb-8 flex items-center justify-between gap-4 border-b border-ink/80 pb-3 text-muted">
        <p class="vy-eyebrow inline-flex items-center gap-2" v-bind="pv.field('eyebrow')"><StoreIcon :name="section.icon" class="h-4 w-4" />{{ eyebrow }}</p>
        <p class="vy-eyebrow hidden sm:block">Temporada {{ year }}</p>
      </div>
      <div class="grid items-end gap-8 md:grid-cols-12 md:gap-10">
        <div class="vy-head vy-intro md:col-span-7">
          <h1 id="hero-title" class="font-semibold" :class="ts('vy-display')" v-bind="pv.field('title')">{{ title }}</h1>
          <p v-if="section.subtitle" class="vy-sub mt-6 max-w-md text-base leading-relaxed text-muted sm:text-lg" v-bind="pv.field('subtitle')">{{ section.subtitle }}</p>
          <p v-if="section.body" class="vy-body mt-3 max-w-md whitespace-pre-line leading-relaxed text-muted" v-bind="pv.field('body')">{{ section.body }}</p>
          <SectionButtons :section="section" :store="store" :legacy-label="cta" legacy-variant="link" :legacy-trailing="ArrowRight" class="mt-8" />
        </div>
        <div class="vy-img relative aspect-[4/3] overflow-hidden rounded-theme sm:aspect-[3/4] md:col-span-5" :class="!media && 'bg-surface'" v-bind="pv.field('media')">
          <SectionMedia v-if="media" :src="media" :src-mobile="mediaMobile" :position="focal" eager sizes="(max-width: 768px) 100vw, 40vw" />
          <div v-else class="absolute inset-0" aria-hidden="true">
            <div class="absolute inset-0 text-primary-text opacity-[.10]"><DecorPattern :pattern="pattern === 'none' ? 'grid' : pattern" /></div>
            <div class="absolute inset-6 border border-ink/20" />
            <div class="absolute bottom-0 left-0 h-1/3 w-1/2 bg-accent/80" />
            <span class="absolute inset-0 flex items-center justify-center font-heading text-8xl font-semibold italic sm:text-9xl">{{ initials(store.name) }}</span>
          </div>
        </div>
      </div>
    </div>
    </template>
  </SectionShell>
</template>
