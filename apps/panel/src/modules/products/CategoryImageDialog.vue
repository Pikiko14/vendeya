<script setup lang="ts">
import { ImagePlus, RefreshCw, Trash2 } from 'lucide-vue-next';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import Alert from '@/components/ui/Alert.vue';
import Button from '@/components/ui/Button.vue';
import Dialog from '@/components/ui/Dialog.vue';
import { toApiError } from '@/lib/errors';
import { initials } from '@/lib/utils';
import { categoriesApi, type Category, type CategoryImage } from './api';
import { loadImage, validateImageFile } from './crop';
import SquareCropper from './SquareCropper.vue';

/** Subir, cambiar o quitar la imagen de una categoría, con encuadre cuadrado antes de subir. */
const open = defineModel<boolean>('open', { default: false });
const props = defineProps<{ category: Category | null }>();
const emit = defineEmits<{ saved: [image: CategoryImage]; removed: [] }>();

const picked = ref<{ img: HTMLImageElement; url: string } | null>(null);
const error = ref('');
const busy = ref<'upload' | 'remove' | null>(null);
const progress = ref(0);
const dragOver = ref(false);
const cropper = ref<InstanceType<typeof SquareCropper> | null>(null);

const hasImage = computed(() => !!props.category?.imageThumbUrl || !!props.category?.imageUrl);

function reset() {
  if (picked.value) URL.revokeObjectURL(picked.value.url);
  picked.value = null;
  error.value = '';
  progress.value = 0;
  busy.value = null;
}
watch(open, (o) => {
  if (!o) reset();
});
onBeforeUnmount(reset);

async function choose(file: File | undefined | null) {
  if (!file) return;
  error.value = '';
  const invalid = validateImageFile(file);
  if (invalid) return (error.value = invalid);
  try {
    const loaded = await loadImage(file);
    if (picked.value) URL.revokeObjectURL(picked.value.url);
    picked.value = loaded;
  } catch (e) {
    error.value = (e as Error).message;
  }
}
function onInput(e: Event) {
  const input = e.target as HTMLInputElement;
  void choose(input.files?.[0]);
  input.value = '';
}
function onDrop(e: DragEvent) {
  dragOver.value = false;
  void choose(e.dataTransfer?.files?.[0]);
}

function apiMessage(e: unknown, fallback: string) {
  const err = toApiError(e);
  if (err.code === 'NETWORK_ERROR') return 'Sin conexión con el servidor. Revisa tu internet e intenta de nuevo.';
  if (err.status === 413) return 'La imagen es demasiado pesada. El máximo es 5 MB.';
  if (err.status === 403) return 'No tienes permiso para cambiar la imagen de esta categoría.';
  return err.messages[0] || fallback;
}

async function save() {
  if (!props.category || !cropper.value) return;
  error.value = '';
  busy.value = 'upload';
  progress.value = 0;
  try {
    const blob = await cropper.value.exportBlob();
    const image = await categoriesApi.uploadImage(props.category.id, blob, (p) => (progress.value = p));
    emit('saved', image);
    open.value = false;
  } catch (e) {
    error.value = e instanceof Error && !('status' in e) ? e.message : apiMessage(e, 'No se pudo subir la imagen');
  } finally {
    busy.value = null;
  }
}

async function remove() {
  if (!props.category) return;
  error.value = '';
  busy.value = 'remove';
  try {
    await categoriesApi.removeImage(props.category.id);
    emit('removed');
    open.value = false;
  } catch (e) {
    error.value = apiMessage(e, 'No se pudo quitar la imagen');
  } finally {
    busy.value = null;
  }
}
</script>

<template>
  <Dialog v-model:open="open" :title="category ? `Imagen de “${category.name}”` : 'Imagen de la categoría'" description="Se muestra en tu tienda en círculo, cuadrado o tarjeta, según tu diseño." :dismissible="!busy">
    <div class="space-y-4">
      <template v-if="picked">
        <SquareCropper ref="cropper" :img="picked.img" :src="picked.url" :alt="`Imagen de ${category?.name ?? 'la categoría'}`" />
        <p class="text-xs text-fg-muted">Arrastra para encuadrar y usa el zoom. Guardamos un cuadrado de alta calidad.</p>
      </template>

      <div v-else class="flex flex-col items-center gap-4 sm:flex-row">
        <div class="relative h-28 w-28 shrink-0 overflow-hidden rounded-xl bg-muted" :style="category?.imageBlur ? { backgroundImage: `url(${category.imageBlur})`, backgroundSize: 'cover' } : undefined">
          <img v-if="category?.imageThumbUrl || category?.imageUrl" :src="category.imageThumbUrl || category.imageUrl || ''" :alt="`Imagen actual de ${category.name}`" class="h-full w-full object-cover" />
          <span v-else class="flex h-full w-full items-center justify-center text-2xl font-semibold text-fg-muted" aria-hidden="true">{{ initials(category?.name) }}</span>
        </div>
        <label
          :class="['flex w-full flex-1 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed p-5 text-center text-sm transition-colors focus-within:ring-2 focus-within:ring-ring', dragOver ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50']"
          @dragover.prevent="dragOver = true"
          @dragleave="dragOver = false"
          @drop.prevent="onDrop"
        >
          <ImagePlus class="h-6 w-6 text-fg-muted" aria-hidden="true" />
          <span class="font-medium text-fg">{{ hasImage ? 'Elegir otra imagen' : 'Elegir imagen' }}</span>
          <span class="text-xs text-fg-muted">JPG, PNG o WebP de hasta 5 MB. También puedes arrastrarla aquí.</span>
          <input type="file" accept="image/jpeg,image/png,image/webp" class="sr-only" aria-label="Elegir imagen de la categoría" data-testid="cat-image-input" @change="onInput" />
        </label>
      </div>

      <Alert v-if="error" variant="danger" class="text-xs">{{ error }}</Alert>

      <div v-if="busy === 'upload'" class="space-y-1" role="status" aria-live="polite">
        <div class="h-1.5 overflow-hidden rounded-full bg-muted">
          <div class="h-full rounded-full bg-primary transition-[width]" :style="{ width: `${progress}%` }" />
        </div>
        <p class="text-xs text-fg-muted">{{ progress < 100 ? `Subiendo… ${progress} %` : 'Optimizando la imagen…' }}</p>
      </div>
    </div>

    <template #footer>
      <Button v-if="!picked && hasImage" variant="ghost" class="mr-auto text-danger" :loading="busy === 'remove'" :disabled="!!busy" @click="remove"><Trash2 class="h-4 w-4" /> Quitar imagen</Button>
      <Button v-if="picked" variant="ghost" class="mr-auto" :disabled="!!busy" @click="reset()"><RefreshCw class="h-4 w-4" /> Elegir otra</Button>
      <Button variant="outline" :disabled="!!busy" @click="open = false">Cancelar</Button>
      <Button v-if="picked" :loading="busy === 'upload'" @click="save">Guardar imagen</Button>
    </template>
  </Dialog>
</template>
