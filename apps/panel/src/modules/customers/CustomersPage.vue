<script setup lang="ts">
import { formatCOP, formatDate } from '@vendeya/shared';
import { Download, Megaphone, Plus, Search, Users } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import PageHeader from '@/components/PageHeader.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Dialog from '@/components/ui/Dialog.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Pagination from '@/components/ui/Pagination.vue';
import Select from '@/components/ui/Select.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Table from '@/components/ui/Table.vue';
import { usePaged } from '@/composables/usePaged';
import { downloadFile } from '@/lib/download';
import { notifyError } from '@/lib/notify';
import { useAuthStore } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { customersApi } from './api';

const auth = useAuthStore();
const router = useRouter();
const canEdit = computed(() => auth.hasRole('OWNER', 'ADMIN', 'SELLER', 'CHAT_AGENT'));
const list = usePaged(customersApi.list, { tag: '', marketing: '' }, { errorTitle: 'No pudimos cargar los clientes' });
const tagInput = ref('');

const dialog = ref(false);
const form = ref({ name: '', phone: '', email: '' });
const saving = ref(false);
async function create() {
  if (form.value.name.trim().length < 2 || !/^\+?[0-9 ()-]{7,20}$/.test(form.value.phone.trim())) return toast.error('Escribe nombre y celular válidos');
  saving.value = true;
  try {
    const c = await customersApi.create({ name: form.value.name.trim(), phone: form.value.phone.trim(), ...(form.value.email.trim() ? { email: form.value.email.trim() } : {}) });
    dialog.value = false;
    toast.success('Cliente creado');
    await router.push({ name: 'customer', params: { id: c.id } });
  } catch (e) {
    notifyError(e, 'No se pudo crear el cliente');
  } finally {
    saving.value = false;
  }
}

const exporting = ref(false);
async function exportExcel() {
  exporting.value = true;
  try {
    await downloadFile('/customers/export', 'clientes.xlsx');
  } catch (e) {
    notifyError(e, 'No se pudo exportar');
  } finally {
    exporting.value = false;
  }
}
</script>

<template>
  <div class="page-container">
    <PageHeader title="Clientes" description="Historial de compras, consentimientos (Ley 1581) y listas de precios por cliente.">
      <template #actions>
        <Button v-if="auth.hasRole('OWNER', 'ADMIN')" variant="outline" :loading="exporting" @click="exportExcel"><Download class="h-4 w-4" /> Exportar</Button>
        <Button v-if="canEdit" @click="(form = { name: '', phone: '', email: '' }), (dialog = true)"><Plus class="h-4 w-4" /> Nuevo cliente</Button>
      </template>
    </PageHeader>
    <Card :padded="false">
      <div class="flex flex-col gap-2 border-b border-border p-4 sm:flex-row">
        <Input v-model="list.q.value" type="search" placeholder="Buscar por nombre o celular" aria-label="Buscar clientes" class="sm:max-w-xs">
          <template #leading><Search class="ml-3 h-4 w-4 text-fg-muted" aria-hidden="true" /></template>
        </Input>
        <Input v-model="tagInput" placeholder="Etiqueta (ej.: mayorista)" aria-label="Filtrar por etiqueta" class="sm:w-48" @keydown.enter="list.filters.tag = tagInput.trim().toLowerCase()" @blur="list.filters.tag = tagInput.trim().toLowerCase()" />
        <Select
          v-model="list.filters.marketing"
          :options="[
            { value: '', label: 'Todos' },
            { value: 'true', label: 'Aceptan marketing' },
            { value: 'false', label: 'No aceptan marketing' },
          ]"
          aria-label="Consentimiento de marketing"
          class="sm:w-48"
        />
      </div>
      <div v-if="!list.loaded.value" class="space-y-2 p-4"><Skeleton v-for="i in 6" :key="i" class="h-10" /></div>
      <EmptyState v-else-if="!list.items.value.length" :icon="Users" :title="list.q.value ? 'Sin resultados' : 'Aún no tienes clientes'" description="Se crean solos con cada pedido del catálogo, WhatsApp o chat.">
        <Button v-if="canEdit && !list.q.value" @click="dialog = true"><Plus class="h-4 w-4" /> Agregar cliente</Button>
      </EmptyState>
      <template v-else>
        <Table caption="Clientes" :class="list.loading.value ? 'opacity-60' : ''">
          <thead>
            <tr>
              <th>Cliente</th>
              <th class="hidden md:table-cell">Etiquetas</th>
              <th class="text-right">Pedidos</th>
              <th class="hidden text-right sm:table-cell">Total comprado</th>
              <th class="hidden text-right lg:table-cell">Ticket promedio</th>
              <th class="hidden lg:table-cell">Última compra</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="c in list.items.value" :key="c.id" class="cursor-pointer" @click="$router.push({ name: 'customer', params: { id: c.id } })">
              <td>
                <RouterLink :to="{ name: 'customer', params: { id: c.id } }" class="font-medium text-fg hover:underline" @click.stop>{{ c.name }}</RouterLink>
                <p class="flex items-center gap-1.5 text-xs text-fg-muted">
                  {{ c.phone }}{{ c.neighborhood ? ` · ${c.neighborhood}` : '' }}
                  <Megaphone v-if="c.marketingOptIn" class="h-3 w-3 text-success" aria-label="Acepta marketing" />
                </p>
              </td>
              <td class="hidden md:table-cell"><span class="flex flex-wrap gap-1"><Badge v-for="t in c.tags.slice(0, 3)" :key="t">{{ t }}</Badge></span></td>
              <td class="text-right tabular-nums">{{ c.ordersCount }}</td>
              <td class="hidden text-right tabular-nums sm:table-cell">{{ formatCOP(c.totalSpent) }}</td>
              <td class="hidden text-right tabular-nums text-fg-muted lg:table-cell">{{ formatCOP(c.avgTicket) }}</td>
              <td class="hidden text-fg-muted lg:table-cell">{{ c.lastOrderAt ? formatDate(c.lastOrderAt) : '—' }}</td>
            </tr>
          </tbody>
        </Table>
        <div class="border-t border-border px-4"><Pagination v-model="list.page.value" :pages="list.pages.value" :total="list.total.value" :page-size="list.pageSize" /></div>
      </template>
    </Card>

    <Dialog v-model:open="dialog" title="Nuevo cliente" description="Registramos que el titular autorizó el tratamiento de sus datos para gestionar pedidos." size="sm">
      <form id="cust-form" class="space-y-4" @submit.prevent="create">
        <FormField label="Nombre" for="c-name" required><Input id="c-name" v-model="form.name" maxlength="80" data-autofocus /></FormField>
        <FormField label="Celular" for="c-phone" required><Input id="c-phone" v-model="form.phone" type="tel" inputmode="tel" placeholder="300 123 4567" /></FormField>
        <FormField label="Correo" for="c-email" optional><Input id="c-email" v-model="form.email" type="email" maxlength="160" /></FormField>
      </form>
      <template #footer>
        <Button variant="outline" @click="dialog = false">Cancelar</Button>
        <Button type="submit" form="cust-form" :loading="saving">Crear cliente</Button>
      </template>
    </Dialog>
  </div>
</template>
