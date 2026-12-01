<script setup lang="ts">
import { ImagePlus } from 'lucide-vue-next';
import { ref } from 'vue';
import { notifyError } from '@/lib/notify';
import { toast } from '@/stores/toast';
import { storeApi } from './api';

/**
 * Subida de una imagen de la tienda (mismo flujo seguro: `POST /store/media`, re-codificada y sin
 * metadatos). Emite la clave, la URL firmada (solo vista previa) y las dimensiones originales.
 */
const props = defineProps<{ url?: string | null; hasKey?: boolean; label: string; compact?: boolean; dataField?: string; removable?: boolean }>();
const emit = defineEmits<{ uploaded: [m: { key: string; url: string; width: number; height: number }]; remove: [] }>();
const uploading = ref(false);

function measure(file: File): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    if (typeof URL.createObjectURL !== 'function') return resolve({ width: 0, height: 0 });
    const src = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
      URL.revokeObjectURL(src);
    };
    img.onerror = () => {
      resolve({ width: 0, height: 0 });
      URL.revokeObjectURL(src);
    };
    img.src = src;
  });
}

async function onFile(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  if (file.size > 5 * 1024 * 1024) return toast.error('La imagen supera 5 MB');
  uploading.value = true;
  try {
    const [r, size] = await Promise.all([storeApi.media(file), measure(file)]);
    emit('uploaded', { key: r.key, url: r.url, ...size });
  } catch (err) {
    notifyError(err, 'No se pudo subir la imagen');
  } finally {
    uploading.value = false;
  }
}
defineExpose({ uploading });
</script>

<template>
  <div class="flex items-center gap-3" :data-field="dataField">
    <img v-if="props.url" :src="props.url" :alt="label" :class="compact ? 'h-10 w-16 rounded-md object-cover' : 'h-14 w-24 rounded-lg object-cover'" />
    <label class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-sm hover:bg-muted focus-within:ring-2 focus-within:ring-ring">
      <ImagePlus class="h-4 w-4" aria-hidden="true" />{{ uploading ? 'Subiendo…' : props.url || hasKey ? 'Cambiar' : 'Subir imagen' }}
      <input type="file" accept="image/jpeg,image/png,image/webp" class="sr-only" :aria-label="label" :disabled="uploading" @change="onFile" />
    </label>
    <button v-if="removable && (hasKey || props.url)" type="button" class="text-sm text-danger hover:underline" @click="emit('remove')">Quitar</button>
  </div>
</template>
