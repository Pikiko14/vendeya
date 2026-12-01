<script setup lang="ts">
import { ImageOff } from 'lucide-vue-next';
import { onMounted, ref } from 'vue';
import { chatApi } from './api';

/**
 * Miniatura de una imagen recibida por el chat (p. ej. un comprobante). La URL es firmada y dura
 * 5 minutos; al hacer clic se abre a tamaño completo en otra pestaña.
 */
const props = defineProps<{ conversationId: string; messageId: string }>();
const url = ref<string | null>(null);
const failed = ref(false);

onMounted(async () => {
  try {
    url.value = (await chatApi.attachment(props.conversationId, props.messageId)).url;
  } catch {
    failed.value = true;
  }
});
</script>

<template>
  <a v-if="url && !failed" :href="url" target="_blank" rel="noopener noreferrer" class="mt-1 block">
    <img :src="url" alt="Imagen enviada por el cliente" loading="lazy" class="max-h-72 w-auto max-w-full rounded-lg border border-border object-contain" @error="failed = true" />
  </a>
  <div v-else-if="failed" class="mt-1 inline-flex items-center gap-1 text-xs text-fg-muted"><ImageOff class="h-3.5 w-3.5" aria-hidden="true" /> No se pudo cargar la imagen</div>
  <div v-else class="mt-1 h-40 w-56 animate-pulse rounded-lg bg-muted" aria-label="Cargando imagen" />
</template>
