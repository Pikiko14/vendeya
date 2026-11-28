<script setup lang="ts">
import { BENEFIT_ICONS, SECTION_BACKGROUNDS, SECTION_VARIANTS, sectionVariant, type Palette, type SectionBackground } from '@vendeya/shared';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ImagePlus, Plus, Trash2, X } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import Button from '@/components/ui/Button.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Textarea from '@/components/ui/Textarea.vue';
import { notifyError } from '@/lib/notify';
import { cn } from '@/lib/utils';
import { toast } from '@/stores/toast';
import { BACKGROUND_LABELS, BENEFIT_ICON_LABELS, MAX_ITEMS, storeApi, VARIANT_LABELS, type EditableItem, type EditableSection } from './api';
import { BENEFIT_ICON_COMPONENTS, paletteFor } from './look';
import VariantGlyph from './VariantGlyph.vue';

/** Editor de una sección (variante, fondo y contenido según su tipo). Edita el objeto en sitio. */
const props = defineProps<{ section: EditableSection; palette: Palette }>();
const emit = defineEmits<{ remove: [] }>();
const s = computed(() => props.section);

const variants = computed(() => SECTION_VARIANTS[s.value.type] as readonly string[]);
const currentVariant = computed(() => sectionVariant(s.value));
const swatches = computed(() =>
  SECTION_BACKGROUNDS.map((bg) => {
    const p = paletteFor(props.palette, bg);
    return { bg, label: BACKGROUND_LABELS[bg], background: p.background, text: p.text, dot: p.primary };
  }),
);
const currentBg = computed<SectionBackground>(() => s.value.background ?? 'default');
const has = (...types: EditableSection['type'][]) => types.includes(s.value.type);
const titleLabel = computed(() => (s.value.type === 'announcement' ? 'Texto del anuncio' : s.value.type === 'benefits' ? 'Título (opcional)' : 'Título'));
const id = (k: string) => `s-${k}-${s.value.id}`;

// ── Elementos ──
const items = computed(() => s.value.items ?? []);
const canAdd = computed(() => items.value.length < MAX_ITEMS);
function addItem(item: EditableItem) {
  if (!canAdd.value) return toast.error(`Máximo ${MAX_ITEMS} elementos`);
  s.value.items = [...items.value, item];
}
function removeItem(j: number) {
  s.value.items = items.value.filter((_, k) => k !== j);
}
function moveItem(j: number, d: -1 | 1) {
  const k = j + d;
  if (k < 0 || k >= items.value.length) return;
  const next = [...items.value];
  [next[j], next[k]] = [next[k]!, next[j]!];
  s.value.items = next;
}
const ITEM_NOUN: Partial<Record<EditableSection['type'], string>> = { faq: 'pregunta', testimonials: 'testimonio', benefits: 'beneficio', brands: 'marca' };

// ── Imágenes ──
const uploading = ref<string | null>(null);
const accept = 'image/jpeg,image/png,image/webp';
function pick(e: Event): File[] {
  const input = e.target as HTMLInputElement;
  const files = [...(input.files ?? [])];
  input.value = '';
  const ok = files.filter((f) => f.size <= 5 * 1024 * 1024);
  if (ok.length < files.length) toast.error('Algunas imágenes superan 5 MB y no se subieron');
  return ok;
}
async function upload(file: File) {
  return storeApi.media(file);
}
async function uploadMain(e: Event) {
  const [file] = pick(e);
  if (!file) return;
  uploading.value = 'main';
  try {
    const r = await upload(file);
    s.value.mediaKey = r.key;
    s.value.mediaUrl = r.url;
  } catch (err) {
    notifyError(err, 'No se pudo subir la imagen');
  } finally {
    uploading.value = null;
  }
}
async function uploadGallery(e: Event) {
  const room = MAX_ITEMS - items.value.length;
  const files = pick(e);
  if (files.length > room) toast.error(`La galería admite máximo ${MAX_ITEMS} fotos`);
  const list = files.slice(0, room);
  if (!list.length) return;
  uploading.value = 'gallery';
  try {
    for (const f of list) {
      const r = await upload(f);
      s.value.items = [...(s.value.items ?? []), { title: '', mediaKey: r.key, mediaUrl: r.url }];
    }
  } catch (err) {
    notifyError(err, 'No se pudo subir la imagen');
  } finally {
    uploading.value = null;
  }
}
async function uploadItem(it: EditableItem, j: number, e: Event) {
  const [file] = pick(e);
  if (!file) return;
  uploading.value = `item-${j}`;
  try {
    const r = await upload(file);
    it.mediaKey = r.key;
    it.mediaUrl = r.url;
  } catch (err) {
    notifyError(err, 'No se pudo subir la imagen');
  } finally {
    uploading.value = null;
  }
}
function clearMain() {
  s.value.mediaKey = undefined;
  s.value.mediaUrl = null;
}
</script>

<template>
  <div class="space-y-4">
    <!-- Variante -->
    <fieldset v-if="variants.length > 1">
      <legend class="mb-1.5 text-[13px] font-medium text-fg">Estilo</legend>
      <div class="flex flex-wrap gap-1.5" role="radiogroup" :aria-label="`Estilo de la sección`">
        <button
          v-for="v in variants"
          :key="v"
          type="button"
          role="radio"
          :aria-checked="currentVariant === v"
          :class="cn('inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors', currentVariant === v ? 'border-primary bg-primary/10 text-primary' : 'border-border text-fg-muted hover:bg-muted')"
          @click="s.variant = v"
        >
          <VariantGlyph :variant="v" />{{ VARIANT_LABELS[v] ?? v }}
        </button>
      </div>
    </fieldset>

    <!-- Fondo -->
    <fieldset v-if="s.type !== 'products'">
      <legend class="mb-1.5 text-[13px] font-medium text-fg">Fondo <span class="font-normal text-fg-muted">· {{ BACKGROUND_LABELS[currentBg] }}</span></legend>
      <div class="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Fondo de la sección">
        <button
          v-for="w in swatches"
          :key="w.bg"
          type="button"
          role="radio"
          :aria-checked="currentBg === w.bg"
          :aria-label="w.label"
          :title="w.label"
          :class="cn('relative flex h-9 w-11 items-center justify-center rounded-lg border text-xs font-semibold transition', currentBg === w.bg ? 'border-primary ring-2 ring-primary ring-offset-1' : 'border-border hover:scale-105')"
          :style="{ background: w.background, color: w.text }"
          @click="s.background = w.bg === 'default' ? undefined : w.bg"
        >
          Aa<span class="absolute bottom-1 right-1 h-1.5 w-1.5 rounded-full" :style="{ background: w.dot }" />
        </button>
      </div>
    </fieldset>

    <!-- Textos -->
    <FormField :label="titleLabel" :for="id('t')">
      <Input :id="id('t')" v-model="s.title" maxlength="80" />
    </FormField>
    <FormField v-if="has('hero', 'offers', 'banner', 'whatsapp', 'featured', 'bestsellers', 'products', 'gallery')" label="Subtítulo" :for="id('st')">
      <Input :id="id('st')" v-model="s.subtitle" maxlength="200" />
    </FormField>
    <FormField v-if="has('hero', 'banner', 'whatsapp')" label="Texto del botón" :for="id('cta')" :hint="s.type === 'whatsapp' ? 'Abre el chat de WhatsApp de tu tienda.' : undefined">
      <Input :id="id('cta')" v-model="s.ctaLabel" maxlength="30" :placeholder="s.type === 'whatsapp' ? 'Escríbenos' : 'Ver catálogo'" />
    </FormField>
    <FormField v-if="s.type === 'offers'" label="Termina (hora de Colombia)" :for="id('end')" hint="Muestra una cuenta regresiva.">
      <Input :id="id('end')" :model-value="s.endsAt ? new Date(new Date(s.endsAt).getTime() - 5 * 3_600_000).toISOString().slice(0, 16) : ''" type="datetime-local" @update:model-value="s.endsAt = $event ? new Date(`${$event}:00-05:00`).toISOString() : undefined" />
    </FormField>

    <!-- Imagen principal -->
    <div v-if="has('hero', 'banner')">
      <p class="mb-1.5 text-[13px] font-medium text-fg">{{ s.type === 'hero' ? 'Imagen de portada' : 'Imagen del banner' }}</p>
      <div class="flex items-center gap-3">
        <img v-if="s.mediaUrl" :src="s.mediaUrl" alt="Imagen de la sección" class="h-16 w-28 rounded-lg object-cover" />
        <label class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-sm hover:bg-muted">
          <ImagePlus class="h-4 w-4" aria-hidden="true" />{{ uploading === 'main' ? 'Subiendo…' : s.mediaUrl || s.mediaKey ? 'Cambiar' : 'Subir imagen' }}
          <input type="file" :accept="accept" class="sr-only" @change="uploadMain" />
        </label>
        <button v-if="s.mediaKey" type="button" class="text-sm text-danger hover:underline" @click="clearMain">Quitar</button>
      </div>
    </div>

    <!-- Beneficios -->
    <div v-if="s.type === 'benefits'" class="space-y-2">
      <div v-for="(it, j) in items" :key="j" class="space-y-2 rounded-lg bg-muted/40 p-2">
        <div class="flex items-center gap-1">
          <span class="text-xs font-medium text-fg-muted">Ícono</span>
          <div class="flex flex-1 flex-wrap gap-1" role="radiogroup" :aria-label="`Ícono del beneficio ${j + 1}`">
            <button
              v-for="ic in BENEFIT_ICONS"
              :key="ic"
              type="button"
              role="radio"
              :aria-checked="(it.icon ?? 'star') === ic"
              :aria-label="BENEFIT_ICON_LABELS[ic]"
              :title="BENEFIT_ICON_LABELS[ic]"
              :class="cn('flex h-7 w-7 items-center justify-center rounded-md border transition-colors', (it.icon ?? 'star') === ic ? 'border-primary bg-primary/10 text-primary' : 'border-transparent text-fg-muted hover:bg-muted')"
              @click="it.icon = ic"
            >
              <component :is="BENEFIT_ICON_COMPONENTS[ic]" class="h-4 w-4" />
            </button>
          </div>
        </div>
        <div class="flex gap-2">
          <Input v-model="it.title" maxlength="120" placeholder="Título" :aria-label="`Beneficio ${j + 1}: título`" class="flex-1" />
          <Button variant="ghost" size="icon-sm" :aria-label="`Subir beneficio ${j + 1}`" @click="moveItem(j, -1)"><ArrowUp class="h-4 w-4" /></Button>
          <Button variant="ghost" size="icon-sm" :aria-label="`Quitar beneficio ${j + 1}`" @click="removeItem(j)"><Trash2 class="h-4 w-4" /></Button>
        </div>
        <Input v-model="it.body" maxlength="600" placeholder="Descripción corta" :aria-label="`Beneficio ${j + 1}: descripción`" />
      </div>
      <Button v-if="canAdd" variant="outline" size="sm" @click="addItem({ icon: 'star', title: '', body: '' })"><Plus class="h-4 w-4" /> Agregar beneficio</Button>
    </div>

    <!-- Galería -->
    <div v-else-if="s.type === 'gallery'" class="space-y-2">
      <p class="text-[13px] font-medium text-fg">Fotos <span class="font-normal text-fg-muted">({{ items.length }}/{{ MAX_ITEMS }})</span></p>
      <p v-if="!items.length" class="text-xs text-fg-muted">La galería no se muestra en tu tienda hasta que subas al menos una foto.</p>
      <ul class="grid grid-cols-3 gap-2">
        <li v-for="(it, j) in items" :key="it.mediaKey ?? j" class="group relative overflow-hidden rounded-lg border border-border bg-muted">
          <img v-if="it.mediaUrl" :src="it.mediaUrl" :alt="it.title || `Foto ${j + 1}`" class="aspect-square w-full object-cover" />
          <span v-else class="flex aspect-square items-center justify-center text-[11px] text-fg-muted">Foto {{ j + 1 }}</span>
          <div class="absolute inset-x-0 top-0 flex justify-between p-1 opacity-100 sm:opacity-0 sm:transition-opacity sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
            <span class="flex gap-0.5">
              <button type="button" class="rounded bg-black/60 p-0.5 text-white disabled:opacity-30" :disabled="j === 0" :aria-label="`Mover foto ${j + 1} a la izquierda`" @click="moveItem(j, -1)"><ArrowLeft class="h-3.5 w-3.5" /></button>
              <button type="button" class="rounded bg-black/60 p-0.5 text-white disabled:opacity-30" :disabled="j === items.length - 1" :aria-label="`Mover foto ${j + 1} a la derecha`" @click="moveItem(j, 1)"><ArrowRight class="h-3.5 w-3.5" /></button>
            </span>
            <button type="button" class="rounded bg-black/60 p-0.5 text-white" :aria-label="`Quitar foto ${j + 1}`" @click="removeItem(j)"><X class="h-3.5 w-3.5" /></button>
          </div>
          <input v-model="it.title" maxlength="120" placeholder="Pie de foto" :aria-label="`Pie de la foto ${j + 1}`" class="w-full border-t border-border bg-surface px-1.5 py-1 text-[11px] text-fg focus:outline-none" />
        </li>
        <li v-if="canAdd">
          <label class="flex aspect-square cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-border text-center text-xs text-fg-muted hover:bg-muted">
            <ImagePlus class="h-5 w-5" aria-hidden="true" />{{ uploading === 'gallery' ? 'Subiendo…' : 'Agregar fotos' }}
            <input type="file" :accept="accept" multiple class="sr-only" :disabled="uploading === 'gallery'" @change="uploadGallery" />
          </label>
        </li>
      </ul>
    </div>

    <!-- Marcas -->
    <div v-else-if="s.type === 'brands'" class="space-y-2">
      <p v-if="!items.length" class="text-xs text-fg-muted">Agrega las marcas que vendes. La sección no se muestra hasta que tenga al menos una.</p>
      <div v-for="(it, j) in items" :key="j" class="flex items-center gap-2 rounded-lg bg-muted/40 p-2">
        <label class="relative flex h-10 w-14 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-md border border-dashed border-border bg-surface text-fg-muted hover:bg-muted" :title="it.mediaUrl ? 'Cambiar logo' : 'Subir logo (opcional)'">
          <img v-if="it.mediaUrl" :src="it.mediaUrl" :alt="`Logo de ${it.title}`" class="h-full w-full object-contain" />
          <span v-else-if="uploading === `item-${j}`" class="text-[10px]">…</span>
          <ImagePlus v-else class="h-4 w-4" aria-hidden="true" />
          <span class="sr-only">Logo de la marca {{ j + 1 }}</span>
          <input type="file" :accept="accept" class="sr-only" @change="uploadItem(it, j, $event)" />
        </label>
        <Input v-model="it.title" maxlength="120" placeholder="Nombre de la marca" :aria-label="`Marca ${j + 1}: nombre`" class="flex-1" />
        <Button v-if="it.mediaKey" variant="ghost" size="icon-sm" :aria-label="`Quitar logo de la marca ${j + 1}`" @click="(it.mediaKey = undefined), (it.mediaUrl = null)"><X class="h-4 w-4" /></Button>
        <Button variant="ghost" size="icon-sm" :aria-label="`Subir marca ${j + 1}`" @click="moveItem(j, -1)"><ArrowUp class="h-4 w-4" /></Button>
        <Button variant="ghost" size="icon-sm" :aria-label="`Quitar marca ${j + 1}`" @click="removeItem(j)"><Trash2 class="h-4 w-4" /></Button>
      </div>
      <Button v-if="canAdd" variant="outline" size="sm" @click="addItem({ title: '' })"><Plus class="h-4 w-4" /> Agregar marca</Button>
    </div>

    <!-- Testimonios y preguntas -->
    <div v-else-if="has('testimonials', 'faq')" class="space-y-2">
      <div v-for="(it, j) in items" :key="j" class="space-y-2 rounded-lg bg-muted/40 p-2">
        <div class="flex gap-2">
          <Input v-model="it.title" maxlength="120" :placeholder="s.type === 'faq' ? 'Pregunta' : 'Título'" :aria-label="`Elemento ${j + 1}: título`" class="flex-1" />
          <Button variant="ghost" size="icon-sm" :aria-label="`Subir elemento ${j + 1}`" @click="moveItem(j, -1)"><ArrowUp class="h-4 w-4" /></Button>
          <Button variant="ghost" size="icon-sm" :aria-label="`Bajar elemento ${j + 1}`" @click="moveItem(j, 1)"><ArrowDown class="h-4 w-4" /></Button>
          <Button variant="ghost" size="icon-sm" :aria-label="`Quitar elemento ${j + 1}`" @click="removeItem(j)"><Trash2 class="h-4 w-4" /></Button>
        </div>
        <Textarea v-model="it.body" :rows="2" maxlength="600" :placeholder="s.type === 'faq' ? 'Respuesta' : 'Testimonio'" :aria-label="`Elemento ${j + 1}: texto`" />
        <Input v-if="s.type === 'testimonials'" v-model="it.author" maxlength="60" placeholder="Nombre del cliente" :aria-label="`Elemento ${j + 1}: autor`" />
      </div>
      <p v-if="s.type === 'testimonials' && !items.length" class="text-xs text-fg-muted">Agrega opiniones reales de tus clientes; la sección no se muestra mientras esté vacía.</p>
      <Button v-if="canAdd" variant="outline" size="sm" @click="addItem({ title: '', body: '', author: '' })"><Plus class="h-4 w-4" /> Agregar {{ ITEM_NOUN[s.type] }}</Button>
    </div>

    <div class="flex justify-end">
      <Button variant="ghost" size="sm" class="text-danger" @click="emit('remove')"><Trash2 class="h-4 w-4" /> Eliminar sección</Button>
    </div>
  </div>
</template>
