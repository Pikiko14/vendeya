<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { chatApi } from './api';

/** Video que envió el cliente (URL firmada de corta duración). */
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
  <video v-if="url && !failed" :src="url" controls preload="metadata" playsinline class="mt-1 max-h-72 w-auto max-w-full rounded-lg border border-border bg-black" @error="failed = true" />
  <p v-else-if="failed" class="mt-1 text-xs text-fg-muted">No se pudo cargar el video</p>
  <div v-else class="mt-1 h-40 w-56 animate-pulse rounded-lg bg-muted" aria-label="Cargando video" />
</template>
