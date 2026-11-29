<script setup lang="ts">
// Celda de producto para bento y rail: foto a sangre con velo inferior y texto blanco (contraste
// garantizado por .vy-shade), zoom suave al pasar el cursor y botón de agregar. Sin comentarios
// en la raíz del template (se perderían los atributos heredados).
import { money } from '~/utils/format';
import { ArrowUpRight, ChevronRight, Loader2, Plus } from 'lucide-vue-next';
import type { ProductCard } from '~/types/api';

const props = withDefaults(
  defineProps<{ product: ProductCard; size?: 'sm' | 'md' | 'lg'; ratio?: string | null; eager?: boolean; sizes?: string }>(),
  { size: 'md', ratio: null, eager: false, sizes: '(max-width: 768px) 50vw, 25vw' },
);
const { to } = useStoreLinks();
const { quickAdd, busy } = useQuickAdd();
const gt = useGlobalText();
const href = computed(() => to(`/p/${props.product.slug}`));
const soldOut = computed(() => props.product.availability === 'SOLD_OUT');
const onSale = computed(() => !!props.product.compareAtPrice && props.product.compareAtPrice > props.product.price);
const addLabel = computed(() => (props.product.hasVariants ? `Ver opciones de ${props.product.name}` : `${gt('addToCart')} ${props.product.name} al carrito`));
const nameClass = computed(() => (props.size === 'lg' ? 'text-2xl sm:text-4xl' : props.size === 'sm' ? 'text-sm sm:text-base' : 'text-base sm:text-xl'));
</script>

<template>
  <article class="vy-tile vy-card vy-tilt group h-full bg-surface" :class="!ratio && 'min-h-[160px]'" :style="ratio ? { aspectRatio: ratio } : undefined">
    <SmartImage
      :src="product.image?.url"
      :blur="product.image?.blurDataUrl"
      :alt="product.name"
      :name="product.name"
      :width="product.image?.width"
      :height="product.image?.height"
      :sizes="sizes"
      :eager="eager"
      :icon-size="size === 'lg' ? 'lg' : 'md'"
      class="vy-zoom vy-img !absolute inset-0 h-full w-full"
      :class="soldOut && 'grayscale-[.6]'"
    />
    <NuxtLink :to="href" class="vy-shade absolute inset-0 flex flex-col justify-end p-4 text-white sm:p-5" :class="size === 'lg' && 'sm:p-7'">
      <span class="pointer-events-none absolute left-3 top-3 flex flex-col items-start gap-1">
        <span v-if="onSale" class="badge-sale shadow-sm">Oferta</span>
        <AvailabilityBadge v-if="product.availability !== 'AVAILABLE'" :value="product.availability" :on-demand-days="product.onDemandDays" class="shadow-sm" />
      </span>
      <span v-if="product.brand" class="mb-1 text-[11px] font-semibold uppercase tracking-[.16em] text-white/85">{{ product.brand }}</span>
      <span class="line-clamp-2 font-heading font-semibold leading-[1.05] tracking-tight text-white [text-shadow:0_1px_12px_rgb(0_0_0/.35)]" :class="nameClass">{{ product.name }}</span>
      <span class="mt-2 flex items-center gap-2 font-bold tabular-nums text-white">
        <span><span v-if="product.hasVariants" class="text-xs font-medium text-white/85">Desde </span>{{ money(product.price) }}</span>
        <span v-if="onSale" class="text-xs font-medium text-white/80 line-through">{{ money(product.compareAtPrice!) }}</span>
        <ArrowUpRight class="ml-auto h-5 w-5 opacity-80 transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden="true" />
      </span>
    </NuxtLink>
    <button
      v-if="!soldOut"
      type="button"
      class="vy-add absolute right-3 top-3 flex h-11 w-11 items-center justify-center rounded-full bg-bg/95 text-ink shadow-lg ring-1 ring-black/5 backdrop-blur hover:bg-primary hover:text-on-primary"
      :aria-label="addLabel"
      :disabled="busy"
      @click="quickAdd(product)"
    >
      <Loader2 v-if="busy" class="h-4 w-4 animate-spin" aria-hidden="true" />
      <ChevronRight v-else-if="product.hasVariants" class="h-5 w-5" aria-hidden="true" />
      <Plus v-else class="h-5 w-5" aria-hidden="true" />
    </button>
  </article>
</template>
