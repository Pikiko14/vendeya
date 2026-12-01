<script setup lang="ts">
import { ChevronRight, Map as MapIcon, ShieldAlert, ShoppingCart, Warehouse } from 'lucide-vue-next';
import { ROLE_LABELS } from '@vendeya/shared';
import { onMounted } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import { useAuthStore } from '@/stores/auth';

const auth = useAuthStore();
const router = useRouter();

// SELLER → ruta; WAREHOUSE → bodega; OWNER/ADMIN eligen; otros roles no tienen acceso.
onMounted(() => {
  if (auth.role === 'SELLER') void router.replace('/ruta');
  else if (auth.role === 'WAREHOUSE') void router.replace('/bodega');
  else if (auth.role === 'CASHIER') void router.replace('/pos');
});
</script>

<template>
  <div class="page">
    <template v-if="auth.role === 'OWNER' || auth.role === 'ADMIN'">
      <h1 class="mb-1 text-2xl font-bold">Hola, {{ auth.userName.split(' ')[0] }}</h1>
      <p class="mb-6 text-fg-muted">¿Qué vas a hacer hoy?</p>
      <div class="space-y-3">
        <RouterLink to="/ruta" class="card flex items-center gap-4 p-5 active:scale-[0.99]">
          <div class="flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10 text-primary"><MapIcon class="h-6 w-6" /></div>
          <div class="flex-1">
            <p class="text-lg font-semibold">Vendedor en ruta</p>
            <p class="text-sm text-fg-muted">Clientes del día y preventa</p>
          </div>
          <ChevronRight class="h-5 w-5 text-fg-muted" />
        </RouterLink>
        <RouterLink to="/bodega" class="card flex items-center gap-4 p-5 active:scale-[0.99]">
          <div class="flex h-12 w-12 items-center justify-center rounded-xl bg-accent/15 text-accent"><Warehouse class="h-6 w-6" /></div>
          <div class="flex-1">
            <p class="text-lg font-semibold">Bodega</p>
            <p class="text-sm text-fg-muted">Escanear, conteos, traslados y alertas</p>
          </div>
          <ChevronRight class="h-5 w-5 text-fg-muted" />
        </RouterLink>
        <RouterLink to="/pos" class="card flex items-center gap-4 p-5 active:scale-[0.99]">
          <div class="flex h-12 w-12 items-center justify-center rounded-xl bg-success/15 text-success"><ShoppingCart class="h-6 w-6" /></div>
          <div class="flex-1">
            <p class="text-lg font-semibold">Punto de venta</p>
            <p class="text-sm text-fg-muted">{{ auth.can('pos') ? 'Caja, cobro y tirilla, también sin conexión' : 'Disponible en el plan Pro' }}</p>
          </div>
          <ChevronRight class="h-5 w-5 text-fg-muted" />
        </RouterLink>
      </div>
    </template>
    <div v-else-if="!auth.hasOpsAccess" class="flex flex-col items-center py-16 text-center">
      <ShieldAlert class="mb-4 h-12 w-12 text-warning" />
      <h1 class="text-xl font-bold">Esta app es para vendedores, bodegueros y cajeros</h1>
      <p class="mt-2 max-w-xs text-fg-muted">
        Tu rol es <strong>{{ auth.role ? ROLE_LABELS[auth.role] : 'sin asignar' }}</strong>. Usa el panel de VendeYa o pide al administrador que te asigne el rol de vendedor, bodeguero o cajero.
      </p>
      <RouterLink to="/ajustes" class="btn-secondary mt-6">Ir a ajustes</RouterLink>
    </div>
  </div>
</template>
