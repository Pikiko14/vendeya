<script setup lang="ts">
import { ArrowLeft } from 'lucide-vue-next';
import { useRouter } from 'vue-router';

const props = defineProps<{ title: string; subtitle?: string; back?: string | boolean }>();
const router = useRouter();

function goBack() {
  if (typeof props.back === 'string') void router.push(props.back);
  else if (window.history.length > 1) router.back();
  else void router.push('/');
}
</script>

<template>
  <div class="mb-4 flex items-center gap-2">
    <button v-if="back" class="-ml-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl hover:bg-muted" aria-label="Volver" @click="goBack">
      <ArrowLeft class="h-5 w-5" />
    </button>
    <div class="min-w-0 flex-1">
      <h1 class="truncate text-xl font-bold">{{ title }}</h1>
      <p v-if="subtitle" class="truncate text-sm text-fg-muted">{{ subtitle }}</p>
    </div>
    <slot name="actions" />
  </div>
</template>
