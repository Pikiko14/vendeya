<script setup lang="ts">
import { ChevronDown } from 'lucide-vue-next';
import { sectionVariant } from '@vendeya/shared';
import type { StoreInfo, StoreSection } from '~/types/api';

/** Preguntas frecuentes. Variantes: accordion (desplegables nativos <details>) y columns (todas visibles en columnas). */
const props = defineProps<{ section: StoreSection; store?: StoreInfo }>();
const pv = usePreviewAttrs();
const variant = computed(() => sectionVariant(props.section));
const title = computed(() => props.section.title || 'Preguntas frecuentes');
const items = computed(() => (props.section.items ?? []).map((it, index) => ({ it, index })));
</script>

<template>
  <SectionShell v-if="items.length" :section="section" class="py-d4" :class="(section.background ?? 'default') !== 'default' && 'py-d6'">
    <div v-if="variant === 'columns'" class="wrap">
      <div class="grid gap-d3 lg:grid-cols-[1fr_2fr]">
        <SectionHeader :section="section" :store="store" :title="title" />
        <dl class="vy-cols grid gap-x-d3 gap-y-d3 sm:grid-cols-2">
          <div v-for="{ it: f, index } in items" :key="f.id ?? index" class="border-t-2 border-ink/80 pt-3" v-bind="pv.item(index)">
            <dt class="flex items-start gap-2 font-heading font-semibold leading-snug"><StoreIcon :name="f.icon" class="mt-0.5 h-4 w-4 shrink-0 text-primary-text" />{{ f.title }}</dt>
            <dd v-if="f.body" class="mt-1.5 whitespace-pre-line text-[15px] leading-relaxed text-muted">{{ f.body }}</dd>
          </div>
        </dl>
      </div>
    </div>
    <div v-else class="wrap max-w-3xl">
      <SectionHeader :section="section" :store="store" :title="title" class="mb-d2" />
      <div class="vy-card divide-y divide-line rounded-theme-lg border border-line bg-bg">
        <details v-for="{ it: f, index } in items" :key="f.id ?? index" class="group px-d2" :open="index === 0" v-bind="pv.item(index)">
          <summary class="flex min-h-[56px] cursor-pointer list-none items-center justify-between gap-4 py-3 font-semibold [&::-webkit-details-marker]:hidden">
            <span class="flex items-center gap-2"><StoreIcon :name="f.icon" class="h-4 w-4 shrink-0 text-primary-text" />{{ f.title }}</span>
            <ChevronDown class="h-5 w-5 shrink-0 text-muted transition-transform group-open:rotate-180" aria-hidden="true" />
          </summary>
          <p v-if="f.body" class="whitespace-pre-line pb-4 leading-relaxed text-muted">{{ f.body }}</p>
        </details>
      </div>
    </div>
  </SectionShell>
</template>
