<script setup lang="ts">
import { Pencil, Plus, Search, Users } from 'lucide-vue-next';
import { ref } from 'vue';
import PageHeader from '@/components/PageHeader.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import Input from '@/components/ui/Input.vue';
import Pagination from '@/components/ui/Pagination.vue';
import Select from '@/components/ui/Select.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Table from '@/components/ui/Table.vue';
import { usePaged } from '@/composables/usePaged';
import { accountingApi, docLabel, type ThirdParty } from '../api';
import HelpTip from '../components/HelpTip.vue';
import ThirdPartyDialog from '../components/ThirdPartyDialog.vue';
import { THIRD_PARTY_ROLES } from '../labels';
import { useAccountingStore } from '../store';

const store = useAccountingStore();
const list = usePaged(accountingApi.thirdParties, { role: '' }, { errorTitle: 'No pudimos cargar los terceros' });
const roleOptions = [{ value: '', label: 'Todos los roles' }, ...Object.entries(THIRD_PARTY_ROLES).map(([value, label]) => ({ value, label }))];
const dialog = ref(false);
const editing = ref<ThirdParty | null>(null);

function openNew() {
  editing.value = null;
  dialog.value = true;
}
function openEdit(t: ThirdParty) {
  editing.value = t;
  dialog.value = true;
}
</script>

<template>
  <div>
    <PageHeader title="Terceros" description="Las personas y empresas con las que haces negocios: clientes, proveedores y empleados. Los clientes con documento se crean solos.">
      <template v-if="store.canManage" #actions><Button @click="openNew"><Plus class="h-4 w-4" /> Nuevo tercero</Button></template>
    </PageHeader>

    <Card :padded="false">
      <div class="grid gap-2 border-b border-border p-4 sm:grid-cols-[minmax(0,1fr)_14rem_auto] sm:items-center">
        <Input v-model="list.q.value" type="search" placeholder="Documento o nombre" aria-label="Buscar terceros">
          <template #leading><Search class="ml-3 h-4 w-4 text-fg-muted" aria-hidden="true" /></template>
        </Input>
        <Select v-model="list.filters.role" :options="roleOptions" aria-label="Rol" />
        <HelpTip topic="thirdParty" align="end" />
      </div>

      <div v-if="!list.loaded.value" class="space-y-2 p-4"><Skeleton v-for="i in 6" :key="i" class="h-12" /></div>
      <EmptyState
        v-else-if="!list.items.value.length"
        :icon="Users"
        :title="list.q.value || list.filters.role ? 'Sin resultados' : 'Aún no hay terceros'"
        :description="list.q.value ? 'Busca por el número de documento sin puntos ni DV, o por parte del nombre.' : 'Se crean solos con los clientes que tienen documento. También puedes agregar proveedores y empleados.'"
      >
        <Button v-if="store.canManage" variant="outline" @click="openNew"><Plus class="h-4 w-4" /> Nuevo tercero</Button>
      </EmptyState>
      <template v-else>
        <Table caption="Terceros" :class="['hidden md:block', list.loading.value && 'opacity-60']">
          <thead>
            <tr>
              <th>Nombre</th>
              <th>Documento</th>
              <th>Roles</th>
              <th class="hidden lg:table-cell">Contacto</th>
              <th v-if="store.canManage"><span class="sr-only">Acciones</span></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="t in list.items.value" :key="t.id">
              <td class="font-medium">{{ t.name }} <Badge v-if="t.active === false" variant="warning" class="ml-1">Inactivo</Badge></td>
              <td class="whitespace-nowrap tabular-nums">{{ docLabel(t) }}</td>
              <td><span class="flex flex-wrap gap-1"><Badge v-for="r in t.roles" :key="r" variant="outline">{{ THIRD_PARTY_ROLES[r] ?? r }}</Badge></span></td>
              <td class="hidden text-fg-muted lg:table-cell">{{ [t.email, t.phone].filter(Boolean).join(' · ') || '—' }}</td>
              <td v-if="store.canManage" class="text-right"><Button variant="ghost" size="icon-sm" :aria-label="`Editar ${t.name}`" @click="openEdit(t)"><Pencil class="h-4 w-4" /></Button></td>
            </tr>
          </tbody>
        </Table>
        <ul class="divide-y divide-border md:hidden">
          <li v-for="t in list.items.value" :key="t.id" class="flex items-start gap-3 p-4">
            <div class="min-w-0 flex-1">
              <p class="font-medium text-fg">{{ t.name }}</p>
              <p class="text-xs text-fg-muted">{{ docLabel(t) }} · {{ t.roles.map((r) => THIRD_PARTY_ROLES[r] ?? r).join(', ') }}</p>
            </div>
            <Button v-if="store.canManage" variant="ghost" size="icon-sm" :aria-label="`Editar ${t.name}`" @click="openEdit(t)"><Pencil class="h-4 w-4" /></Button>
          </li>
        </ul>
        <div class="border-t border-border px-4"><Pagination v-model="list.page.value" :pages="list.pages.value" :total="list.total.value" :page-size="list.pageSize" /></div>
      </template>
    </Card>

    <ThirdPartyDialog v-model:open="dialog" :third-party="editing" @saved="list.load()" />
  </div>
</template>
