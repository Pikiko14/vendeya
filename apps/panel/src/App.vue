<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue';
import Toaster from '@/components/ui/Toaster.vue';
import AppLayout from '@/layouts/AppLayout.vue';
import AuthLayout from '@/layouts/AuthLayout.vue';
import BareLayout from '@/layouts/BareLayout.vue';
import { useAuthStore } from '@/stores/auth';

const route = useRoute();
const auth = useAuthStore();

const layout = computed(() => {
  const l = route.meta.layout ?? (route.meta.public ? 'auth' : 'app');
  return l === 'auth' ? AuthLayout : l === 'bare' ? BareLayout : AppLayout;
});
</script>

<template>
  <div v-if="!auth.booted" class="flex min-h-dvh items-center justify-center bg-bg" role="status" aria-label="Cargando VendeYa">
    <svg viewBox="0 0 32 32" class="h-10 w-10 animate-pulse" aria-hidden="true">
      <rect width="32" height="32" rx="8" class="fill-primary" />
      <path d="M9 10l7 13 7-13" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  </div>
  <component :is="layout" v-else>
    <RouterView />
  </component>
  <Toaster />
  <ConfirmDialog />
</template>
