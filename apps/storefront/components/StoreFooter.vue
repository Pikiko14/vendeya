<script setup lang="ts">
import type { StoreInfo } from '~/types/api';

const props = defineProps<{ store: StoreInfo }>();
const policyOpen = ref(false);
const year = new Date().getFullYear();
const siteUrl = useRuntimeConfig().public.siteUrl as string;
const wa = computed(() => waLink(props.store.whatsappPhone, `Hola ${props.store.name}, tengo una pregunta.`));
const preview = useVyPreview();
const gt = useGlobalText();
const about = computed(() => gt('footerAbout'));
const note = computed(() => gt('footerNote'));
</script>

<template>
  <footer class="mt-d6 border-t border-line bg-bg pb-28 pt-d4 sm:pb-24" :data-vy-section="preview ? '@footer' : undefined" :data-vy-label="preview ? 'Pie de página' : undefined">
    <div class="wrap flex flex-col gap-4 text-sm text-muted sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p class="font-heading text-base font-bold text-ink">{{ store.name }}</p>
        <p v-if="store.city">{{ store.city }}, Colombia</p>
        <p v-if="about" class="mt-2 max-w-md whitespace-pre-line" :data-vy-field="preview ? 'copy.footerAbout' : undefined">{{ about }}</p>
      </div>
      <nav class="flex flex-wrap gap-x-5 gap-y-2" aria-label="Enlaces del pie de página">
        <a v-if="wa" :href="wa" target="_blank" rel="noopener noreferrer" class="hover:text-ink hover:underline">WhatsApp</a>
        <a href="#info" class="hover:text-ink hover:underline">Horarios y domicilios</a>
        <button type="button" class="hover:text-ink hover:underline" @click="policyOpen = true">Política de tratamiento de datos</button>
      </nav>
    </div>
    <div class="wrap mt-4 flex flex-col gap-2 text-xs text-muted sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p>© {{ year }} {{ store.name }}. Precios en pesos colombianos (COP).</p>
        <p v-if="note" class="mt-1 whitespace-pre-line" :data-vy-field="preview ? 'copy.footerNote' : undefined">{{ note }}</p>
      </div>
      <a
        v-if="store.features.watermark"
        :href="`${siteUrl}/?ref=catalogo`"
        target="_blank"
        rel="noopener"
        class="inline-flex items-center gap-1.5 self-start rounded-full border border-line px-3 py-1.5 font-semibold text-ink transition hover:border-primary"
      >
        <svg viewBox="0 0 64 64" class="h-4 w-4" aria-hidden="true"><rect width="64" height="64" rx="14" fill="#4f46e5" /><path d="M18 22l14 22 14-22" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" /></svg>
        Hecho con VendeYa
      </a>
    </div>
    <DataPolicyModal :open="policyOpen" :store-name="store.name" @close="policyOpen = false" />
  </footer>
</template>
