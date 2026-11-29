<script setup lang="ts">
import { ArrowUpRight } from 'lucide-vue-next';
import { sectionVariant } from '@vendeya/shared';
import type { StoreInfo, StoreSection } from '~/types/api';

/**
 * Invitación a escribir por WhatsApp (mismo enlace que el botón flotante). Se oculta si la tienda no
 * tiene número. Variantes: card, band, glass (vidrio esmerilado sobre malla/aurora).
 * section.icon reemplaza el logo de WhatsApp (null = sin ícono).
 */
const props = defineProps<{ section: StoreSection; store: StoreInfo }>();
const theme = useStoreTheme();
const pv = usePreviewAttrs();
const variant = computed(() => sectionVariant(props.section));
const pattern = computed(() => theme.value.tokens.pattern);
const href = computed(() => waLink(props.store.whatsappPhone, `Hola ${props.store.name}, vi su catálogo y quiero hacer un pedido.`));
const title = computed(() => props.section.title || '¿Te ayudamos con tu pedido?');
const bg = computed(() => props.section.background ?? 'primary');
// En 'card' el color va en la tarjeta; la franja exterior queda con el fondo de la página.
const shellSection = computed(() => ({ ...props.section, background: variant.value === 'card' ? ('default' as const) : bg.value }));
const boxClass = computed(() => sectionBgClass(bg.value === 'default' ? 'soft' : bg.value) || 'bg-surface');
const customIcon = computed(() => (props.section.icon ? iconComponent(props.section.icon) : null));
const noIcon = computed(() => props.section.icon === null);
const legacy = computed(() => !props.section.buttons?.length);
</script>

<template>
  <SectionShell
    v-if="href"
    v-slot="{ colorClass }"
    :section="shellSection"
    :colors="variant === 'card' ? 'inner' : 'shell'"
    class="relative isolate overflow-hidden"
    :class="variant === 'card' ? 'py-d4' : variant === 'glass' ? 'py-16 sm:py-24' : 'py-d6'"
    :backdrop="variant === 'band'"
    :data-variant="variant"
  >
    <template v-if="variant === 'glass'">
      <div class="absolute inset-0 -z-10"><BrandBackdrop :pattern="pattern" :force="pattern === 'aurora' ? null : 'mesh'" /></div>
      <div class="wrap">
        <div class="vy-glass vy-card vy-head mx-auto flex max-w-4xl flex-col items-center gap-6 rounded-theme-lg p-8 text-center sm:p-10 md:flex-row md:text-left">
          <span v-if="!noIcon" class="flex h-16 w-16 shrink-0 items-center justify-center rounded-full text-white shadow-lg" style="background: #128c4b" aria-hidden="true">
            <component :is="customIcon" v-if="customIcon" class="h-8 w-8" /><WhatsAppIcon v-else class="h-8 w-8" />
          </span>
          <div class="min-w-0 flex-1">
            <p v-if="section.eyebrow" class="vy-eyebrow mb-2 opacity-90" v-bind="pv.field('eyebrow')">{{ section.eyebrow }}</p>
            <h2 :id="`s-${section.id}`" class="font-heading text-2xl font-bold leading-tight tracking-tight sm:text-4xl" v-bind="pv.field('title')">{{ title }}</h2>
            <p v-if="section.subtitle" class="vy-sub mt-2 text-muted" v-bind="pv.field('subtitle')">{{ section.subtitle }}</p>
            <p v-if="section.body" class="vy-body mt-2 whitespace-pre-line text-sm text-muted" v-bind="pv.field('body')">{{ section.body }}</p>
          </div>
          <a v-if="legacy" :href="href" target="_blank" rel="noopener noreferrer" class="btn btn-whatsapp shrink-0 px-6 shadow-lg" v-bind="pv.field('ctaLabel')">
            <WhatsAppIcon class="h-5 w-5" /> {{ section.ctaLabel || 'Escríbenos' }}<span class="sr-only"> (abre WhatsApp)</span>
          </a>
          <SectionButtons v-else :section="section" :store="store" class="shrink-0 justify-center" />
        </div>
      </div>
    </template>

    <template v-else-if="variant === 'band'">
      <div v-if="!isModernPattern(pattern)" class="absolute inset-0 -z-10 opacity-[.08]" aria-hidden="true"><DecorPattern :pattern="pattern === 'none' ? 'waves' : pattern" /></div>
      <div class="wrap vy-head flex flex-col items-start gap-5 sm:flex-row sm:items-center sm:justify-between">
        <div class="flex items-center gap-4">
          <span v-if="!noIcon" class="hidden h-14 w-14 shrink-0 items-center justify-center rounded-full bg-ink/10 sm:flex" aria-hidden="true">
            <component :is="customIcon" v-if="customIcon" class="h-7 w-7" /><WhatsAppIcon v-else class="h-7 w-7" />
          </span>
          <div>
            <p v-if="section.eyebrow" class="vy-eyebrow mb-1 opacity-85" v-bind="pv.field('eyebrow')">{{ section.eyebrow }}</p>
            <h2 :id="`s-${section.id}`" class="font-heading text-2xl font-bold leading-tight sm:text-3xl" v-bind="pv.field('title')">{{ title }}</h2>
            <p v-if="section.subtitle" class="vy-sub mt-1 text-muted" v-bind="pv.field('subtitle')">{{ section.subtitle }}</p>
            <p v-if="section.body" class="vy-body mt-1 whitespace-pre-line text-sm text-muted" v-bind="pv.field('body')">{{ section.body }}</p>
          </div>
        </div>
        <a v-if="legacy" :href="href" target="_blank" rel="noopener noreferrer" class="btn btn-whatsapp shrink-0 px-6 shadow-lg" v-bind="pv.field('ctaLabel')">
          <WhatsAppIcon class="h-5 w-5" /> {{ section.ctaLabel || 'Escríbenos' }}<span class="sr-only"> (abre WhatsApp)</span>
        </a>
        <SectionButtons v-else :section="section" :store="store" class="shrink-0" />
      </div>
    </template>

    <div v-else class="wrap">
      <div class="vy-card vy-head relative isolate mx-auto flex max-w-3xl flex-col items-center overflow-hidden rounded-theme-lg px-6 py-10 text-center sm:px-12" :class="colorClass || boxClass">
        <div class="absolute inset-0 -z-10 opacity-[.08]" aria-hidden="true"><DecorPattern :pattern="pattern === 'none' ? 'dots' : pattern" /></div>
        <span v-if="!noIcon" class="mb-4 flex h-16 w-16 items-center justify-center rounded-full text-white shadow-lg" style="background: #128c4b" aria-hidden="true">
          <component :is="customIcon" v-if="customIcon" class="h-8 w-8" /><WhatsAppIcon v-else class="h-8 w-8" />
        </span>
        <p v-if="section.eyebrow" class="vy-eyebrow mb-2 text-primary-text" v-bind="pv.field('eyebrow')">{{ section.eyebrow }}</p>
        <h2 :id="`s-${section.id}`" class="font-heading text-2xl font-bold leading-tight sm:text-3xl" v-bind="pv.field('title')">{{ title }}</h2>
        <p v-if="section.subtitle" class="vy-sub mt-2 max-w-md text-muted" v-bind="pv.field('subtitle')">{{ section.subtitle }}</p>
        <p v-if="section.body" class="vy-body mt-2 max-w-md whitespace-pre-line text-sm text-muted" v-bind="pv.field('body')">{{ section.body }}</p>
        <SectionButtons
          :section="section"
          :store="store"
          legacy-label="Escríbenos"
          legacy-action="whatsapp"
          :legacy-trailing="ArrowUpRight"
          legacy-class="px-6"
          class="mt-6 justify-center"
        />
      </div>
    </div>
  </SectionShell>
</template>
