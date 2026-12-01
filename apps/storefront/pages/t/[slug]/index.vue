<script setup lang="ts">
import type { StoreSection } from '~/types/api';

/** Inicio de la tienda: secciones habilitadas en el orden definido por el comercio. */
const store = useStoreInfo();
const canonical = useCanonical('');

const sections = computed<StoreSection[]>(() => {
  // El anuncio se dibuja sobre la cabecera (layout de la tienda), no entre las secciones.
  const list = (store.value?.sections ?? []).filter((s) => s.enabled !== false && s.type !== 'announcement');
  if (!list.length) return [{ id: 'hero', type: 'hero' }, { id: 'products', type: 'products' }, { id: 'info', type: 'info' }];
  // Siempre debe existir el listado de productos (el botón del banner apunta a #productos).
  return list.some((s) => s.type === 'products') ? list : [...list, { id: 'products', type: 'products' }];
});
const firstProducts = computed(() => sections.value.find((s) => s.type === 'products')?.id);

const s = store.value!;
const hero = s.sections.find((x) => x.type === 'hero');
const description = (hero?.subtitle || `Catálogo de ${s.name}${s.city ? ` en ${s.city}` : ''}. Pide en línea y recibe en tu casa o recoge en tienda.`).slice(0, 160);
const image = hero?.mediaUrl || s.logoUrl || undefined;

useSeoMeta({
  title: s.name,
  description,
  ogTitle: s.name,
  ogDescription: description,
  ogType: 'website',
  ogLocale: 'es_CO',
  ogSiteName: s.name,
  ogUrl: () => canonical.value,
  ogImage: image,
  twitterCard: image ? 'summary_large_image' : 'summary',
  twitterTitle: s.name,
  twitterDescription: description,
  twitterImage: image,
});
useHead({ link: [{ rel: 'canonical', href: () => canonical.value }] });
useJsonLd(() => ({
  '@context': 'https://schema.org',
  '@type': 'Store',
  name: s.name,
  url: canonical.value,
  ...(s.logoUrl ? { logo: s.logoUrl } : {}),
  ...(s.city ? { address: { '@type': 'PostalAddress', addressLocality: s.city, addressCountry: 'CO' } } : {}),
  currenciesAccepted: 'COP',
  paymentAccepted: s.paymentMethods.map((p) => p.label).join(', '),
}));
</script>

<template>
  <div v-if="store">
    <template v-for="sec in sections" :key="sec.id">
      <SectionHero v-if="sec.type === 'hero'" :section="sec" :store="store" />
      <SectionCategories v-else-if="sec.type === 'categories'" :section="sec" :store="store" />
      <SectionHighlight v-else-if="sec.type === 'featured' || sec.type === 'offers' || sec.type === 'bestsellers'" :section="sec" :store="store" />
      <SectionShell v-else-if="sec.type === 'products'" :section="sec" as="div" :labelledby="false">
        <ProductBrowser
          :store="store"
          :section="sec"
          :title="sec.title"
          :subtitle="sec.subtitle"
          :anchor="sec.id === firstProducts ? 'productos' : `productos-${sec.id}`"
        />
      </SectionShell>
      <SectionTestimonials v-else-if="sec.type === 'testimonials'" :section="sec" :store="store" />
      <SectionInfo v-else-if="sec.type === 'info'" :section="sec" :store="store" />
      <SectionFaq v-else-if="sec.type === 'faq'" :section="sec" :store="store" />
      <SectionBanner v-else-if="sec.type === 'banner'" :section="sec" :store="store" />
      <SectionBenefits v-else-if="sec.type === 'benefits'" :section="sec" :store="store" />
      <SectionGallery v-else-if="sec.type === 'gallery'" :section="sec" :store="store" />
      <SectionBrands v-else-if="sec.type === 'brands'" :section="sec" :store="store" />
      <SectionWhatsapp v-else-if="sec.type === 'whatsapp'" :section="sec" :store="store" />
      <SectionImageBanner v-else-if="sec.type === 'imageBanner'" :section="sec" :store="store" :priority="sec.id === sections[0]?.id" />
    </template>
  </div>
</template>
