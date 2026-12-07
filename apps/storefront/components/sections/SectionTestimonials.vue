<script setup lang="ts">
import { initials } from '~/utils/availability';
import { Quote, Star } from 'lucide-vue-next';
import { isSampleTestimonial, sectionVariant } from '@vendeya/shared';
import type { StoreInfo, StoreSection } from '~/types/api';

/**
 * Testimonios reales del comercio (si no hay, la sección no se muestra).
 * Variantes: cards (tarjetas con estrellas), quote (cita grande protagonista), grid (muro de reseñas),
 * marquee (dos cintas en sentidos opuestos; cada reseña real aparece una vez) y bento.
 */
const props = defineProps<{ section: StoreSection; store?: StoreInfo }>();
const pv = usePreviewAttrs();
const variant = computed(() => sectionVariant(props.section));
// Los testimonios de ejemplo (plantilla con IA) solo se ven en la vista previa del editor, nunca al público.
const preview = useVyPreview();
const items = computed(() => (props.section.items ?? []).filter((t) => preview.value || !isSampleTestimonial(t)));
const title = computed(() => props.section.title || 'Lo que dicen nuestros clientes');
const indexed = computed(() => items.value.map((t, i) => ({ t, i })));
/** Marquesina: con 4+ reseñas se reparten en dos filas (cada una aparece una sola vez). */
const rows = computed(() => {
  const list = indexed.value;
  if (list.length < 4) return [list];
  const half = Math.ceil(list.length / 2);
  return [list.slice(0, half), list.slice(half)];
});
const bentoList = computed(() => indexed.value.slice(0, 10));
const leadTone = computed(() => (props.section.background === 'primary' ? 'vy-bg-dark' : 'vy-bg-primary'));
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

      <!-- Marquesina: dos filas en sentidos opuestos -->
      <template v-else-if="variant === 'marquee'">
        <SectionHeader :section="section" :store="store" :title="title" class="mb-d3" />
        <div class="-mx-4 space-y-4 sm:-mx-6 lg:mx-0">
          <VyMarquee v-for="(row, r) in rows" :key="r" :count="row.length" :reverse="r === 1" speed="slow" gap="sm" :pausable="r === rows.length - 1">
            <template #default="{ clone }">
              <li v-for="{ t, i } in row" :key="t.id ?? i" class="w-[19rem] shrink-0 self-stretch sm:w-[24rem]" v-bind="clone ? {} : pv.item(i)">
                <figure class="vy-card flex h-full flex-col justify-between gap-4 rounded-theme-lg border border-line bg-surface p-6">
                  <blockquote>
                    <div class="mb-3 flex gap-0.5 text-accent" aria-hidden="true">
                      <Star v-for="n in 5" :key="n" class="h-4 w-4 fill-current" />
                    </div>
                    <p class="font-heading text-lg font-semibold leading-snug">{{ t.title }}</p>
                    <p v-if="t.body" class="mt-2 line-clamp-4 whitespace-pre-line text-[15px] leading-relaxed text-muted">{{ t.body }}</p>
                  </blockquote>
                  <figcaption v-if="t.author" class="flex items-center gap-2 text-sm font-semibold">
                    <span class="flex h-8 w-8 items-center justify-center rounded-full bg-primary text-xs text-on-primary" aria-hidden="true">{{ initials(t.author) }}</span>
                    {{ t.author }}
                  </figcaption>
                </figure>
              </li>
            </template>
          </VyMarquee>
        </div>
      </template>

      <!-- Bento: reseña protagonista + celdas combinadas -->
      <template v-else-if="variant === 'bento'">
        <SectionHeader :section="section" :store="store" :title="title" class="mb-d3" />
        <ul class="vy-bento grid auto-rows-[minmax(12rem,auto)] grid-cols-2 gap-3 sm:gap-4 md:grid-cols-4">
          <li v-for="({ t, i }, k) in bentoList" :key="t.id ?? i" class="max-md:col-span-2" :class="bentoSpan(k, bentoList.length)" v-bind="pv.item(i)">
            <figure
              class="vy-card vy-tile flex h-full flex-col justify-between gap-6 p-6"
              :class="k === 0 ? `${leadTone} sm:p-10` : 'border border-line bg-surface'"
            >
              <span v-if="k === 0" class="absolute inset-0 -z-10" aria-hidden="true"><BrandBackdrop force="mesh" /></span>
              <StoreIcon :name="t.icon" :fallback="Quote" class="h-8 w-8 opacity-50" :class="k !== 0 && 'text-primary-text'" />
              <blockquote>
                <p class="font-heading font-semibold leading-snug" :class="bentoIsLarge(k, bentoList.length) ? 'text-2xl sm:text-4xl' : 'text-lg'">{{ t.title }}</p>
                <p v-if="t.body" class="mt-3 whitespace-pre-line leading-relaxed text-muted" :class="bentoIsLarge(k, bentoList.length) ? 'sm:text-lg' : 'text-[15px]'">{{ t.body }}</p>
              </blockquote>
              <figcaption v-if="t.author" class="flex items-center gap-3 text-sm font-semibold">
                <span class="flex h-9 w-9 items-center justify-center rounded-full text-xs" :class="k === 0 ? 'bg-ink/15' : 'bg-primary text-on-primary'" aria-hidden="true">{{ initials(t.author) }}</span>
                {{ t.author }}
              </figcaption>
            </figure>
          </li>
        </ul>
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
