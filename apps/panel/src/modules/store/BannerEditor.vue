<script setup lang="ts">
import { BANNER_FITS, BANNER_GAPS, BANNER_HEIGHTS, BANNER_LINK_ACTIONS, bannerOptionsSchema, type BannerOptions } from '@vendeya/shared';
import { ArrowDown, ArrowUp, ChevronDown, Copy, GripVertical, ImagePlus, Loader2, Trash2 } from 'lucide-vue-next';
import { computed, ref, useId } from 'vue';
import Input from '@/components/ui/Input.vue';
import Switch from '@/components/ui/Switch.vue';
import { notifyError } from '@/lib/notify';
import { cn } from '@/lib/utils';
import { toast } from '@/stores/toast';
import { storeApi, type EditableSection, type EditableSlide } from './api';
import { duplicateSlide, MAX_SLIDES, moveInList, newSlide, slideIssues } from './editor';
import FocalPicker from './FocalPicker.vue';
import MediaUpload from './MediaUpload.vue';
import ProductPicker from './ProductPicker.vue';
import Segmented from './Segmented.vue';

/**
 * Banner de imagen: una o varias imágenes (carrusel) SIN texto encima. Ideal para artes que ya
 * traen su propio texto. Cada banner: imagen de escritorio (obligatoria) y móvil (opcional), texto
 * alternativo (obligatorio), ajuste, punto focal y enlace.
 */
const props = defineProps<{ section: EditableSection; categories: { name: string; slug: string }[]; errors: Record<string, string> }>();
const id = useId();
const s = computed(() => props.section);
const slides = computed(() => s.value.slides ?? []);
const opts = computed<BannerOptions>(() => bannerOptionsSchema.parse(s.value.banner ?? {}));
const isCarousel = computed(() => s.value.variant === 'carousel');
const open = ref<string | null>(slides.value[0]?.id ?? null);

const FIT_LABELS = { natural: 'Ajustar sin recortar', cover: 'Cubrir', contain: 'Contener' } as const;
const FIT_HELP = {
  natural: 'Se ve la imagen completa con su proporción original. Recomendado para banners con texto.',
  cover: 'Llena todo el espacio y recorta los bordes que sobren. Elige el punto focal para no cortar lo importante.',
  contain: 'Cabe completa dentro del alto elegido; puede dejar franjas a los lados.',
} as const;
const LINK_LABELS = { none: 'Sin enlace', products: 'Ver productos', product: 'Un producto', category: 'Una categoría', url: 'Enlace externo', whatsapp: 'Abrir WhatsApp' } as const;
const HEIGHT_LABELS = { auto: 'Auto', sm: 'Baja', md: 'Media', lg: 'Alta', xl: 'Muy alta' } as const;
const GAP_LABELS = { none: 'Sin margen', sm: 'Pequeño', md: 'Medio', lg: 'Grande' } as const;
const VARIANT_OPTS = ['single', 'carousel'] as const;
const VARIANT_TEXT = { single: 'Una imagen', carousel: 'Carrusel' } as const;

function setSlides(next: EditableSlide[]) {
  s.value.slides = next;
}
function patch(i: number, p: Partial<EditableSlide>) {
  setSlides(slides.value.map((b, j) => (j === i ? { ...b, ...p } : b)));
}
function setOpt<K extends keyof BannerOptions>(k: K, v: BannerOptions[K]) {
  s.value.banner = { ...opts.value, [k]: v };
}

// ── Agregar (sube primero la imagen: un banner nunca queda sin foto) ──
const adding = ref(false);
async function addFromFile(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  if (slides.value.length >= MAX_SLIDES) return toast.error(`Máximo ${MAX_SLIDES} banners`);
  if (file.size > 5 * 1024 * 1024) return toast.error('La imagen supera 5 MB');
  adding.value = true;
  try {
    const r = await storeApi.media(file);
    const b = newSlide(slides.value, r);
    setSlides([...slides.value, b]);
    open.value = b.id;
    if (slides.value.length > 1 && !isCarousel.value) s.value.variant = 'carousel';
  } catch (err) {
    notifyError(err, 'No se pudo subir la imagen');
  } finally {
    adding.value = false;
  }
}
function duplicate(i: number) {
  const next = duplicateSlide(slides.value, i);
  setSlides(next);
  open.value = next[i + 1]?.id ?? open.value;
}
function remove(i: number) {
  setSlides(slides.value.filter((_, j) => j !== i));
}
function move(from: number, to: number) {
  setSlides(moveInList(slides.value, from, to));
}

// ── Arrastrar para reordenar ──
const dragFrom = ref<number | null>(null);
const dragOver = ref<number | null>(null);
function drop(to: number) {
  const from = dragFrom.value;
  dragFrom.value = dragOver.value = null;
  if (from !== null && from !== to) move(from, to);
}

/** Error de un campo: el del esquema (validación global) o el inmediato del editor. */
function err(i: number, field: string): string | undefined {
  const b = slides.value[i];
  return props.errors[`${i}.${field}`] ?? (b ? slideIssues(b)[field] : undefined);
}
function onLinkAction(i: number, v: string) {
  const a = v as EditableSlide['linkAction'];
  const p: Partial<EditableSlide> = { linkAction: a };
  if (a !== 'url') p.url = undefined;
  if (a !== 'category') p.category = undefined;
  if (a !== 'product') p.product = undefined;
  patch(i, p);
}
</script>

<template>
  <div class="space-y-4" data-field="slides">
    <div class="rounded-lg bg-primary/5 p-2.5 text-xs text-fg-muted">
      Solo imágenes, sin título ni botones encima: ideal si tu banner <strong class="text-fg">ya trae el texto</strong> en la imagen.
    </div>

    <Segmented :model-value="(s.variant as 'single' | 'carousel') ?? 'single'" :options="VARIANT_OPTS" :labels="VARIANT_TEXT" label="Mostrar" @update:model-value="s.variant = $event" />
    <p v-if="!isCarousel && slides.length > 1" class="-mt-2 text-xs text-warning">Con «Una imagen» solo se muestra el primer banner. Cambia a «Carrusel» para mostrarlos todos.</p>

    <!-- ─── Lista de banners ─── -->
    <ul class="space-y-2" aria-label="Banners (arrastra para reordenar)">
      <li
        v-for="(b, i) in slides"
        :key="b.id"
        :data-item="i"
        :class="cn('rounded-lg border', dragOver === i && dragFrom !== i ? 'border-primary' : 'border-border', Object.keys(slideIssues(b)).length && 'border-danger/60')"
        @dragover.prevent="dragOver = i"
        @dragleave="dragOver = null"
        @drop.prevent="drop(i)"
      >
        <div class="flex items-center gap-2 p-2">
          <span draggable="true" class="cursor-grab text-fg-muted" aria-hidden="true" @dragstart="dragFrom = i" @dragend="dragFrom = dragOver = null"><GripVertical class="h-4 w-4" /></span>
          <img v-if="b.mediaUrl" :src="b.mediaUrl" :alt="b.alt || `Banner ${i + 1}`" class="h-9 w-16 shrink-0 rounded object-cover" />
          <span v-else class="flex h-9 w-16 shrink-0 items-center justify-center rounded bg-muted text-[10px] text-fg-muted">Sin vista</span>
          <button
            type="button"
            class="flex min-w-0 flex-1 items-center gap-1 text-left text-xs"
            :aria-expanded="open === b.id"
            :aria-controls="`${id}-b-${i}`"
            @click="open = open === b.id ? null : b.id"
          >
            <span class="min-w-0 flex-1 truncate" :class="b.alt ? 'text-fg' : 'italic text-danger'">{{ b.alt || 'Falta el texto alternativo' }}</span>
            <ChevronDown :class="cn('h-4 w-4 shrink-0 text-fg-muted transition-transform', open === b.id && 'rotate-180')" aria-hidden="true" />
          </button>
          <span class="flex shrink-0 items-center">
            <button type="button" class="rounded p-1 text-fg-muted hover:bg-muted hover:text-fg disabled:opacity-40" :disabled="i === 0" :aria-label="`Subir banner ${i + 1}`" @click="move(i, i - 1)"><ArrowUp class="h-3.5 w-3.5" /></button>
            <button type="button" class="rounded p-1 text-fg-muted hover:bg-muted hover:text-fg disabled:opacity-40" :disabled="i === slides.length - 1" :aria-label="`Bajar banner ${i + 1}`" @click="move(i, i + 1)"><ArrowDown class="h-3.5 w-3.5" /></button>
            <button type="button" class="rounded p-1 text-fg-muted hover:bg-muted hover:text-fg disabled:opacity-40" :disabled="slides.length >= MAX_SLIDES" :aria-label="`Duplicar banner ${i + 1}`" @click="duplicate(i)"><Copy class="h-3.5 w-3.5" /></button>
            <button type="button" class="rounded p-1 text-fg-muted hover:bg-muted hover:text-danger" :aria-label="`Eliminar banner ${i + 1}`" @click="remove(i)"><Trash2 class="h-3.5 w-3.5" /></button>
          </span>
        </div>

        <div v-if="open === b.id" :id="`${id}-b-${i}`" class="space-y-3 border-t border-border p-2.5">
          <div>
            <p class="mb-1 text-xs font-medium text-fg">Imagen para computador <span class="text-danger">*</span></p>
            <MediaUpload :url="b.mediaUrl" :has-key="!!b.mediaKey" :label="`Banner ${i + 1}: imagen para computador`" compact :data-field="`slides.${i}.mediaKey`" @uploaded="patch(i, { mediaKey: $event.key, mediaUrl: $event.url })" />
            <p v-if="err(i, 'mediaKey')" class="mt-1 text-xs text-danger" role="alert">{{ err(i, 'mediaKey') }}</p>
          </div>
          <div>
            <p class="mb-1 text-xs font-medium text-fg">Imagen para celular <span class="font-normal text-fg-muted">(opcional)</span></p>
            <MediaUpload
              :url="b.mediaUrlMobile"
              :has-key="!!b.mediaKeyMobile"
              :label="`Banner ${i + 1}: imagen para celular`"
              compact
              removable
              :data-field="`slides.${i}.mediaKeyMobile`"
              @uploaded="patch(i, { mediaKeyMobile: $event.key, mediaUrlMobile: $event.url })"
              @remove="patch(i, { mediaKeyMobile: undefined, mediaUrlMobile: null })"
            />
            <p class="mt-1 text-xs text-fg-muted">Úsala si tu arte tiene una versión vertical: en celulares se verá mejor y el texto será legible.</p>
          </div>

          <div>
            <label :for="`${id}-alt-${i}`" class="mb-1 block text-xs font-medium text-fg">Texto alternativo <span class="text-danger">*</span></label>
            <Input
              :id="`${id}-alt-${i}`"
              :model-value="b.alt"
              :data-field="`slides.${i}.alt`"
              maxlength="160"
              placeholder="Ej.: 2x1 en jeans de mujer hasta el domingo"
              :invalid="!!err(i, 'alt')"
              @update:model-value="patch(i, { alt: String($event ?? '') })"
            />
            <p v-if="err(i, 'alt')" class="mt-1 text-xs text-danger" role="alert">{{ err(i, 'alt') }}</p>
            <p class="mt-1 text-xs text-fg-muted">Escribe lo que dice o muestra el banner. Lo leen los lectores de pantalla y Google; si tu arte trae texto, cópialo aquí.</p>
          </div>

          <fieldset>
            <legend class="mb-1 text-xs font-medium text-fg">Cómo se ajusta la imagen</legend>
            <div class="flex flex-wrap gap-1" role="radiogroup" aria-label="Ajuste de la imagen">
              <button
                v-for="f in BANNER_FITS"
                :key="f"
                type="button"
                role="radio"
                :aria-checked="(b.fit ?? 'natural') === f"
                :class="cn('rounded-md border px-2 py-1 text-xs', (b.fit ?? 'natural') === f ? 'border-primary bg-primary/10 font-medium text-primary' : 'border-border text-fg-muted hover:bg-muted')"
                @click="patch(i, { fit: f })"
              >
                {{ FIT_LABELS[f] }}
              </button>
            </div>
            <p class="mt-1 text-xs text-fg-muted">{{ FIT_HELP[b.fit ?? 'natural'] }}</p>
          </fieldset>
          <FocalPicker v-if="b.fit === 'cover'" :url="b.mediaUrl" :x="b.focalX" :y="b.focalY" @change="patch(i, $event)" />

          <div>
            <label :for="`${id}-lk-${i}`" class="mb-1 block text-xs font-medium text-fg">Al tocar el banner</label>
            <select
              :id="`${id}-lk-${i}`"
              :data-field="`slides.${i}.linkAction`"
              class="h-9 w-full rounded-lg border border-border bg-surface px-2 text-xs text-fg"
              :value="b.linkAction ?? 'none'"
              @change="onLinkAction(i, ($event.target as HTMLSelectElement).value)"
            >
              <option v-for="a in BANNER_LINK_ACTIONS" :key="a" :value="a">{{ LINK_LABELS[a] }}</option>
            </select>
          </div>
          <div v-if="b.linkAction === 'url'">
            <Input
              :model-value="b.url ?? ''"
              :data-field="`slides.${i}.url`"
              type="url"
              inputmode="url"
              maxlength="300"
              placeholder="https://…"
              :aria-label="`Banner ${i + 1}: enlace externo`"
              :invalid="!!err(i, 'url')"
              @update:model-value="patch(i, { url: String($event ?? '') || undefined })"
            />
            <p v-if="err(i, 'url')" class="mt-1 text-xs text-danger" role="alert">{{ err(i, 'url') }}</p>
            <p v-else class="mt-1 text-xs text-fg-muted">Se abre en otra pestaña. Solo enlaces seguros (https://).</p>
          </div>
          <div v-else-if="b.linkAction === 'category'">
            <select
              :data-field="`slides.${i}.category`"
              :class="cn('h-9 w-full rounded-lg border bg-surface px-2 text-xs text-fg', err(i, 'category') ? 'border-danger' : 'border-border')"
              :value="b.category ?? ''"
              :aria-label="`Banner ${i + 1}: categoría`"
              @change="patch(i, { category: ($event.target as HTMLSelectElement).value || undefined })"
            >
              <option value="" disabled>Elige una categoría…</option>
              <option v-for="c in categories" :key="c.slug" :value="c.slug">{{ c.name }}</option>
            </select>
            <p v-if="!categories.length" class="mt-1 text-xs text-fg-muted">Aún no tienes categorías con productos visibles.</p>
            <p v-if="err(i, 'category')" class="mt-1 text-xs text-danger" role="alert">{{ err(i, 'category') }}</p>
          </div>
          <div v-else-if="b.linkAction === 'product'">
            <ProductPicker :model-value="b.product" :label="`Banner ${i + 1}: producto`" :invalid="!!err(i, 'product')" :data-field="`slides.${i}.product`" @update:model-value="patch(i, { product: $event })" />
            <p v-if="err(i, 'product')" class="mt-1 text-xs text-danger" role="alert">{{ err(i, 'product') }}</p>
          </div>
          <p v-else-if="b.linkAction === 'whatsapp'" class="text-xs text-fg-muted">Abre el chat de WhatsApp de tu tienda.</p>
        </div>
      </li>
    </ul>

    <p v-if="!slides.length" class="rounded-lg border border-dashed border-border p-3 text-center text-xs text-fg-muted">Sube tu primer banner. Recomendado: 1600 × 600 px para computador y 800 × 1000 px para celular.</p>
    <p v-if="errors['']" class="text-xs text-danger" role="alert">{{ errors[''] }}</p>

    <label
      v-if="slides.length < MAX_SLIDES"
      :class="cn('flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-dashed border-border px-3 py-2 text-sm font-medium text-fg-muted hover:bg-muted hover:text-fg focus-within:ring-2 focus-within:ring-ring', adding && 'pointer-events-none opacity-60')"
    >
      <Loader2 v-if="adding" class="h-4 w-4 animate-spin" aria-hidden="true" /><ImagePlus v-else class="h-4 w-4" aria-hidden="true" />
      {{ adding ? 'Subiendo…' : slides.length ? 'Agregar otro banner' : 'Subir banner' }}
      <input type="file" accept="image/jpeg,image/png,image/webp" class="sr-only" aria-label="Agregar banner (subir imagen)" :disabled="adding" @change="addFromFile" />
    </label>
    <p v-else class="text-xs text-fg-muted">Máximo {{ MAX_SLIDES }} banners por sección.</p>
    <p class="-mt-2 text-xs text-fg-muted">JPG, PNG o WebP de hasta 5 MB. {{ slides.length }}/{{ MAX_SLIDES }}</p>

    <!-- ─── Opciones ─── -->
    <fieldset class="space-y-3 border-t border-border pt-3" data-field="banner">
      <legend class="sr-only">Opciones del banner</legend>
      <p class="text-[13px] font-medium text-fg">Opciones del banner</p>
      <Segmented :model-value="opts.heightDesktop" :options="BANNER_HEIGHTS" :labels="HEIGHT_LABELS" label="Alto en computador" wrap @update:model-value="setOpt('heightDesktop', $event)" />
      <Segmented :model-value="opts.heightMobile" :options="BANNER_HEIGHTS" :labels="HEIGHT_LABELS" label="Alto en celular" wrap @update:model-value="setOpt('heightMobile', $event)" />
      <p class="-mt-2 text-xs text-fg-muted">«Auto» respeta la proporción de la imagen (no recorta).</p>
      <div>
        <label :for="`${id}-rad`" class="mb-1 flex justify-between text-xs text-fg"><span>Esquinas redondeadas</span><span class="text-fg-muted">{{ opts.radius }} px</span></label>
        <input :id="`${id}-rad`" type="range" min="0" max="40" step="2" :value="opts.radius" class="w-full accent-[rgb(var(--primary))]" @input="setOpt('radius', Number(($event.target as HTMLInputElement).value))" />
      </div>
      <Segmented :model-value="opts.gap" :options="BANNER_GAPS" :labels="GAP_LABELS" label="Margen alrededor" wrap @update:model-value="setOpt('gap', $event)" />
      <template v-if="isCarousel">
        <Switch :id="`${id}-ap`" :model-value="opts.autoplay" label="Pasar solo (reproducción automática)" @update:model-value="setOpt('autoplay', $event)" />
        <div v-if="opts.autoplay">
          <label :for="`${id}-int`" class="mb-1 flex justify-between text-xs text-fg"><span>Cambiar cada</span><span class="text-fg-muted">{{ Math.round(opts.intervalMs / 1000) }} s</span></label>
          <input :id="`${id}-int`" type="range" min="3000" max="12000" step="1000" :value="opts.intervalMs" class="w-full accent-[rgb(var(--primary))]" @input="setOpt('intervalMs', Number(($event.target as HTMLInputElement).value))" />
        </div>
        <Switch :id="`${id}-ar`" :model-value="opts.arrows" label="Mostrar flechas" @update:model-value="setOpt('arrows', $event)" />
        <Switch :id="`${id}-dt`" :model-value="opts.dots" label="Mostrar puntos de navegación" @update:model-value="setOpt('dots', $event)" />
      </template>
    </fieldset>
  </div>
</template>
