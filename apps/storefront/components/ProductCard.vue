<script setup lang="ts">
// Plantillas: "menu" = fila horizontal con imagen a la derecha; resto = tarjeta vertical (grid/boutique).
// Sin comentarios en la raíz del template: en desarrollo convertirían el componente en fragmento y se perderían los atributos heredados (class).
import { money } from '~/utils/format';
import { Plus, Loader2, ChevronRight } from 'lucide-vue-next';
import type { ProductCard } from '~/types/api';

const props = withDefaults(
  defineProps<{ product: ProductCard; template?: string; cardStyle?: string; eager?: boolean; feature?: boolean; ratio?: string }>(),
  { template: 'grid', cardStyle: 'shadow', eager: false, feature: false, ratio: undefined },
);

const { to } = useStoreLinks();
const { quickAdd, busy } = useQuickAdd();
const href = computed(() => to(`/p/${props.product.slug}`));
const soldOut = computed(() => props.product.availability === 'SOLD_OUT');
const full = computed(() => props.cardStyle === 'full-image');
const ratio = computed(() => props.ratio || productImageRatio(props.template, 'auto', props.feature));
const sizes = computed(() => (props.template === 'boutique' ? '(max-width: 640px) 50vw, 33vw' : '(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 20vw'));
const cardClass = computed(() => `card-${props.cardStyle}`);
const gt = useGlobalText();
const addLabel = computed(() => (props.product.hasVariants ? `Ver opciones de ${props.product.name}` : `${gt('addToCart')} ${props.product.name} al carrito`));
</script>

<template>
  <article v-if="template === 'menu'" :class="cardClass" class="group !flex-row items-stretch gap-3 p-3">
    <NuxtLink :to="href" class="flex min-w-0 flex-1 flex-col justify-between gap-2 rounded-theme-sm focus-visible:outline-offset-4">
      <div>
        <h3 class="line-clamp-2 font-heading text-base font-semibold leading-snug">{{ product.name }}</h3>
        <p v-if="product.brand" class="mt-0.5 text-sm text-muted">{{ product.brand }}</p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <PriceTag :price="product.price" :compare-at="product.compareAtPrice" :from="product.hasVariants" size="sm" />
        <AvailabilityBadge :value="product.availability" :on-demand-days="product.onDemandDays" quiet />
      </div>
    </NuxtLink>
    <div class="relative w-24 shrink-0 sm:w-28">
      <NuxtLink :to="href" tabindex="-1" aria-hidden="true">
        <SmartImage :src="product.image?.url" :blur="product.image?.blurDataUrl" :alt="product.name" :name="product.name" :width="product.image?.width" :height="product.image?.height" ratio="1/1" sizes="112px" icon-size="sm" class="rounded-theme" :class="soldOut && 'grayscale'" />
      </NuxtLink>
      <button
        v-if="!soldOut"
        type="button"
        class="absolute -bottom-2 -right-2 flex h-10 w-10 items-center justify-center rounded-full bg-primary text-on-primary shadow-lg transition hover:scale-105 active:scale-95"
        :aria-label="addLabel"
        :disabled="busy"
        @click="quickAdd(product)"
      >
        <Loader2 v-if="busy" class="h-4 w-4 animate-spin" aria-hidden="true" />
        <Plus v-else class="h-5 w-5" aria-hidden="true" />
      </button>
    </div>
  </article>


  <article v-else :class="cardClass" class="vy-tilt group">
    <div class="vy-card-media relative">
      <NuxtLink :to="href" class="block" :aria-label="product.name">
        <SmartImage
          :src="product.image?.url"
          :blur="product.image?.blurDataUrl"
          :alt="product.name"
          :name="product.name"
          :width="product.image?.width"
          :height="product.image?.height"
          :ratio="ratio"
          :sizes="sizes"
          :eager="eager"
          :icon-size="template === 'boutique' ? 'lg' : 'md'"
          class="transition duration-500"
          :class="[full || cardStyle === 'minimal' ? 'rounded-theme' : '', soldOut && 'grayscale-[.6] opacity-80']"
        >
          <div v-if="full" class="pointer-events-none absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-black/75 via-black/30 to-transparent" />
        </SmartImage>
      </NuxtLink>
      <div class="pointer-events-none absolute left-2 top-2 flex flex-col items-start gap-1">
        <span v-if="product.compareAtPrice && product.compareAtPrice > product.price" class="badge-sale shadow-sm">Oferta</span>
        <AvailabilityBadge v-if="product.availability !== 'AVAILABLE'" :value="product.availability" :on-demand-days="product.onDemandDays" class="shadow-sm" />
      </div>
      <button
        v-if="!soldOut"
        type="button"
        class="vy-add absolute bottom-2 right-2 flex h-11 w-11 items-center justify-center rounded-full bg-bg/95 text-ink shadow-lg ring-1 ring-black/5 backdrop-blur transition hover:scale-105 hover:bg-primary hover:text-on-primary active:scale-95"
        :class="full && 'bottom-auto top-2'"
        :aria-label="addLabel"
        :disabled="busy"
        @click="quickAdd(product)"
      >
        <Loader2 v-if="busy" class="h-4 w-4 animate-spin" aria-hidden="true" />
        <ChevronRight v-else-if="product.hasVariants" class="h-5 w-5" aria-hidden="true" />
        <Plus v-else class="h-5 w-5" aria-hidden="true" />
      </button>
      <NuxtLink v-if="full" :to="href" tabindex="-1" aria-hidden="true" class="absolute inset-x-0 bottom-0 p-3 text-white">
        <p v-if="product.brand" class="text-[11px] font-medium uppercase tracking-[.14em] text-white/80">{{ product.brand }}</p>
        <h3 class="line-clamp-2 font-heading font-semibold leading-tight text-white" :class="template === 'boutique' ? 'text-lg' : 'text-sm'">{{ product.name }}</h3>
        <p class="mt-1 font-bold tabular-nums text-white">
          <span v-if="product.hasVariants" class="text-xs font-medium text-white/80">Desde </span>{{ money(product.price) }}
          <span v-if="product.compareAtPrice && product.compareAtPrice > product.price" class="ml-1 text-xs font-medium text-white/75 line-through">{{ money(product.compareAtPrice) }}</span>
        </p>
      </NuxtLink>
    </div>
    <NuxtLink v-if="!full" :to="href" class="flex flex-1 flex-col gap-1" :class="cardStyle === 'minimal' || cardStyle === 'lift' ? 'px-0.5 pt-3' : 'p-3'">
      <p v-if="product.brand && template === 'boutique'" class="text-[11px] font-medium uppercase tracking-[.14em] text-muted">{{ product.brand }}</p>
      <h3 class="line-clamp-2 font-heading font-semibold leading-snug text-ink" :class="feature ? 'text-lg sm:text-2xl' : template === 'boutique' ? 'text-base sm:text-lg' : 'text-sm sm:text-[15px]'">{{ product.name }}</h3>
      <PriceTag class="mt-auto pt-1" :price="product.price" :compare-at="product.compareAtPrice" :from="product.hasVariants" :size="template === 'boutique' ? 'md' : 'sm'" />
    </NuxtLink>
    <span v-else class="sr-only">{{ product.name }}, {{ money(product.price) }}</span>
  </article>
</template>
