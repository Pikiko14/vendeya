<script setup lang="ts">
import { ArrowDown, ArrowUp, Copy, ImagePlus, Plus, Trash2, X } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import Button from '@/components/ui/Button.vue';
import Input from '@/components/ui/Input.vue';
import Textarea from '@/components/ui/Textarea.vue';
import { notifyError } from '@/lib/notify';
import { toast } from '@/stores/toast';
import { MAX_ITEMS, storeApi, type EditableItem, type EditableSection } from './api';
import { moveInList, newItem } from './editor';
import IconPicker from './IconPicker.vue';

/** Elementos de una sección (beneficios, fotos, marcas, testimonios, preguntas). Edita en sitio. */
const props = defineProps<{ section: EditableSection; errors?: Record<string, string> }>();
const s = computed(() => props.section);

type Cfg = { noun: string; icon?: boolean; image?: 'photo' | 'logo' | 'avatar'; title: string; body?: string; author?: boolean; multiUpload?: boolean };
const CONFIG: Partial<Record<EditableSection['type'], Cfg>> = {
  benefits: { noun: 'beneficio', icon: true, title: 'Título', body: 'Descripción corta' },
  gallery: { noun: 'foto', image: 'photo', title: 'Pie de foto', multiUpload: true },
  brands: { noun: 'marca', image: 'logo', title: 'Nombre de la marca' },
  testimonials: { noun: 'testimonio', image: 'avatar', title: 'Título (opcional)', body: 'Testimonio', author: true },
  faq: { noun: 'pregunta', title: 'Pregunta', body: 'Respuesta' },
};
const cfg = computed<Cfg>(() => CONFIG[s.value.type] ?? { noun: 'elemento', title: 'Título', body: 'Texto' });
const items = computed(() => s.value.items ?? []);
const canAdd = computed(() => items.value.length < MAX_ITEMS);
const uploading = ref<string | null>(null);
const accept = 'image/jpeg,image/png,image/webp';

function setItems(list: EditableItem[]) {
  s.value.items = list;
}
function add() {
  if (!canAdd.value) return toast.error(`Máximo ${MAX_ITEMS} elementos`);
  setItems([...items.value, newItem(items.value, cfg.value.icon ? { icon: 'star' } : {})]);
}
function duplicate(j: number) {
  if (!canAdd.value) return toast.error(`Máximo ${MAX_ITEMS} elementos`);
  const next = [...items.value];
  next.splice(j + 1, 0, { ...items.value[j]!, id: newItem(items.value).id });
  setItems(next);
}
function remove(j: number) {
  setItems(items.value.filter((_, k) => k !== j));
}
function pick(e: Event): File[] {
  const input = e.target as HTMLInputElement;
  const files = [...(input.files ?? [])];
  input.value = '';
  const ok = files.filter((f) => f.size <= 5 * 1024 * 1024);
  if (ok.length < files.length) toast.error('Algunas imágenes superan 5 MB y no se subieron');
  return ok;
}
async function uploadItem(it: EditableItem, j: number, e: Event) {
  const [file] = pick(e);
  if (!file) return;
  uploading.value = `item-${j}`;
  try {
    const r = await storeApi.media(file);
    it.mediaKey = r.key;
    it.mediaUrl = r.url;
  } catch (err) {
    notifyError(err, 'No se pudo subir la imagen');
  } finally {
    uploading.value = null;
  }
}
async function uploadMany(e: Event) {
  const room = MAX_ITEMS - items.value.length;
  const files = pick(e);
  if (files.length > room) toast.error(`Máximo ${MAX_ITEMS} fotos`);
  const list = files.slice(0, room);
  if (!list.length) return;
  uploading.value = 'many';
  try {
    for (const f of list) {
      const r = await storeApi.media(f);
      setItems([...(s.value.items ?? []), newItem(s.value.items, { mediaKey: r.key, mediaUrl: r.url })]);
    }
  } catch (err) {
    notifyError(err, 'No se pudo subir la imagen');
  } finally {
    uploading.value = null;
  }
}
const err = (j: number, f: string) => props.errors?.[`${j}.${f}`];
</script>

<template>
  <div class="space-y-2">
    <p class="text-xs text-fg-muted">{{ items.length }}/{{ MAX_ITEMS }} · Los elementos vacíos no se muestran en la tienda.</p>
    <div v-for="(it, j) in items" :key="it.id ?? j" class="space-y-2 rounded-lg border border-border p-2.5" :data-item="j">
      <div class="flex items-center gap-1.5">
        <IconPicker v-if="cfg.icon" :model-value="it.icon" :label="`Ícono del ${cfg.noun} ${j + 1}`" :allow-none="false" compact :data-field="`items.${j}.icon`" @update:model-value="it.icon = $event ?? undefined" />
        <label
          v-if="cfg.image"
          class="relative flex h-9 w-12 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-md border border-dashed border-border bg-surface text-fg-muted hover:bg-muted"
          :title="it.mediaUrl ? 'Cambiar imagen' : 'Subir imagen'"
          :data-field="`items.${j}.image`"
        >
          <img v-if="it.mediaUrl" :src="it.mediaUrl" alt="" :class="cfg.image === 'logo' ? 'h-full w-full object-contain' : 'h-full w-full object-cover'" />
          <span v-else-if="uploading === `item-${j}`" class="text-[10px]">…</span>
          <ImagePlus v-else class="h-4 w-4" aria-hidden="true" />
          <span class="sr-only">Imagen del {{ cfg.noun }} {{ j + 1 }}</span>
          <input type="file" :accept="accept" class="sr-only" @change="uploadItem(it, j, $event)" />
        </label>
        <Input
          v-model="it.title"
          :data-field="`items.${j}.title`"
          maxlength="120"
          :placeholder="cfg.title"
          :aria-label="`${cfg.noun} ${j + 1}: ${cfg.title.toLowerCase()}`"
          :invalid="!!err(j, 'title')"
          class="flex-1"
        />
      </div>
      <Textarea v-if="cfg.body" v-model="it.body" :data-field="`items.${j}.body`" :rows="2" maxlength="600" :placeholder="cfg.body" :aria-label="`${cfg.noun} ${j + 1}: ${cfg.body.toLowerCase()}`" :invalid="!!err(j, 'body')" />
      <Input v-if="cfg.author" v-model="it.author" :data-field="`items.${j}.author`" maxlength="60" placeholder="Nombre del cliente" :aria-label="`${cfg.noun} ${j + 1}: autor`" />
      <p v-for="f in ['title', 'body', 'author', 'icon', 'mediaKey']" v-show="err(j, f)" :key="f" class="text-xs text-danger" role="alert">{{ err(j, f) }}</p>
      <div class="flex items-center justify-end gap-0.5">
        <Button v-if="it.mediaKey" variant="ghost" size="sm" class="mr-auto text-xs" @click="(it.mediaKey = undefined), (it.mediaUrl = null)"><X class="h-3.5 w-3.5" /> Quitar imagen</Button>
        <Button variant="ghost" size="icon-sm" :disabled="j === 0" :aria-label="`Subir ${cfg.noun} ${j + 1}`" @click="setItems(moveInList(items, j, j - 1))"><ArrowUp class="h-4 w-4" /></Button>
        <Button variant="ghost" size="icon-sm" :disabled="j === items.length - 1" :aria-label="`Bajar ${cfg.noun} ${j + 1}`" @click="setItems(moveInList(items, j, j + 1))"><ArrowDown class="h-4 w-4" /></Button>
        <Button variant="ghost" size="icon-sm" :disabled="!canAdd" :aria-label="`Duplicar ${cfg.noun} ${j + 1}`" @click="duplicate(j)"><Copy class="h-4 w-4" /></Button>
        <Button variant="ghost" size="icon-sm" :aria-label="`Quitar ${cfg.noun} ${j + 1}`" @click="remove(j)"><Trash2 class="h-4 w-4" /></Button>
      </div>
    </div>
    <p v-if="errors?.['']" class="text-xs text-danger" role="alert">{{ errors[''] }}</p>
    <div v-if="canAdd" class="flex flex-wrap gap-2">
      <Button variant="outline" size="sm" data-field="items" @click="add"><Plus class="h-4 w-4" /> Agregar {{ cfg.noun }}</Button>
      <label v-if="cfg.multiUpload" class="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-medium hover:bg-muted">
        <ImagePlus class="h-4 w-4" aria-hidden="true" />{{ uploading === 'many' ? 'Subiendo…' : 'Subir varias fotos' }}
        <input type="file" :accept="accept" multiple class="sr-only" :disabled="uploading === 'many'" @change="uploadMany" />
      </label>
    </div>
  </div>
</template>
