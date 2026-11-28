<script setup lang="ts">
import { initials } from '~/utils/availability';
import { Quote, Star } from 'lucide-vue-next';
import type { StoreSection } from '~/types/api';

defineProps<{ section: StoreSection }>();
</script>

<template>
  <section v-if="section.items?.length" class="py-d4" :aria-labelledby="`s-${section.id}`">
    <div class="wrap">
      <h2 :id="`s-${section.id}`" class="section-title mb-d2">{{ section.title || 'Lo que dicen nuestros clientes' }}</h2>
      <ul class="no-scrollbar -mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 lg:grid-cols-3">
        <li v-for="(t, i) in section.items" :key="i" class="w-[82%] shrink-0 snap-center sm:w-auto">
          <figure class="relative h-full rounded-theme-lg bg-surface p-d3">
            <Quote class="absolute right-4 top-4 h-8 w-8 text-primary/15" aria-hidden="true" />
            <div class="mb-2 flex gap-0.5 text-accent" aria-label="5 de 5 estrellas">
              <Star v-for="n in 5" :key="n" class="h-4 w-4 fill-current" aria-hidden="true" />
            </div>
            <p class="font-heading text-lg font-semibold leading-snug">{{ t.title }}</p>
            <blockquote v-if="t.body" class="mt-2 whitespace-pre-line text-[15px] leading-relaxed text-muted">{{ t.body }}</blockquote>
            <figcaption v-if="t.author" class="mt-4 flex items-center gap-2 text-sm font-semibold">
              <span class="flex h-8 w-8 items-center justify-center rounded-full bg-primary text-xs text-on-primary" aria-hidden="true">{{ initials(t.author) }}</span>
              {{ t.author }}
            </figcaption>
          </figure>
        </li>
      </ul>
    </div>
  </section>
</template>
