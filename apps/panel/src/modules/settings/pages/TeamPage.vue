<script setup lang="ts">
import { formatDate, formatDateTime, ROLE_LABELS, ROLES, type Role } from '@vendeya/shared';
import { toTypedSchema } from '@vee-validate/zod';
import { Lock, Mail, MoreHorizontal, ShieldCheck, Trash2, UserCog, UserPlus, Users, X } from 'lucide-vue-next';
import { useForm } from 'vee-validate';
import { computed, onMounted, ref } from 'vue';
import { z } from 'zod';
import PageHeader from '@/components/PageHeader.vue';
import Alert from '@/components/ui/Alert.vue';
import Avatar from '@/components/ui/Avatar.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Checkbox from '@/components/ui/Checkbox.vue';
import Dialog from '@/components/ui/Dialog.vue';
import DropdownItem from '@/components/ui/DropdownItem.vue';
import DropdownMenu from '@/components/ui/DropdownMenu.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import Sheet from '@/components/ui/Sheet.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Switch from '@/components/ui/Switch.vue';
import Table from '@/components/ui/Table.vue';
import { confirm } from '@/composables/useConfirm';
import { notifyError } from '@/lib/notify';
import type { Invitation, Location, TeamMember } from '@/lib/types';
import { emailSchema } from '@/lib/validation';
import { useAuthStore } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { useUiStore } from '@/stores/ui';
import { locationsApi, teamApi } from '../api';
import { locationHint, locationScopeError, ROLE_DESCRIPTIONS } from '../team';

const auth = useAuthStore();
const ui = useUiStore();
const loading = ref(true);
const members = ref<TeamMember[]>([]);
const invitations = ref<Invitation[]>([]);
const locations = ref<Location[]>([]);

const roleOptions = computed(() =>
  ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r], disabled: (r === 'OWNER' || r === 'ADMIN') && !auth.hasRole('OWNER') })),
);
const maxUsers = computed(() => auth.plan?.maxUsers ?? null);
const used = computed(() => members.value.length + invitations.value.length);
const atLimit = computed(() => maxUsers.value !== null && used.value >= maxUsers.value);
const locationName = (id: string) => locations.value.find((l) => l.id === id)?.name ?? 'Sede eliminada';
const scopeLabel = (allLocations: boolean, ids: string[], role: Role) =>
  allLocations || role === 'OWNER' || role === 'ADMIN' ? 'Todas las sedes' : ids.length ? ids.map(locationName).join(', ') : 'Sin sedes asignadas';

async function load() {
  try {
    const [team, locs] = await Promise.all([teamApi.list(), locationsApi.list()]);
    members.value = team.members;
    invitations.value = team.invitations;
    locations.value = locs;
  } catch (e) {
    notifyError(e, 'No pudimos cargar el equipo');
  } finally {
    loading.value = false;
  }
}
onMounted(load);

// ── Invitar ──
const inviteOpen = ref(false);
const inv = useForm({
  validationSchema: toTypedSchema(z.object({ email: emailSchema, role: z.enum(ROLES), allLocations: z.boolean(), locationIds: z.array(z.string()) })),
});
const [invEmail, invEmailAttrs] = inv.defineField('email', { validateOnModelUpdate: false });
const [invRole] = inv.defineField('role');
const [invAll] = inv.defineField('allLocations');
const [invLocs] = inv.defineField('locationIds');

function openInvite() {
  if (atLimit.value) {
    ui.showUpgrade({ resource: 'users', message: `Tu plan ${auth.plan?.name ?? ''} permite hasta ${maxUsers.value} usuario(s), incluidas las invitaciones pendientes.` });
    return;
  }
  inv.resetForm({ values: { email: '', role: 'SELLER', allLocations: true, locationIds: [] } });
  inviteOpen.value = true;
}

const sendInvite = inv.handleSubmit(async (v) => {
  const locationIds = v.allLocations ? locations.value.map((l) => l.id) : v.locationIds;
  const scopeError = locationScopeError(v.role, locationIds);
  if (scopeError) {
    inv.setFieldError('locationIds', scopeError);
    return;
  }
  try {
    await teamApi.invite({ email: v.email, role: v.role, locationIds });
    toast.success('Invitación enviada', `Enviamos un correo a ${v.email}. Vence en 7 días.`);
    inviteOpen.value = false;
    await load();
  } catch (e) {
    notifyError(e, 'No se pudo enviar la invitación');
  }
});

async function revoke(i: Invitation) {
  if (!(await confirm({ title: `¿Cancelar la invitación a ${i.email}?`, description: 'El enlace enviado dejará de funcionar.', confirmLabel: 'Cancelar invitación', cancelLabel: 'Volver', danger: true }))) return;
  try {
    await teamApi.revokeInvitation(i.id);
    invitations.value = invitations.value.filter((x) => x.id !== i.id);
    toast.success('Invitación cancelada');
  } catch (e) {
    notifyError(e);
  }
}

// ── Editar acceso ──
const editing = ref<TeamMember | null>(null);
const edit = ref<{ role: Role; allLocations: boolean; locationIds: string[] }>({ role: 'SELLER', allLocations: false, locationIds: [] });
const savingEdit = ref(false);

function openEdit(m: TeamMember) {
  editing.value = m;
  edit.value = { role: m.role, allLocations: m.allLocations, locationIds: [...m.locationIds] };
}

function toggleLoc(list: string[], id: string, on: boolean) {
  return on ? [...new Set([...list, id])] : list.filter((x) => x !== id);
}

async function saveEdit() {
  if (!editing.value) return;
  const scopeError = locationScopeError(edit.value.role, edit.value.allLocations ? locations.value.map((l) => l.id) : edit.value.locationIds);
  if (scopeError) {
    toast.error(scopeError);
    return;
  }
  savingEdit.value = true;
  try {
    await teamApi.update(editing.value.id, { ...edit.value, role: edit.value.role === editing.value.role ? undefined : edit.value.role });
    toast.success('Acceso actualizado');
    editing.value = null;
    await load();
  } catch (e) {
    notifyError(e, 'No se pudo actualizar el acceso');
  } finally {
    savingEdit.value = false;
  }
}

async function removeMember(m: TeamMember) {
  if (
    !(await confirm({
      title: `¿Quitar a ${m.user.name} del equipo?`,
      description: 'Perderá el acceso a este comercio de inmediato y se cerrarán sus sesiones.',
      confirmLabel: 'Quitar del equipo',
      danger: true,
    }))
  )
    return;
  try {
    await teamApi.remove(m.id);
    members.value = members.value.filter((x) => x.id !== m.id);
    toast.success(`${m.user.name} ya no hace parte del equipo`);
  } catch (e) {
    notifyError(e);
  }
}

const editOpen = computed({ get: () => !!editing.value, set: (v: boolean) => !v && (editing.value = null) });
</script>

<template>
  <div class="space-y-6">
    <PageHeader title="Equipo" description="Invita a tu equipo y define qué puede hacer cada persona y en qué sedes.">
      <template #actions>
        <span v-if="maxUsers !== null" class="text-sm tabular-nums text-fg-muted">{{ used }} de {{ maxUsers }} usuarios</span>
        <Button @click="openInvite">
          <Lock v-if="atLimit" class="h-4 w-4" aria-hidden="true" />
          <UserPlus v-else class="h-4 w-4" aria-hidden="true" />
          Invitar
        </Button>
      </template>
    </PageHeader>

    <Alert v-if="!auth.emailVerified" variant="warning">Para invitar personas primero debes verificar tu correo.</Alert>

    <Card v-if="loading"><Skeleton :lines="4" /></Card>
    <template v-else>
      <Card title="Miembros" :padded="false">
        <Table caption="Miembros del equipo" class="mt-4 hidden xl:block">
          <thead>
            <tr>
              <th>Persona</th>
              <th>Rol</th>
              <th>Sedes</th>
              <th>Seguridad</th>
              <th>Último ingreso</th>
              <th><span class="sr-only">Acciones</span></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="m in members" :key="m.id">
              <td>
                <div class="flex items-center gap-3">
                  <Avatar :name="m.user.name" />
                  <div class="min-w-0">
                    <p class="truncate font-medium">{{ m.user.name }} <span v-if="m.user.id === auth.user?.id" class="text-xs font-normal text-fg-muted">(tú)</span></p>
                    <p class="truncate text-xs text-fg-muted">{{ m.user.email }}</p>
                  </div>
                </div>
              </td>
              <td><Badge :variant="m.role === 'OWNER' ? 'primary' : 'default'">{{ ROLE_LABELS[m.role] }}</Badge></td>
              <td class="max-w-[14rem] truncate text-fg-muted">{{ scopeLabel(m.allLocations, m.locationIds, m.role) }}</td>
              <td>
                <Badge v-if="m.user.mfaEnabled" variant="success"><ShieldCheck class="h-3 w-3" aria-hidden="true" /> 2 pasos</Badge>
                <span v-else class="text-xs text-fg-muted">Sin 2 pasos</span>
              </td>
              <td class="whitespace-nowrap text-fg-muted">{{ m.user.lastLoginAt ? formatDateTime(m.user.lastLoginAt) : 'Nunca' }}</td>
              <td class="text-right">
                <DropdownMenu v-if="m.user.id !== auth.user?.id" label="Acciones del miembro">
                  <template #trigger><Button variant="ghost" size="icon-sm" :aria-label="`Acciones de ${m.user.name}`"><MoreHorizontal class="h-4 w-4" /></Button></template>
                  <DropdownItem :icon="UserCog" @select="openEdit(m)">Editar rol y sedes</DropdownItem>
                  <DropdownItem :icon="Trash2" danger @select="removeMember(m)">Quitar del equipo</DropdownItem>
                </DropdownMenu>
              </td>
            </tr>
          </tbody>
        </Table>
        <ul class="mt-4 divide-y divide-border border-t border-border xl:hidden">
          <li v-for="m in members" :key="m.id" class="flex items-center gap-3 px-4 py-3">
            <Avatar :name="m.user.name" />
            <div class="min-w-0 flex-1">
              <p class="truncate text-sm font-medium text-fg">{{ m.user.name }}</p>
              <p class="truncate text-xs text-fg-muted">{{ ROLE_LABELS[m.role] }} · {{ scopeLabel(m.allLocations, m.locationIds, m.role) }}</p>
            </div>
            <Button v-if="m.user.id !== auth.user?.id" variant="ghost" size="icon-sm" :aria-label="`Editar acceso de ${m.user.name}`" @click="openEdit(m)"><UserCog class="h-4 w-4" /></Button>
          </li>
        </ul>
        <div v-if="members.length <= 1" class="border-t border-border">
          <EmptyState :icon="Users" title="Trabaja en equipo" description="Invita vendedores, bodegueros o agentes de chat. Cada uno verá solo lo que necesita.">
            <Button variant="outline" @click="openInvite"><UserPlus class="h-4 w-4" /> Invitar a alguien</Button>
          </EmptyState>
        </div>
      </Card>

      <Card v-if="invitations.length" title="Invitaciones pendientes" :padded="false">
        <ul class="mt-4 divide-y divide-border border-t border-border">
          <li v-for="i in invitations" :key="i.id" class="flex flex-wrap items-center gap-3 px-5 py-3">
            <span class="flex h-8 w-8 items-center justify-center rounded-full bg-muted text-fg-muted"><Mail class="h-4 w-4" aria-hidden="true" /></span>
            <div class="min-w-0 flex-1">
              <p class="truncate text-sm font-medium text-fg">{{ i.email }}</p>
              <p class="text-xs text-fg-muted">{{ ROLE_LABELS[i.role] }} · vence el {{ formatDate(i.expiresAt) }}</p>
            </div>
            <Button variant="ghost" size="sm" @click="revoke(i)"><X class="h-4 w-4" /> Cancelar</Button>
          </li>
        </ul>
      </Card>
    </template>

    <Dialog v-model:open="inviteOpen" title="Invitar a tu equipo" description="Le enviaremos un correo con un enlace para unirse. Vence en 7 días.">
      <form id="invite-form" class="space-y-4" novalidate @submit="sendInvite">
        <FormField label="Correo electrónico" for="inv-email" :error="inv.errors.value.email">
          <Input id="inv-email" v-model="invEmail" v-bind="invEmailAttrs" type="email" autocomplete="off" placeholder="persona@correo.com" :invalid="!!inv.errors.value.email" data-autofocus />
        </FormField>
        <FormField label="Rol" for="inv-role" :hint="invRole ? ROLE_DESCRIPTIONS[invRole] : undefined">
          <Select id="inv-role" v-model="invRole" :options="roleOptions" />
        </FormField>
        <div v-if="invRole !== 'OWNER' && invRole !== 'ADMIN'" class="space-y-3">
          <Switch id="inv-all" v-model="invAll" label="Acceso a todas las sedes" />
          <fieldset v-if="!invAll" class="space-y-2 rounded-xl border border-border p-3">
            <legend class="px-1 text-xs font-medium text-fg-muted">Sedes asignadas</legend>
            <p v-if="locationHint(invRole)" class="text-xs text-fg-muted">{{ locationHint(invRole) }}</p>
            <Checkbox v-for="l in locations" :key="l.id" :model-value="invLocs?.includes(l.id)" @update:model-value="invLocs = toggleLoc(invLocs ?? [], l.id, $event)">{{ l.name }}</Checkbox>
          </fieldset>
          <p v-if="inv.errors.value.locationIds" class="text-xs text-danger" role="alert">{{ inv.errors.value.locationIds }}</p>
        </div>
      </form>
      <template #footer>
        <Button variant="outline" @click="inviteOpen = false">Cancelar</Button>
        <Button type="submit" form="invite-form" :loading="inv.isSubmitting.value"><UserPlus class="h-4 w-4" /> Enviar invitación</Button>
      </template>
    </Dialog>

    <Sheet v-model:open="editOpen" :title="editing ? `Acceso de ${editing.user.name}` : ''" description="Los cambios aplican de inmediato.">
      <div v-if="editing" class="space-y-5">
        <FormField label="Rol" for="ed-role" :hint="ROLE_DESCRIPTIONS[edit.role]">
          <Select id="ed-role" v-model="edit.role" :options="roleOptions" :disabled="editing.role === 'OWNER' && !auth.hasRole('OWNER')" />
        </FormField>
        <template v-if="edit.role !== 'OWNER' && edit.role !== 'ADMIN'">
          <Switch id="ed-all" v-model="edit.allLocations" label="Acceso a todas las sedes" description="Incluye las sedes que crees en el futuro." />
          <fieldset v-if="!edit.allLocations" class="space-y-2 rounded-xl border border-border p-3">
            <legend class="px-1 text-xs font-medium text-fg-muted">Sedes asignadas</legend>
            <p v-if="locationHint(edit.role)" class="text-xs text-fg-muted">{{ locationHint(edit.role) }}</p>
            <Checkbox v-for="l in locations" :key="l.id" :model-value="edit.locationIds.includes(l.id)" @update:model-value="edit.locationIds = toggleLoc(edit.locationIds, l.id, $event)">
              {{ l.name }}
            </Checkbox>
          </fieldset>
        </template>
        <Alert v-else variant="info">Propietarios y administradores tienen acceso a todas las sedes.</Alert>
      </div>
      <template #footer>
        <Button v-if="editing" variant="ghost" class="sm:mr-auto" @click="removeMember(editing!).then(() => (editing = null))"><Trash2 class="h-4 w-4" /> Quitar del equipo</Button>
        <Button variant="outline" @click="editing = null">Cancelar</Button>
        <Button :loading="savingEdit" @click="saveEdit">Guardar</Button>
      </template>
    </Sheet>
  </div>
</template>
