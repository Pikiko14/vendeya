<script setup lang="ts">
import { ArrowUpRight } from 'lucide-vue-next';
import { sectionVariant } from '@vendeya/shared';
import type { StoreInfo, StoreSection } from '~/types/api';

/** Invitación a escribir por WhatsApp (mismo enlace que el botón flotante). Se oculta si la tienda no tiene número. Variantes: card, band. */
const props = defineProps<{ section: StoreSection; store: StoreInfo }>();
const theme = useStoreTheme();
const variant = computed(() => sectionVariant(props.section));
const pattern = computed(() => theme.value.tokens.pattern);
const href = computed(() => waLink(props.store.whatsappPhone, `Hola ${props.store.name}, vi su catálogo y quiero hacer un pedido.`));
const title = computed(() => props.section.title || '¿Te ayudamos con tu pedido?');
const cta = computed(() => props.section.ctaLabel || 'Escríbenos');
const bg = computed(() => props.section.background ?? 'primary');
// En 'card' el color va en la tarjeta; la franja exterior queda con el fondo de la página.
const shellSection = computed(() => ({ ...props.section, background: variant.value === 'card' ? ('default' as const) : bg.value }));
const boxClass = computed(() => sectionBgClass(bg.value === 'default' ? 'soft' : bg.value) || 'bg-surface');
</script>

<template>
  <SectionShell v-if="href" :section="shellSection" class="relative isolate overflow-hidden" :class="variant === 'card' ? 'py-d4' : 'py-d6'" :data-variant="variant">
    <template v-if="variant === 'band'">
      <div class="absolute inset-0 -z-10 opacity-[.08]" aria-hidden="true"><DecorPattern :pattern="pattern === 'none' ? 'waves' : pattern" /></div>
      <div class="wrap flex flex-col items-start gap-5 sm:flex-row sm:items-center sm:justify-between">
        <div class="flex items-center gap-4">
          <span class="hidden h-14 w-14 shrink-0 items-center justify-center rounded-full bg-ink/10 sm:flex" aria-hidden="true"><WhatsAppIcon class="h-7 w-7" /></span>
          <div>
            <h2 :id="`s-${section.id}`" class="font-heading text-2xl font-bold leading-tight sm:text-3xl">{{ title }}</h2>
            <p v-if="section.subtitle" class="mt-1 text-muted">{{ section.subtitle }}</p>
          </div>
        </div>
        <a :href="href" target="_blank" rel="noopener noreferrer" class="btn btn-whatsapp shrink-0 px-6 shadow-lg">
          <WhatsAppIcon class="h-5 w-5" /> {{ cta }}<span class="sr-only"> (abre WhatsApp)</span>
        </a>
      </div>
    </template>

    <div v-else class="wrap">
      <div class="relative isolate mx-auto flex max-w-3xl flex-col items-center overflow-hidden rounded-theme-lg px-6 py-10 text-center sm:px-12" :class="boxClass">
        <div class="absolute inset-0 -z-10 opacity-[.08]" aria-hidden="true"><DecorPattern :pattern="pattern === 'none' ? 'dots' : pattern" /></div>
        <span class="mb-4 flex h-16 w-16 items-center justify-center rounded-full text-white shadow-lg" style="background: #128c4b" aria-hidden="true"><WhatsAppIcon class="h-8 w-8" /></span>
        <h2 :id="`s-${section.id}`" class="font-heading text-2xl font-bold leading-tight sm:text-3xl">{{ title }}</h2>
        <p v-if="section.subtitle" class="mt-2 max-w-md text-muted">{{ section.subtitle }}</p>
        <a :href="href" target="_blank" rel="noopener noreferrer" class="btn btn-primary mt-6 px-6">
          {{ cta }} <ArrowUpRight class="h-4 w-4" aria-hidden="true" /><span class="sr-only"> (abre WhatsApp)</span>
        </a>
      </div>
    </div>
  </SectionShell>
</template>
