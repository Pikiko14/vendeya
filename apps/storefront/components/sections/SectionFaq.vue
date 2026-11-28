<script setup lang="ts">
import { ChevronDown } from 'lucide-vue-next';
import type { StoreSection } from '~/types/api';

defineProps<{ section: StoreSection }>();
</script>

<template>
  <section v-if="section.items?.length" class="py-d4" :aria-labelledby="`s-${section.id}`">
    <div class="wrap max-w-3xl">
      <h2 :id="`s-${section.id}`" class="section-title mb-d2">{{ section.title || 'Preguntas frecuentes' }}</h2>
      <div class="divide-y divide-line rounded-theme-lg border border-line">
        <details v-for="(f, i) in section.items" :key="i" class="group px-d2" :open="i === 0">
          <summary class="flex min-h-[56px] cursor-pointer list-none items-center justify-between gap-4 py-3 font-semibold [&::-webkit-details-marker]:hidden">
            {{ f.title }}
            <ChevronDown class="h-5 w-5 shrink-0 text-muted transition-transform group-open:rotate-180" aria-hidden="true" />
          </summary>
          <p v-if="f.body" class="whitespace-pre-line pb-4 leading-relaxed text-muted">{{ f.body }}</p>
        </details>
      </div>
    </div>
  </section>
</template>
