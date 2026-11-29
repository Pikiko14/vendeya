<script setup lang="ts">
import { HEADER_STYLES, type GlobalTextKey, type Palette, type ThemeTokens } from '@vendeya/shared';
import { ExternalLink, Upload } from 'lucide-vue-next';
import { computed } from 'vue';
import Switch from '@/components/ui/Switch.vue';
import { initials } from '@/lib/utils';
import { fontStack, HEADER_LABELS } from './api';
import { FOOTER_TEXT_KEYS, globalDefault, HEADER_TEXT_KEYS, setGlobalText, type FixedLayer } from './editor';
import Segmented from './Segmented.vue';
import TextOverrides from './TextOverrides.vue';

/** Inspector de la cabecera (logo, estilo, textos de la tienda) o del pie de página. */
const props = defineProps<{
  layer: FixedLayer;
  tokens: ThemeTokens;
  palette: Palette;
  copy: Record<string, string>;
  errors: Record<string, string>;
  logoUrl: string | null;
  hasLogo: boolean;
  storeName: string;
  storeUrl: string;
  uploadingLogo: boolean;
}>();
const emit = defineEmits<{ uploadLogo: [e: Event] }>();
const header = computed(() => props.layer === '@header');
const entries = (keys: GlobalTextKey[]) => keys.map((key) => ({ key, def: globalDefault(key) }));
</script>

<template>
  <div v-if="header" class="space-y-5">
    <section class="space-y-2" data-field="logo">
      <h3 class="text-[13px] font-medium text-fg">Logo</h3>
      <div class="flex items-center gap-3">
        <img v-if="logoUrl" :src="logoUrl" alt="Logo de la tienda" class="h-14 w-14 rounded-xl border border-border object-cover" />
        <span v-else class="flex h-14 w-14 items-center justify-center rounded-xl border border-dashed border-border text-center text-[11px] text-fg-muted">{{ hasLogo ? 'Logo cargado' : 'Sin logo' }}</span>
        <label class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted">
          <Upload class="h-4 w-4" aria-hidden="true" /> {{ uploadingLogo ? 'Subiendo…' : logoUrl || hasLogo ? 'Cambiar logo' : 'Subir logo' }}
          <input type="file" accept="image/jpeg,image/png,image/webp" class="sr-only" :disabled="uploadingLogo" @change="emit('uploadLogo', $event)" />
        </label>
      </div>
      <p class="text-xs text-fg-muted">PNG, JPG o WebP de hasta 5 MB. El logo se publica de inmediato (no espera a «Publicar»).</p>
    </section>

    <section class="space-y-3">
      <Segmented v-model="tokens.headerStyle" :options="HEADER_STYLES" :labels="HEADER_LABELS" label="Estilo de la cabecera" wrap />
      <div
        class="flex items-center gap-2 rounded-lg px-3 py-2.5"
        :style="tokens.headerStyle === 'bold' ? { background: palette.primary, color: palette.onPrimary } : { background: palette.surface, color: palette.text, border: `1px solid ${palette.border}` }"
        :class="['centered', 'split'].includes(tokens.headerStyle) && 'justify-center'"
        aria-hidden="true"
      >
        <img v-if="logoUrl" :src="logoUrl" alt="" class="h-7 w-7 object-cover" :style="{ borderRadius: `${tokens.radius}px` }" />
        <span v-else class="flex h-7 w-7 items-center justify-center text-[11px] font-bold" :style="{ background: palette.primary, color: palette.onPrimary, borderRadius: `${tokens.radius}px` }">{{ initials(storeName) }}</span>
        <span class="text-sm font-semibold" :style="{ fontFamily: fontStack(tokens.fontHeading) }">{{ storeName }}</span>
      </div>
      <Switch id="fx-wa" v-model="tokens.showWhatsappButton" label="Botón flotante de WhatsApp" />
    </section>

    <section class="space-y-2">
      <h3 class="text-[13px] font-medium text-fg">Textos de la tienda</h3>
      <p class="text-xs text-fg-muted">Buscador, carrito y botones de compra. Vacío = texto predeterminado.</p>
      <TextOverrides :entries="entries(HEADER_TEXT_KEYS)" :values="copy" :errors="errors" field-prefix="copy" @set="(k, v) => setGlobalText(copy, k as GlobalTextKey, v)" />
    </section>
  </div>

  <div v-else class="space-y-5">
    <section class="space-y-2">
      <h3 class="text-[13px] font-medium text-fg">Textos del pie de página</h3>
      <TextOverrides :entries="entries(FOOTER_TEXT_KEYS)" :values="copy" :errors="errors" field-prefix="copy" @set="(k, v) => setGlobalText(copy, k as GlobalTextKey, v)" />
      <p class="text-xs text-fg-muted">Los datos de contacto, horarios y redes salen de la configuración de tu negocio.</p>
    </section>
    <section class="space-y-1">
      <h3 class="text-[13px] font-medium text-fg">Dirección de tu tienda</h3>
      <a :href="storeUrl" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1.5 break-all text-sm font-medium text-primary hover:underline">{{ storeUrl }} <ExternalLink class="h-3.5 w-3.5" aria-hidden="true" /></a>
      <p class="text-xs text-fg-muted">
        ¿Quieres tu propio dominio?
        <RouterLink :to="{ name: 'store-domain' }" class="font-medium text-primary hover:underline">Configura un dominio propio</RouterLink>
      </p>
    </section>
  </div>
</template>
