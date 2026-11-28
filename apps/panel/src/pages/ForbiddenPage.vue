<script setup lang="ts">
import { ShieldOff } from 'lucide-vue-next';
import Button from '@/components/ui/Button.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
</script>

<template>
  <div class="page-container">
    <EmptyState :icon="ShieldOff" title="No tienes acceso a esta sección" description="Tu rol no permite ver esta página. Si crees que es un error, pide acceso al propietario o administrador del comercio.">
      <Button to="/">Ir al inicio</Button>
    </EmptyState>
  </div>
</template>
