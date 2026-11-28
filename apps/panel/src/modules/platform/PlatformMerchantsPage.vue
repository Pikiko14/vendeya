<script setup lang="ts">
import { formatDate, PLAN_CODES, PLAN_LABELS, type PlanCode } from '@vendeya/shared';
import { Ban, Building2, Gem, MoreHorizontal, PlayCircle, Search } from 'lucide-vue-next';
import { ref } from 'vue';
import PageHeader from '@/components/PageHeader.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Dialog from '@/components/ui/Dialog.vue';
import DropdownItem from '@/components/ui/DropdownItem.vue';
import DropdownMenu from '@/components/ui/DropdownMenu.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Pagination from '@/components/ui/Pagination.vue';
import Select from '@/components/ui/Select.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Table from '@/components/ui/Table.vue';
import Textarea from '@/components/ui/Textarea.vue';
import { usePaged } from '@/composables/usePaged';
import { notifyError } from '@/lib/notify';
import { BUSINESS_TYPE_LABELS } from '@/lib/validation';
import { toast } from '@/stores/toast';
import { platformApi, type PlatformMerchant } from './api';

const list = usePaged(platformApi.merchants, {}, { errorTitle: 'No pudimos cargar los comercios' });

const statusFor = ref<PlatformMerchant | null>(null);
const reason = ref('');
async function saveStatus() {
  const m = statusFor.value!;
  const next = m.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
  if (next === 'SUSPENDED' && reason.value.trim().length < 3) return toast.error('Escribe el motivo de la suspensión (mínimo 3 caracteres)');
  try {
    await platformApi.setStatus(m.id, next, reason.value.trim() || undefined);
    toast.success(next === 'SUSPENDED' ? 'Comercio suspendido' : 'Comercio reactivado');
    statusFor.value = null;
    await list.load();
  } catch (e) {
    notifyError(e);
  }
}

const planFor = ref<PlatformMerchant | null>(null);
const plan = ref<{ code: PlanCode; months: number | null }>({ code: 'PRO', months: 1 });
function openPlan(m: PlatformMerchant) {
  planFor.value = m;
  plan.value = { code: m.subscription?.plan.code ?? 'FREE', months: 1 };
}
async function savePlan() {
  const months = Number(plan.value.months);
  if (!(months >= 1 && months <= 36)) return toast.error('Meses: entre 1 y 36');
  try {
    await platformApi.setPlan(planFor.value!.id, plan.value.code, months);
    toast.success('Plan asignado');
    planFor.value = null;
    await list.load();
  } catch (e) {
    notifyError(e);
  }
}
</script>

<template>
  <div>
    <PageHeader title="Comercios" description="Busca, suspende o reactiva comercios y asigna planes manualmente (cortesías, migraciones). Todo queda auditado." />
    <Card :padded="false">
      <div class="border-b border-border p-4">
        <Input v-model="list.q.value" type="search" placeholder="Buscar por nombre o dirección (slug)" aria-label="Buscar comercios" class="sm:max-w-sm">
          <template #leading><Search class="ml-3 h-4 w-4 text-fg-muted" aria-hidden="true" /></template>
        </Input>
      </div>
      <div v-if="!list.loaded.value" class="space-y-2 p-4"><Skeleton v-for="i in 5" :key="i" class="h-10" /></div>
      <EmptyState v-else-if="!list.items.value.length" :icon="Building2" title="Sin resultados" />
      <template v-else>
        <Table caption="Comercios">
          <thead><tr><th>Comercio</th><th class="hidden md:table-cell">Tipo</th><th>Plan</th><th class="hidden lg:table-cell">Vigencia</th><th>Estado</th><th><span class="sr-only">Acciones</span></th></tr></thead>
          <tbody>
            <tr v-for="m in list.items.value" :key="m.id">
              <td><p class="font-medium">{{ m.name }}</p><p class="text-xs text-fg-muted">/t/{{ m.slug }}{{ m.city ? ` · ${m.city}` : '' }} · desde {{ formatDate(m.createdAt) }}</p></td>
              <td class="hidden text-fg-muted md:table-cell">{{ BUSINESS_TYPE_LABELS[m.businessType] ?? m.businessType }}</td>
              <td><Badge variant="primary">{{ m.subscription?.plan.name ?? '—' }}</Badge><span v-if="m.subscription?.billingCycle === 'YEARLY'" class="ml-1 text-xs text-fg-muted">anual</span></td>
              <td class="hidden text-fg-muted lg:table-cell">{{ m.subscription ? formatDate(m.subscription.currentPeriodEnd) : '—' }}</td>
              <td><Badge :variant="m.status === 'ACTIVE' ? 'success' : 'danger'" dot>{{ m.status === 'ACTIVE' ? 'Activo' : 'Suspendido' }}</Badge></td>
              <td class="text-right">
                <DropdownMenu label="Acciones del comercio">
                  <template #trigger><Button variant="ghost" size="icon-sm" :aria-label="`Acciones de ${m.name}`"><MoreHorizontal class="h-4 w-4" /></Button></template>
                  <DropdownItem :icon="Gem" @select="openPlan(m)">Asignar plan</DropdownItem>
                  <DropdownItem v-if="m.status === 'ACTIVE'" :icon="Ban" danger @select="(statusFor = m), (reason = '')">Suspender</DropdownItem>
                  <DropdownItem v-else :icon="PlayCircle" @select="(statusFor = m), (reason = '')">Reactivar</DropdownItem>
                </DropdownMenu>
              </td>
            </tr>
          </tbody>
        </Table>
        <div class="border-t border-border px-4"><Pagination v-model="list.page.value" :pages="list.pages.value" :total="list.total.value" :page-size="list.pageSize" /></div>
      </template>
    </Card>

    <Dialog :open="!!statusFor" :title="statusFor?.status === 'ACTIVE' ? `Suspender ${statusFor?.name}` : `Reactivar ${statusFor?.name}`" size="sm" @update:open="!$event && (statusFor = null)">
      <p class="mb-3 text-sm text-fg-muted">{{ statusFor?.status === 'ACTIVE' ? 'El equipo del comercio perderá el acceso al panel y la tienda dejará de estar disponible.' : 'El comercio recupera el acceso de inmediato.' }}</p>
      <FormField label="Motivo" for="st-reason" :optional="statusFor?.status !== 'ACTIVE'"><Textarea id="st-reason" v-model="reason" :rows="2" maxlength="200" data-autofocus /></FormField>
      <template #footer>
        <Button variant="outline" @click="statusFor = null">Cancelar</Button>
        <Button :variant="statusFor?.status === 'ACTIVE' ? 'danger' : 'primary'" @click="saveStatus">{{ statusFor?.status === 'ACTIVE' ? 'Suspender' : 'Reactivar' }}</Button>
      </template>
    </Dialog>

    <Dialog :open="!!planFor" :title="`Asignar plan a ${planFor?.name ?? ''}`" size="sm" @update:open="!$event && (planFor = null)">
      <div class="space-y-4">
        <FormField label="Plan" for="pl-code"><Select id="pl-code" v-model="plan.code" :options="PLAN_CODES.map((c) => ({ value: c, label: PLAN_LABELS[c] }))" /></FormField>
        <FormField label="Duración" for="pl-months" hint="Desde hoy."><Input id="pl-months" v-model="plan.months" type="number" min="1" max="36" suffix="meses" class="w-36" /></FormField>
      </div>
      <template #footer>
        <Button variant="outline" @click="planFor = null">Cancelar</Button>
        <Button @click="savePlan">Asignar</Button>
      </template>
    </Dialog>
  </div>
</template>
