<script setup lang="ts">
import { type GlobalTextKey, type Palette, type ThemeTokens } from '@vendeya/shared';
import { ExternalLink, Upload } from 'lucide-vue-next';
import { computed } from 'vue';
import Switch from '@/components/ui/Switch.vue';
import { initials } from '@/lib/utils';
import { fontStack } from './api';
import { resolveHeader, surfaceCss } from './navbar';
import NavbarEditor from './NavbarEditor.vue';
import { FOOTER_TEXT_KEYS, globalDefault, HEADER_TEXT_KEYS, setGlobalText, type FixedLayer } from './editor';
import HeaderStylePicker from './HeaderStylePicker.vue';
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
/** Muestra de la cabecera: en flotante y transparente va sobre el inicio de la portada. */
const sampleWrap = computed(() => {
  const hs = props.tokens.headerStyle;
  if (hs === 'floating' || hs === 'transparent') return { background: `linear-gradient(135deg, ${props.palette.primary}, ${props.palette.accent})`, padding: '8px' };
  return {};
});
const nb = computed(() => resolveHeader(props.tokens));
const sampleBar = computed((): Record<string, string> => {
  const p = props.palette;
  const hs = props.tokens.headerStyle;
  let css: Record<string, string>;
  if (hs === 'bold') css = { background: p.primary, color: p.onPrimary };
  else if (hs === 'transparent') css = { background: 'transparent', color: '#ffffff' };
  else if (hs === 'floating') css = { background: 'rgb(255 255 255 / .75)', color: '#111827', borderRadius: '999px', border: '1px solid rgb(255 255 255 / .6)', boxShadow: '0 4px 14px rgb(15 23 42 / .18)', backdropFilter: 'blur(8px)' };
  else css = { background: p.surface, color: p.text, border: `1px solid ${p.border}` };
  css = { ...css, ...(surfaceCss(nb.value.surface, p, props.tokens.mode === 'dark') ?? {}) };
  css.padding = { compact: '6px 12px', normal: '10px 12px', tall: '14px 12px' }[nb.value.height];
  if (!nb.value.divider && hs !== 'floating') css.border = 'none';
  return css;
});
const logoPx = computed(() => ({ sm: 22, md: 28, lg: 36 })[nb.value.logoSize]);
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
      <HeaderStylePicker v-model="tokens.headerStyle" :palette="palette" :header="tokens.header" />
      <div class="overflow-hidden rounded-lg" :style="sampleWrap" aria-hidden="true" data-part="navbar-sample">
        <div class="flex flex-wrap items-center gap-2 rounded-lg" :style="sampleBar" :class="['centered', 'split', 'stacked'].includes(nb.layout) && 'justify-center'">
          <span class="flex items-center gap-2" :class="nb.layout === 'stacked' && 'w-full justify-center'">
            <img v-if="logoUrl" :src="logoUrl" alt="" class="object-cover" :style="{ width: `${logoPx}px`, height: `${logoPx}px`, borderRadius: `${tokens.radius}px` }" />
            <span v-else class="flex items-center justify-center text-[11px] font-bold" :style="{ width: `${logoPx}px`, height: `${logoPx}px`, background: palette.primary, color: palette.onPrimary, borderRadius: `${tokens.radius}px` }">{{ initials(storeName) }}</span>
            <span v-if="nb.showName" class="text-sm font-semibold" :style="{ fontFamily: fontStack(tokens.fontHeading) }">{{ storeName }}</span>
          </span>
          <span v-if="nb.layout === 'search' || nb.search === 'bar'" class="min-w-[80px] flex-1 rounded-full px-3 py-1 text-[11px] opacity-70" :style="{ border: '1px solid currentColor' }">Buscar…</span>
          <span v-if="nb.navStyle !== 'none'" class="flex gap-2 text-[11px] opacity-80" :class="[nb.layout === 'stacked' && 'w-full justify-center', nb.navUppercase && 'uppercase tracking-wide']">
            <span v-for="(c, i) in ['Inicio', 'Catálogo', 'Ofertas']" :key="c" :class="[nb.navStyle === 'pill' && i === 0 && 'rounded-full px-2', nb.navStyle === 'underline' && i === 0 && 'underline decoration-2 underline-offset-4']" :style="nb.navStyle === 'pill' && i === 0 ? { background: 'rgb(127 127 127 / .18)' } : {}">{{ c }}</span>
          </span>
          <span v-if="nb.cta !== 'none'" class="ml-auto rounded-full px-2.5 py-1 text-[11px] font-semibold" :style="nb.cta === 'whatsapp' ? { background: '#25D366', color: '#fff' } : { background: palette.accent, color: palette.onAccent }">{{ nb.ctaLabel }}</span>
        </div>
      </div>
      <Switch id="fx-wa" v-model="tokens.showWhatsappButton" label="Botón flotante de WhatsApp" />
    </section>

    <NavbarEditor :tokens="tokens" :palette="palette" :errors="errors" />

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
