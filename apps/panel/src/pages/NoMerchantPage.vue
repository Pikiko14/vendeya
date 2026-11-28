<script setup lang="ts">
import { Building2, LogOut } from 'lucide-vue-next';
import { useRouter } from 'vue-router';
import Logo from '@/components/Logo.vue';
import Button from '@/components/ui/Button.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import { useAuthStore } from '@/stores/auth';

const auth = useAuthStore();
const router = useRouter();

async function logout() {
  await auth.logout();
  await router.replace({ name: 'login' });
}
</script>

<template>
  <div class="flex min-h-dvh flex-col bg-bg">
    <header class="flex items-center justify-between px-6 py-5"><Logo /></header>
    <div class="flex flex-1 items-center justify-center p-6">
      <EmptyState
        :icon="Building2"
        :title="auth.user?.isPlatformAdmin ? 'Tu cuenta es de administración de plataforma' : 'Aún no perteneces a ningún comercio'"
        :description="
          auth.user?.isPlatformAdmin
            ? 'Esta cuenta no está asociada a un comercio. El panel de plataforma estará disponible en este mismo panel en una próxima versión.'
            : 'Pide al propietario de un comercio que te invite por correo, o crea tu propia tienda con otra cuenta.'
        "
      >
        <Button variant="outline" @click="logout"><LogOut class="h-4 w-4" /> Cerrar sesión</Button>
      </EmptyState>
    </div>
  </div>
</template>
