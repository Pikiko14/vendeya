<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { chatApi } from './api';

/** Reproductor de una nota de voz o audio del chat (URL firmada de corta duración). */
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
  <audio v-if="url && !failed" :src="url" controls preload="metadata" class="mt-1 h-10 w-64 max-w-full" @error="failed = true" />
  <p v-else-if="failed" class="mt-1 text-xs text-fg-muted">No se pudo cargar el audio</p>
  <div v-else class="mt-1 h-10 w-64 animate-pulse rounded-full bg-muted" aria-label="Cargando audio" />
</template>
