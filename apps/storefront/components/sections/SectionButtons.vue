<script setup lang="ts">
import type { Component } from 'vue';
import { safeUrlSchema } from '@vendeya/shared';
import type { StoreInfo, StoreSection } from '~/types/api';

/**
 * Botones de una sección (hasta 3). Acciones:
 *  - products → #productos · whatsapp → wa.me con el número de la tienda (se oculta si no hay)
 *  - url → enlace externo SOLO si vuelve a validar con safeUrlSchema (http/https), en otra pestaña
 *  - category → página de la categoría (si existe) · search → buscador
 * Variantes: primary, secondary, outline, link. Sin `buttons`, el `ctaLabel` antiguo (o la
 * etiqueta por defecto de la sección) se dibuja como un único botón principal, como antes.
 */
type Variant = 'primary' | 'secondary' | 'outline' | 'link';
const props = withDefaults(
  defineProps<{
    section: StoreSection;
    store: StoreInfo;
    /** Etiqueta del botón antiguo cuando no hay ctaLabel ('' = sin botón por defecto). */
    legacyLabel?: string;
    legacyAction?: 'products' | 'whatsapp';
    legacyVariant?: Variant;
    legacyTrailing?: Component | null;
    legacyClass?: string;
    /** Botones sobre fotografía (contraste fijo). */
    onPhoto?: boolean;
    waText?: string;
  }>(),
  { legacyLabel: '', legacyAction: 'products', legacyVariant: 'primary', legacyTrailing: null, legacyClass: '', onPhoto: false, waText: '' },
);

const { to } = useStoreLinks();
const pv = usePreviewAttrs();

interface Resolved {
  key: string;
  label: string;
  icon: string | null;
  trailing: Component | null;
  variant: Variant;
  href: string;
  internal: boolean;
  external: 'wa' | 'url' | null;
  field: string;
  extra: string;
}

const wa = computed(() => waLink(props.store.whatsappPhone, props.waText || `Hola ${props.store.name}, vi su catálogo y quiero hacer un pedido.`));

const list = computed<Resolved[]>(() => {
  const out: Resolved[] = [];
  const buttons = props.section.buttons;
  if (buttons && buttons.length) {
    buttons.slice(0, 3).forEach((b, i) => {
      const base = { key: b.id || String(i), label: b.label, icon: b.icon ?? null, trailing: null, variant: (b.variant ?? 'primary') as Variant, field: `buttons.${i}`, extra: '' };
      switch (b.action) {
        case 'whatsapp':
          if (wa.value) out.push({ ...base, href: wa.value, internal: false, external: 'wa' });
          break;
        case 'url': {
          const r = safeUrlSchema.safeParse(b.url ?? '');
          if (r.success) out.push({ ...base, href: r.data, internal: false, external: 'url' });
          break;
        }
        case 'category': {
          const slug = b.category && /^[a-z0-9-]{1,80}$/.test(b.category) ? b.category : null;
          if (slug && props.store.categories.some((c) => c.slug === slug)) out.push({ ...base, href: to(`/c/${slug}`), internal: true, external: null });
          break;
        }
        case 'search':
          out.push({ ...base, href: to('/buscar'), internal: true, external: null });
          break;
        default:
          out.push({ ...base, href: '#productos', internal: false, external: null });
      }
    });
    return out;
  }
  const label = props.section.ctaLabel || props.legacyLabel;
  if (!label) return out;
  const href = props.legacyAction === 'whatsapp' ? wa.value : '#productos';
  if (!href) return out;
  out.push({
    key: 'cta',
    label,
    icon: null,
    trailing: props.legacyTrailing,
    variant: props.legacyVariant,
    href,
    internal: false,
    external: props.legacyAction === 'whatsapp' ? 'wa' : null,
    field: 'ctaLabel',
    extra: props.legacyClass,
  });
  return out;
});

const VARIANT_CLASS: Record<Variant, string> = {
  primary: 'btn btn-primary',
  secondary: 'btn btn-accent',
  outline: 'btn btn-outline',
  link: 'vy-btn-link',
};
const classFor = (b: Resolved) => [
  VARIANT_CLASS[b.variant] ?? VARIANT_CLASS.primary,
  props.onPhoto && b.variant === 'primary' && 'vy-on-photo',
  props.onPhoto && b.variant === 'outline' && 'vy-on-photo-outline',
  b.extra,
];
</script>

<template>
  <div v-if="list.length || $slots.default" class="vy-actions flex flex-wrap items-center gap-3">
    <template v-for="b in list" :key="b.key">
      <NuxtLink v-if="b.internal" :to="b.href" :class="classFor(b)" v-bind="pv.field(b.field)">
        <StoreIcon :name="b.icon" class="h-4 w-4 shrink-0" />{{ b.label }}<component :is="b.trailing" v-if="b.trailing" class="h-4 w-4" aria-hidden="true" />
      </NuxtLink>
      <a
        v-else
        :href="b.href"
        :class="classFor(b)"
        :target="b.external ? '_blank' : undefined"
        :rel="b.external === 'url' ? 'noopener noreferrer nofollow' : b.external === 'wa' ? 'noopener noreferrer' : undefined"
        v-bind="pv.field(b.field)"
      >
        <StoreIcon :name="b.icon" class="h-4 w-4 shrink-0" />{{ b.label }}<component :is="b.trailing" v-if="b.trailing" class="h-4 w-4" aria-hidden="true" /><span v-if="b.external" class="sr-only"> (se abre en otra pestaña)</span>
      </a>
    </template>
    <slot />
  </div>
</template>
