<script setup lang="ts">
import { ArrowLeft, ArrowRight } from 'lucide-vue-next';
import Button from '@/components/ui/Button.vue';

defineProps<{ title: string; description?: string; saving?: boolean; showBack?: boolean; nextLabel?: string; skipLabel?: string }>();
const emit = defineEmits<{ submit: []; back: []; skip: [] }>();
</script>

<template>
  <form class="rounded-2xl border border-border bg-surface shadow-card" novalidate @submit.prevent="emit('submit')">
    <div class="border-b border-border p-6">
      <h1 class="text-xl font-semibold tracking-tight text-fg">{{ title }}</h1>
      <p v-if="description" class="mt-1 text-sm text-fg-muted">{{ description }}</p>
    </div>
    <div class="p-6">
      <slot />
    </div>
    <div class="flex flex-col-reverse gap-2 border-t border-border bg-muted/30 px-6 py-4 sm:flex-row sm:items-center">
      <Button v-if="showBack" variant="ghost" :disabled="saving" @click="emit('back')"><ArrowLeft class="h-4 w-4" /> Atrás</Button>
      <div class="flex-1" />
      <Button v-if="skipLabel" variant="outline" :disabled="saving" @click="emit('skip')">{{ skipLabel }}</Button>
      <Button type="submit" :loading="saving">{{ nextLabel ?? 'Continuar' }} <ArrowRight v-if="!saving" class="h-4 w-4" /></Button>
    </div>
  </form>
</template>
