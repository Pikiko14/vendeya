<script setup lang="ts">
import { Sparkles } from 'lucide-vue-next';
import { sectionVariant } from '@vendeya/shared';
import type { StoreInfo, StoreSection } from '~/types/api';

/**
 * Barra delgada de anuncio sobre la cabecera. Variante 'accent': más llamativa, con ícono.
 * Variante 'marquee': cinta infinita (eyebrow, título, subtítulo y los elementos de la sección);
 * se pausa con el cursor, el foco o el botón de pausa y es una lista estática con reduced motion.
 * section.icon: ícono propio (null = sin ícono; ausente = el de la variante).
 */
const props = defineProps<{ section: StoreSection; store: StoreInfo }>();
const variant = computed(() => sectionVariant(props.section));
const pv = usePreviewAttrs();
/** undefined → comportamiento histórico (destellos en 'accent' y 'marquee'); null → ninguno. */
const icon = computed(() => (props.section.icon === undefined ? (variant.value === 'bar' ? null : 'sparkles') : props.section.icon));
/** Piezas de la cinta con su campo de vista previa. */
const pieces = computed(() => {
  const s = props.section;
  const out: Array<{ key: string; text: string; field: Record<string, string> }> = [];
  if (s.eyebrow) out.push({ key: 'eyebrow', text: s.eyebrow, field: pv.field('eyebrow') });
  if (s.title) out.push({ key: 'title', text: s.title, field: pv.field('title') });
  if (s.subtitle) out.push({ key: 'subtitle', text: s.subtitle, field: pv.field('subtitle') });
  (s.items ?? []).forEach((it, i) => it.title && out.push({ key: `it-${it.id ?? i}`, text: it.title, field: pv.item(i) }));
  return out;
});
</script>

<template>
  <SectionShell v-if="section.title" :section="section" as="div" fallback="primary" role="region" :label="`Anuncio: ${section.title}`" :backdrop="false">
    <div v-if="variant === 'marquee'" class="flex min-h-[40px] items-center gap-3 text-[13px] font-semibold">
      <VyMarquee :count="pieces.length" gap="lg" class="min-w-0 flex-1 [&_.vy-mq-pause]:bottom-[2px] [&_.vy-mq-pause]:h-8 [&_.vy-mq-pause]:w-8" list-label="Anuncios">
        <template #default="{ clone }">
          <li v-for="p in pieces" :key="p.key" class="inline-flex items-center gap-3 whitespace-nowrap py-2.5" v-bind="clone ? {} : p.field">
            <StoreIcon :name="icon" :fallback="null" class="h-3.5 w-3.5 shrink-0 opacity-80" />{{ p.text }}
          </li>
        </template>
      </VyMarquee>
      <SectionButtons v-if="section.buttons?.length" :section="section" :store="store" class="mr-12 hidden shrink-0 !gap-2 sm:flex [&_.btn]:!min-h-[30px] [&_.btn]:!px-3 [&_.btn]:!py-1 [&_.btn]:text-xs" />
    </div>
    <div
      v-else
      class="wrap vy-head flex min-h-[36px] items-center justify-center gap-2 py-1.5 text-center text-[13px] leading-snug"
      :class="variant === 'accent' ? 'font-bold uppercase tracking-[.14em] text-xs' : 'font-medium'"
    >
      <StoreIcon :name="icon" :fallback="null" class="h-3.5 w-3.5 shrink-0" />
      <p>
        <span v-if="section.eyebrow" class="mr-1.5 font-bold" v-bind="pv.field('eyebrow')">{{ section.eyebrow }}</span>
        <span v-bind="pv.field('title')">{{ section.title }}</span><span v-if="section.subtitle" class="hidden opacity-80 sm:inline" v-bind="pv.field('subtitle')"> · {{ section.subtitle }}</span>
      </p>
      <Sparkles v-if="variant === 'accent' && icon === 'sparkles'" class="hidden h-3.5 w-3.5 shrink-0 sm:block" aria-hidden="true" />
      <SectionButtons v-if="section.buttons?.length" :section="section" :store="store" class="ml-2 hidden !gap-2 sm:flex [&_.btn]:!min-h-[30px] [&_.btn]:!px-3 [&_.btn]:!py-1 [&_.btn]:text-xs" />
    </div>
  </SectionShell>
</template>
