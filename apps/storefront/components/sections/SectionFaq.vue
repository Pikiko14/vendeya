<script setup lang="ts">
import { ChevronDown } from 'lucide-vue-next';
import { sectionVariant } from '@vendeya/shared';
import type { StoreSection } from '~/types/api';

/** Preguntas frecuentes. Variantes: accordion (desplegables nativos <details>) y columns (todas visibles en dos columnas). */
const props = defineProps<{ section: StoreSection }>();
const variant = computed(() => sectionVariant(props.section));
const title = computed(() => props.section.title || 'Preguntas frecuentes');
</script>

<template>
  <SectionShell v-if="section.items?.length" :section="section" class="py-d4" :class="(section.background ?? 'default') !== 'default' && 'py-d6'">
    <div v-if="variant === 'columns'" class="wrap">
      <div class="grid gap-d3 lg:grid-cols-[1fr_2fr]">
        <div>
          <h2 :id="`s-${section.id}`" class="section-title">{{ title }}</h2>
          <p v-if="section.subtitle" class="mt-2 text-muted">{{ section.subtitle }}</p>
        </div>
        <dl class="grid gap-x-d3 gap-y-d3 sm:grid-cols-2">
          <div v-for="(f, i) in section.items" :key="i" class="border-t-2 border-ink/80 pt-3">
            <dt class="font-heading font-semibold leading-snug">{{ f.title }}</dt>
            <dd v-if="f.body" class="mt-1.5 whitespace-pre-line text-[15px] leading-relaxed text-muted">{{ f.body }}</dd>
          </div>
        </dl>
      </div>
    </div>
    <div v-else class="wrap max-w-3xl">
      <h2 :id="`s-${section.id}`" class="section-title mb-d2">{{ title }}</h2>
      <div class="divide-y divide-line rounded-theme-lg border border-line bg-bg">
        <details v-for="(f, i) in section.items" :key="i" class="group px-d2" :open="i === 0">
          <summary class="flex min-h-[56px] cursor-pointer list-none items-center justify-between gap-4 py-3 font-semibold [&::-webkit-details-marker]:hidden">
            {{ f.title }}
            <ChevronDown class="h-5 w-5 shrink-0 text-muted transition-transform group-open:rotate-180" aria-hidden="true" />
          </summary>
          <p v-if="f.body" class="whitespace-pre-line pb-4 leading-relaxed text-muted">{{ f.body }}</p>
        </details>
      </div>
    </div>
  </SectionShell>
</template>
