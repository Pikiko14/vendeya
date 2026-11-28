<script setup lang="ts">
import { Compass } from 'lucide-vue-next';
import Button from '@/components/ui/Button.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
</script>

<template>
  <div class="flex min-h-dvh items-center justify-center bg-bg p-6">
    <EmptyState :icon="Compass" title="No encontramos esta página" description="Puede que el enlace esté mal escrito o que la página ya no exista.">
      <Button to="/">Volver al inicio</Button>
    </EmptyState>
  </div>
</template>
