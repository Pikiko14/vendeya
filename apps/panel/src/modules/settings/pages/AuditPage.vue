<script setup lang="ts">
import { formatDateTime } from '@vendeya/shared';
import { ChevronDown, History, Search } from 'lucide-vue-next';
import { onMounted, ref, watch } from 'vue';
import PageHeader from '@/components/PageHeader.vue';
import Card from '@/components/ui/Card.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import Input from '@/components/ui/Input.vue';
import Pagination from '@/components/ui/Pagination.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Table from '@/components/ui/Table.vue';
import { notifyError } from '@/lib/notify';
import type { AuditEntry, TeamMember } from '@/lib/types';
import { debounce } from '@/lib/utils';
import { auditApi, teamApi } from '../api';

const ACTION_LABELS: Record<string, string> = {
  'merchant.update': 'Actualizó los datos del negocio',
  'merchant.payment_methods': 'Cambió los métodos de pago',
  'merchant.settings': 'Cambió los ajustes',
  'merchant.payment_gateway': 'Configuró la pasarela de pagos',
  'location.create': 'Creó una sede',
  'location.update': 'Actualizó una sede',
  'location.delete': 'Eliminó una sede',
  'location.schedules': 'Cambió el horario de una sede',
  'zone.create': 'Creó una zona de entrega',
  'zone.update': 'Actualizó una zona de entrega',
  'zone.delete': 'Eliminó una zona de entrega',
  'user.invite': 'Invitó a una persona',
  'user.invite_revoked': 'Canceló una invitación',
  'user.invite_accepted': 'Aceptó una invitación',
  'user.role_change': 'Cambió un rol o sus sedes',
  'user.remove': 'Quitó a alguien del equipo',
  'user.mfa_enabled': 'Activó la verificación en dos pasos',
  'user.mfa_disabled': 'Desactivó la verificación en dos pasos',
};

const page = ref(1);
const pageSize = 20;
const q = ref('');
const loading = ref(true);
const data = ref<{ items: AuditEntry[]; total: number; pages: number }>({ items: [], total: 0, pages: 1 });
const expanded = ref<string | null>(null);
const people = ref<Map<string, string>>(new Map());

async function load() {
  loading.value = true;
  try {
    const r = await auditApi.list({ page: page.value, pageSize, q: q.value.trim() || undefined });
    data.value = r;
  } catch (e) {
    notifyError(e, 'No pudimos cargar la auditoría');
  } finally {
    loading.value = false;
  }
}

onMounted(async () => {
  void load();
  try {
    const team = await teamApi.list();
    people.value = new Map(team.members.map((m: TeamMember) => [m.user.id, m.user.name]));
  } catch {
    /* sin nombres: se muestra el identificador corto */
  }
});

watch(page, load);
const search = debounce(() => {
  if (page.value !== 1) page.value = 1;
  else void load();
}, 350);
watch(q, search);

const who = (id: string | null) => (id ? (people.value.get(id) ?? `Usuario ${id.slice(0, 8)}`) : 'Sistema');
const pretty = (v: unknown) => (v === null || v === undefined ? '—' : JSON.stringify(v, null, 2));
</script>

<template>
  <div>
    <PageHeader title="Auditoría" description="Registro inmutable de acciones sensibles: quién hizo qué, cuándo y desde dónde." />
    <Card :padded="false">
      <div class="border-b border-border p-4">
        <Input v-model="q" type="search" placeholder="Buscar por acción o entidad (ej.: location, user.invite)" aria-label="Buscar en la auditoría" maxlength="100" class="sm:max-w-md">
          <template #leading><Search class="ml-3 h-4 w-4 text-fg-muted" aria-hidden="true" /></template>
        </Input>
      </div>
      <div v-if="loading && !data.items.length" class="space-y-3 p-5"><Skeleton v-for="i in 6" :key="i" class="h-8" /></div>
      <EmptyState v-else-if="!data.items.length" :icon="History" :title="q ? 'Sin resultados' : 'Aún no hay registros'" :description="q ? 'Prueba con otra búsqueda.' : 'Aquí verás los cambios importantes de tu comercio.'" />
      <template v-else>
        <Table caption="Registro de auditoría" :class="loading ? 'opacity-60' : ''">
          <thead>
            <tr>
              <th class="w-8"><span class="sr-only">Detalle</span></th>
              <th>Fecha</th>
              <th>Acción</th>
              <th class="hidden sm:table-cell">Persona</th>
              <th class="hidden md:table-cell">IP</th>
            </tr>
          </thead>
          <tbody>
            <template v-for="a in data.items" :key="a.id">
              <tr class="cursor-pointer" @click="expanded = expanded === a.id ? null : a.id">
                <td>
                  <button type="button" class="rounded p-1 text-fg-muted hover:text-fg" :aria-expanded="expanded === a.id" :aria-label="`Ver detalle de ${a.action}`" @click.stop="expanded = expanded === a.id ? null : a.id">
                    <ChevronDown :class="['h-4 w-4 transition-transform', expanded === a.id && 'rotate-180']" />
                  </button>
                </td>
                <td class="whitespace-nowrap tabular-nums text-fg-muted">{{ formatDateTime(a.createdAt) }}</td>
                <td>
                  <p class="font-medium">{{ ACTION_LABELS[a.action] ?? a.action }}</p>
                  <p class="font-mono text-xs text-fg-muted">{{ a.action }} · {{ a.entity }}</p>
                </td>
                <td class="hidden sm:table-cell">{{ who(a.userId) }}</td>
                <td class="hidden font-mono text-xs text-fg-muted md:table-cell">{{ a.ip ?? '—' }}</td>
              </tr>
              <tr v-if="expanded === a.id" class="hover:bg-transparent">
                <td colspan="5" class="bg-muted/30">
                  <div class="grid gap-3 lg:grid-cols-2">
                    <div>
                      <p class="mb-1 text-xs font-medium text-fg-muted">Antes</p>
                      <pre class="max-h-64 overflow-auto rounded-lg border border-border bg-surface p-3 text-xs text-fg">{{ pretty(a.before) }}</pre>
                    </div>
                    <div>
                      <p class="mb-1 text-xs font-medium text-fg-muted">Después</p>
                      <pre class="max-h-64 overflow-auto rounded-lg border border-border bg-surface p-3 text-xs text-fg">{{ pretty(a.after) }}</pre>
                    </div>
                  </div>
                  <p class="mt-2 text-xs text-fg-muted">Entidad: {{ a.entity }}{{ a.entityId ? ` · ${a.entityId}` : '' }}</p>
                </td>
              </tr>
            </template>
          </tbody>
        </Table>
        <div class="border-t border-border px-4">
          <Pagination v-model="page" :pages="data.pages" :total="data.total" :page-size="pageSize" />
        </div>
      </template>
    </Card>
  </div>
</template>
