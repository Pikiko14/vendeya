<script setup lang="ts">
import { derivePalette, formatCOP, themeTokensSchema } from '@vendeya/shared';
import { ImagePlus, ShoppingBag } from 'lucide-vue-next';
import { computed, onMounted, ref } from 'vue';
import { notifyError } from '@/lib/notify';
import type { Merchant } from '@/lib/types';
import { initials } from '@/lib/utils';
import { storeApi } from '../../store/api';
import StepShell from './StepShell.vue';

const props = defineProps<{ merchant: Merchant; saving: boolean }>();
const emit = defineEmits<{ next: []; back: [] }>();

const primary = ref('#4f46e5');
const accent = ref('#f59e0b');
const presets = [
  ['#4f46e5', '#f59e0b'],
  ['#0f766e', '#f97316'],
  ['#be123c', '#fbbf24'],
  ['#1d4ed8', '#22c55e'],
  ['#111827', '#e11d48'],
  ['#7c3aed', '#06b6d4'],
];

// Paleta con contraste AA garantizado (misma lógica que el catálogo público).
const palette = computed(() => derivePalette(themeTokensSchema.parse({ primary: primary.value, accent: accent.value })));

const logoUrl = ref<string | null>(null);
const uploading = ref(false);
const busy = ref(false);

onMounted(async () => {
  try {
    const t = await storeApi.theme();
    primary.value = t.tokens.primary;
    accent.value = t.tokens.accent;
  } catch {
    /* sin tema guardado: valores por defecto */
  }
});

async function onLogo(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0];
  (e.target as HTMLInputElement).value = '';
  if (!file) return;
  uploading.value = true;
  try {
    logoUrl.value = (await storeApi.logo(file)).url;
  } catch (err) {
    notifyError(err, 'No se pudo subir el logo');
  } finally {
    uploading.value = false;
  }
}

/** Guarda los colores en el tema de la tienda y continúa. */
async function submit() {
  busy.value = true;
  try {
    const current = await storeApi.theme();
    await storeApi.setTheme({ ...current.tokens, primary: primary.value, accent: accent.value });
    emit('next');
  } catch (e) {
    notifyError(e, 'No se pudieron guardar los colores');
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <StepShell
    title="Dale estilo a tu marca"
    description="Elige los colores de tu tienda. Te mostramos cómo se vería tu catálogo."
    :saving="saving || busy"
    show-back
    @submit="submit"
    @back="emit('back')"
  >
    <div class="grid gap-6 md:grid-cols-2">
      <div class="space-y-5">
        <div>
          <p class="mb-2 text-[13px] font-medium text-fg">Combinaciones sugeridas</p>
          <div class="flex flex-wrap gap-2">
            <button
              v-for="[p, a] in presets"
              :key="p + a"
              type="button"
              class="flex h-9 w-14 overflow-hidden rounded-lg border border-border ring-offset-2 ring-offset-surface focus-visible:ring-2 focus-visible:ring-ring"
              :class="{ 'ring-2 ring-primary': p === primary && a === accent }"
              :aria-label="`Usar combinación ${p} y ${a}`"
              :aria-pressed="p === primary && a === accent"
              @click="
                primary = p;
                accent = a;
              "
            >
              <span class="h-full flex-1" :style="{ background: p }" />
              <span class="h-full w-4" :style="{ background: a }" />
            </button>
          </div>
        </div>
        <div class="grid grid-cols-2 gap-4">
          <label class="block">
            <span class="mb-1.5 block text-[13px] font-medium text-fg">Color principal</span>
            <span class="flex items-center gap-2 rounded-lg border border-border bg-surface p-1.5 shadow-sm">
              <input v-model="primary" type="color" class="h-7 w-9 cursor-pointer rounded border-0 bg-transparent" aria-label="Color principal" />
              <span class="font-mono text-xs uppercase text-fg-muted">{{ primary }}</span>
            </span>
          </label>
          <label class="block">
            <span class="mb-1.5 block text-[13px] font-medium text-fg">Color de acento</span>
            <span class="flex items-center gap-2 rounded-lg border border-border bg-surface p-1.5 shadow-sm">
              <input v-model="accent" type="color" class="h-7 w-9 cursor-pointer rounded border-0 bg-transparent" aria-label="Color de acento" />
              <span class="font-mono text-xs uppercase text-fg-muted">{{ accent }}</span>
            </span>
          </label>
        </div>
        <div class="flex items-center gap-3 rounded-xl border border-dashed border-border p-4">
          <img v-if="logoUrl" :src="logoUrl" alt="Logo" class="h-12 w-12 rounded-lg object-cover" />
          <ImagePlus v-else class="h-5 w-5 shrink-0 text-fg-muted" aria-hidden="true" />
          <div class="min-w-0 flex-1">
            <p class="text-sm font-medium text-fg">Logo <span class="font-normal text-fg-muted">(opcional)</span></p>
            <p class="text-xs text-fg-muted">PNG, JPG o WebP hasta 5 MB. Más opciones en Tienda › Diseño.</p>
          </div>
          <label class="inline-flex cursor-pointer items-center rounded-lg border border-border px-3 py-1.5 text-sm font-medium hover:bg-muted">
            {{ uploading ? 'Subiendo…' : logoUrl ? 'Cambiar' : 'Subir logo' }}
            <input type="file" accept="image/jpeg,image/png,image/webp" class="sr-only" :disabled="uploading" @change="onLogo" />
          </label>
        </div>
      </div>

      <div class="rounded-2xl border border-border p-3" :style="{ background: palette.background }" aria-label="Vista previa del catálogo">
        <div class="flex items-center gap-2 rounded-xl px-3 py-2.5" :style="{ background: palette.surface, color: palette.text }">
          <img v-if="logoUrl" :src="logoUrl" alt="" class="h-8 w-8 rounded-lg object-cover" />
          <span v-else class="flex h-8 w-8 items-center justify-center rounded-lg text-xs font-bold" :style="{ background: palette.primary, color: palette.onPrimary }">
            {{ initials(props.merchant.name) }}
          </span>
          <span class="text-sm font-semibold">{{ props.merchant.name }}</span>
          <ShoppingBag class="ml-auto h-4 w-4" aria-hidden="true" />
        </div>
        <div class="mt-3 rounded-xl p-4" :style="{ background: palette.primarySoft, color: palette.text }">
          <p class="text-xs font-medium" :style="{ color: palette.primaryText }">Nueva colección</p>
          <p class="mt-1 text-lg font-semibold">Pide fácil y rápido</p>
          <span class="mt-3 inline-block rounded-lg px-3 py-1.5 text-xs font-semibold" :style="{ background: palette.primary, color: palette.onPrimary }">Ver catálogo</span>
        </div>
        <div class="mt-3 grid grid-cols-2 gap-3">
          <div v-for="n in 2" :key="n" class="rounded-xl p-2" :style="{ background: palette.surface, color: palette.text }">
            <div class="relative h-16 rounded-lg" :style="{ background: palette.border }">
              <span v-if="n === 1" class="absolute left-1.5 top-1.5 rounded px-1.5 py-0.5 text-[10px] font-bold" :style="{ background: palette.accent, color: palette.onAccent }">-20%</span>
            </div>
            <p class="mt-2 text-xs font-medium">Producto {{ n }}</p>
            <p class="text-xs font-semibold" :style="{ color: palette.primaryText }">{{ formatCOP(n === 1 ? 39900 : 54900) }}</p>
          </div>
        </div>
      </div>
    </div>
  </StepShell>
</template>
