<script setup lang="ts">
import type { PreviewDevice, ThemeTokens } from '@vendeya/shared';
import { AlertTriangle, RefreshCw } from 'lucide-vue-next';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import Button from '@/components/ui/Button.vue';
import type { EditableSection } from './api';
import StorePreview from './StorePreview.vue';

/**
 * Vista previa: el catálogo real en un iframe (escalado al dispositivo elegido). Si el catálogo no
 * se conecta (`fallback`), muestra la vista previa aproximada del panel.
 */
const props = defineProps<{
  src: string;
  device: PreviewDevice;
  ready: boolean;
  fallback: boolean;
  invalid: string | null;
  tokens: ThemeTokens;
  sections: EditableSection[];
  storeName: string;
  logoUrl: string | null;
  products: { id: string; name: string; price: number; thumbUrl: string | null; category?: string | null }[];
}>();
const emit = defineEmits<{ load: []; retry: [] }>();

const WIDTHS: Record<PreviewDevice, number> = { mobile: 390, tablet: 820, desktop: 1280 };
const frame = ref<HTMLIFrameElement | null>(null);
const box = ref<HTMLElement | null>(null);
const size = ref({ w: 800, h: 700 });
let ro: ResizeObserver | undefined;
onMounted(() => {
  if (!box.value) return;
  const measure = () => box.value && (size.value = { w: box.value.clientWidth, h: box.value.clientHeight });
  measure();
  if (typeof ResizeObserver !== 'undefined') {
    ro = new ResizeObserver(measure);
    ro.observe(box.value);
  }
});
onBeforeUnmount(() => ro?.disconnect());

const deviceWidth = computed(() => WIDTHS[props.device]);
const scale = computed(() => Math.min(1, Math.max(0.2, (size.value.w - 24) / deviceWidth.value)));
const frameHeight = computed(() => Math.max(400, (size.value.h - 16) / scale.value));
defineExpose({ frame });
</script>

<template>
  <div ref="box" class="relative h-full min-h-0 w-full overflow-hidden">
    <div v-if="invalid" class="absolute inset-x-3 top-3 z-10 flex items-start gap-2 rounded-lg border border-warning/40 bg-surface/95 p-2.5 text-xs text-fg shadow-pop" role="alert">
      <AlertTriangle class="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
      <span><strong>La vista previa no pudo dibujar este diseño.</strong> {{ invalid }}</span>
    </div>

    <!-- Catálogo real -->
    <div v-show="!fallback" class="flex h-full justify-center pt-2">
      <div class="relative overflow-hidden rounded-xl border border-border bg-surface shadow-card" :style="{ width: `${deviceWidth * scale}px`, height: `${frameHeight * scale}px` }">
        <iframe
          ref="frame"
          :src="src"
          title="Vista previa de tu tienda"
          class="absolute left-0 top-0 origin-top-left border-0 bg-white"
          :style="{ width: `${deviceWidth}px`, height: `${frameHeight}px`, transform: `scale(${scale})` }"
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
          referrerpolicy="same-origin"
          @load="emit('load')"
        />
        <div v-if="!ready" class="absolute inset-0 flex items-center justify-center bg-surface/70 text-sm text-fg-muted" aria-live="polite">Conectando con tu tienda…</div>
      </div>
    </div>

    <!-- Respaldo: vista previa aproximada -->
    <div v-if="fallback" class="h-full overflow-y-auto px-2 pb-6 pt-2">
      <div class="mx-auto mb-3 flex max-w-xl items-start gap-2 rounded-lg border border-border bg-surface p-2.5 text-xs text-fg-muted" role="status">
        <AlertTriangle class="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
        <span class="flex-1">No pudimos conectar con tu tienda en vivo; esta es una vista previa aproximada (no muestra todos los estilos nuevos ni permite seleccionar haciendo clic).</span>
        <Button variant="outline" size="sm" @click="emit('retry')"><RefreshCw class="h-3.5 w-3.5" /> Reintentar</Button>
      </div>
      <StorePreview :tokens="tokens" :sections="sections" :device="device === 'mobile' ? 'phone' : 'desktop'" :store-name="storeName" :logo-url="logoUrl" :products="products" />
    </div>
  </div>
</template>
