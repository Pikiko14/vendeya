<script setup lang="ts">
import { initials } from '~/utils/availability';
import { Quote, Star } from 'lucide-vue-next';
import { sectionVariant } from '@vendeya/shared';
import type { StoreInfo, StoreSection } from '~/types/api';

/**
 * Testimonios reales del comercio (si no hay, la sección no se muestra).
 * Variantes: cards (tarjetas con estrellas), quote (cita grande protagonista), grid (muro de reseñas).
 */
const props = defineProps<{ section: StoreSection; store?: StoreInfo }>();
const pv = usePreviewAttrs();
const variant = computed(() => sectionVariant(props.section));
const items = computed(() => props.section.items ?? []);
const title = computed(() => props.section.title || 'Lo que dicen nuestros clientes');
</script>

<template>
  <SectionShell v-if="items.length" :section="section" class="py-d4" :class="(section.background ?? 'default') !== 'default' && 'py-d6'">
    <div class="wrap">
      <!-- Cita protagonista -->
      <template v-if="variant === 'quote'">
        <SectionHeader :section="section" :store="store" :title="title" title-class="vy-eyebrow text-center text-muted" icon-class="h-4 w-4" class="mb-d2 text-center" />
        <ScrollRow :label="title" :edge="false">
          <li v-for="(t, i) in items" :key="t.id ?? i" class="w-full shrink-0" v-bind="pv.item(i)">
            <figure class="mx-auto max-w-3xl px-2 text-center sm:px-12">
              <StoreIcon :name="t.icon" :fallback="Quote" class="mx-auto mb-4 h-10 w-10 text-primary-text opacity-60" />
              <blockquote>
                <p class="font-heading text-2xl font-semibold leading-snug sm:text-4xl">“{{ t.title }}”</p>
                <p v-if="t.body" class="mx-auto mt-4 max-w-2xl whitespace-pre-line text-base leading-relaxed text-muted sm:text-lg">{{ t.body }}</p>
              </blockquote>
              <figcaption v-if="t.author" class="mt-6 inline-flex items-center gap-3 text-sm font-semibold">
                <span class="flex h-10 w-10 items-center justify-center rounded-full bg-primary text-xs text-on-primary" aria-hidden="true">{{ initials(t.author) }}</span>
                {{ t.author }}
              </figcaption>
              <p v-if="items.length > 1" class="mt-4 text-xs tabular-nums text-muted">{{ i + 1 }} / {{ items.length }}</p>
            </figure>
          </li>
        </ScrollRow>
      </template>

      <!-- Muro (columnas tipo mampostería) -->
      <template v-else-if="variant === 'grid'">
        <SectionHeader :section="section" :store="store" :title="title" class="mb-d3" />
        <ul class="vy-cols-masonry columns-1 gap-4 sm:columns-2 lg:columns-3">
          <li v-for="(t, i) in items" :key="t.id ?? i" class="mb-4 break-inside-avoid" v-bind="pv.item(i)">
            <figure class="vy-card rounded-theme-lg border border-line bg-bg p-d2">
              <blockquote>
                <p class="flex items-start gap-2 font-semibold leading-snug"><StoreIcon :name="t.icon" class="mt-0.5 h-4 w-4 shrink-0 text-primary-text" />{{ t.title }}</p>
                <p v-if="t.body" class="mt-2 whitespace-pre-line text-[15px] leading-relaxed text-muted">{{ t.body }}</p>
              </blockquote>
              <figcaption v-if="t.author" class="mt-4 flex items-center gap-2 border-t border-line pt-3 text-sm font-medium">
                <span class="flex h-8 w-8 items-center justify-center rounded-full bg-primary-soft text-xs font-bold text-primary-text" aria-hidden="true">{{ initials(t.author) }}</span>
                {{ t.author }}
              </figcaption>
            </figure>
          </li>
        </ul>
      </template>

      <!-- Tarjetas -->
      <template v-else>
        <SectionHeader :section="section" :store="store" :title="title" class="mb-d2" />
        <ul class="vy-cols no-scrollbar -mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 lg:grid-cols-3">
          <li v-for="(t, i) in items" :key="t.id ?? i" class="w-[82%] shrink-0 snap-center sm:w-auto" v-bind="pv.item(i)">
            <figure class="vy-card relative h-full rounded-theme-lg bg-surface p-d3">
              <StoreIcon :name="t.icon" :fallback="Quote" class="absolute right-4 top-4 h-8 w-8" :class="t.icon ? 'text-primary-text opacity-40' : 'text-primary/15'" />
              <div class="mb-2 flex gap-0.5 text-accent" role="img" aria-label="5 de 5 estrellas">
                <Star v-for="n in 5" :key="n" class="h-4 w-4 fill-current" aria-hidden="true" />
              </div>
              <blockquote>
                <p class="font-heading text-lg font-semibold leading-snug">{{ t.title }}</p>
                <p v-if="t.body" class="mt-2 whitespace-pre-line text-[15px] leading-relaxed text-muted">{{ t.body }}</p>
              </blockquote>
              <figcaption v-if="t.author" class="mt-4 flex items-center gap-2 text-sm font-semibold">
                <span class="flex h-8 w-8 items-center justify-center rounded-full bg-primary text-xs text-on-primary" aria-hidden="true">{{ initials(t.author) }}</span>
                {{ t.author }}
              </figcaption>
            </figure>
          </li>
        </ul>
      </template>
    </div>
  </SectionShell>
</template>
