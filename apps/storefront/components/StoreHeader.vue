<script setup lang="ts">
import { initials } from '~/utils/availability';
import { Search, ShoppingBag } from 'lucide-vue-next';
import type { StoreInfo } from '~/types/api';

const props = defineProps<{ store: StoreInfo; hideCart?: boolean }>();
const { to } = useStoreLinks();
const cart = useCart();
const theme = useStoreTheme();
const centered = computed(() => theme.value.tokens.template === 'boutique');
const openState = computed(() => (theme.value.tokens.template === 'menu' ? storeOpenState(props.store.locations) : null));
</script>

<template>
  <header class="sticky top-0 z-30 border-b border-line/70 bg-bg/85 backdrop-blur-md supports-[backdrop-filter]:bg-bg/75">
    <div class="wrap flex h-[60px] items-center gap-2" :class="centered && 'justify-between'">
      <NuxtLink :to="to('')" class="flex min-w-0 items-center gap-2.5 rounded-theme-sm" :class="centered && 'sm:absolute sm:left-1/2 sm:-translate-x-1/2'" :aria-label="`${store.name}, inicio`">
        <img v-if="store.logoUrl" :src="store.logoUrl" :alt="`Logo de ${store.name}`" width="36" height="36" class="h-9 w-9 rounded-full object-cover" />
        <span v-else class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary font-heading text-sm font-bold text-on-primary" aria-hidden="true">{{ initials(store.name) }}</span>
        <span class="truncate font-heading text-lg font-bold" :class="centered && 'tracking-tight sm:text-xl'">{{ store.name }}</span>
      </NuxtLink>
      <span v-if="openState" class="ml-1 hidden items-center gap-1.5 rounded-full bg-surface px-2.5 py-1 text-xs font-medium text-muted md:inline-flex">
        <span class="h-2 w-2 rounded-full" :class="openState.open ? 'bg-emerald-500' : 'bg-red-500'" aria-hidden="true" />
        {{ openState.text }}
      </span>
      <div class="ml-auto flex items-center gap-1">
        <NuxtLink :to="to('/buscar')" class="icon-btn" aria-label="Buscar productos">
          <Search class="h-5 w-5" aria-hidden="true" />
        </NuxtLink>
        <button
          v-if="!hideCart"
          type="button"
          class="icon-btn relative"
          :aria-label="`Abrir carrito, ${cart.count.value} ${cart.count.value === 1 ? 'producto' : 'productos'}`"
          aria-haspopup="dialog"
          :aria-expanded="cart.open.value"
          @click="cart.open.value = true"
        >
          <ShoppingBag :key="`bag-${cart.bump.value}`" class="h-5 w-5" :class="cart.bump.value > 0 && 'animate-pop'" aria-hidden="true" />
          <span
            v-if="cart.count.value > 0"
            :key="cart.bump.value"
            class="absolute right-0.5 top-0.5 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-accent px-1 text-[11px] font-bold tabular-nums text-on-accent animate-bump"
            aria-hidden="true"
          >{{ cart.count.value > 99 ? '99+' : cart.count.value }}</span>
        </button>
      </div>
    </div>
  </header>
</template>
