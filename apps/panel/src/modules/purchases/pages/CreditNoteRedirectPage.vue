<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import Alert from '@/components/ui/Alert.vue';
import Spinner from '@/components/ui/Spinner.vue';
import { friendlyError, purchasesApi } from '../api';

/** `/compras/notas-credito/:id` (enlace del API de Impuestos): abre la compra a la que pertenece la nota crédito. */
const route = useRoute();
const router = useRouter();
const error = ref<string | null>(null);

onMounted(async () => {
  try {
    const n = await purchasesApi.creditNote(String(route.params.id));
    if (n.invoiceId) await router.replace({ name: 'purchase-invoice', params: { id: n.invoiceId } });
    else await router.replace({ name: 'purchase-invoices' });
  } catch (e) {
    error.value = friendlyError(e, 'No encontramos esa nota crédito');
  }
});
</script>

<template>
  <Alert v-if="error" variant="warning" title="No pudimos abrir la nota crédito">
    {{ error }}
    <RouterLink :to="{ name: 'purchase-invoices' }" class="ml-1 font-medium text-primary hover:underline">Ver compras</RouterLink>
  </Alert>
  <div v-else class="flex items-center gap-2 p-6 text-sm text-fg-muted" role="status"><Spinner /> Abriendo la nota crédito…</div>
</template>
