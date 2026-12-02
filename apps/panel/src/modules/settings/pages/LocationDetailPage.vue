<script setup lang="ts">
import { formatDate, formatDateTime } from '@vendeya/shared';
import { CalendarOff, CalendarX2, Clock, Info, Landmark, MapPin, PartyPopper, Plus, Trash2 } from 'lucide-vue-next';
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import LocationForm from '@/components/LocationForm.vue';
import PageHeader from '@/components/PageHeader.vue';
import ScheduleEditor from '@/components/ScheduleEditor.vue';
import Alert from '@/components/ui/Alert.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Tabs from '@/components/ui/Tabs.vue';
import { confirm } from '@/composables/useConfirm';
import { notifyError } from '@/lib/notify';
import type { Holiday, Location, ScheduleItem } from '@/lib/types';
import LocationFiscalSection from '@/modules/fiscal/components/LocationFiscalSection.vue';
import { useFiscalStore } from '@/modules/fiscal/store';
import { useAuthStore } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { locationsApi, merchantApi } from '../api';
import { SETTINGS_ADMINS } from '../sections';

type Tab = 'datos' | 'horario' | 'cierres' | 'fiscal';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const fiscal = useFiscalStore();
const id = computed(() => (route.params.id as string | undefined) ?? null);
const isNew = computed(() => !id.value);
/** Dueño y administrador ven toda la sede; el contador y solo lectura, solo su sección fiscal. */
const isAdmin = computed(() => auth.hasRole(...SETTINGS_ADMINS));
const campo = computed(() => (typeof route.query.campo === 'string' ? route.query.campo : null));

const location = ref<Location | null>(null);
const loading = ref(false);
const saving = ref(false);
const initialTab = (): Tab => (!isAdmin.value || campo.value ? 'fiscal' : (['datos', 'horario', 'cierres', 'fiscal'] as Tab[]).includes(route.query.tab as Tab) ? (route.query.tab as Tab) : 'datos');
const tab = ref<Tab>(isNew.value ? 'datos' : initialTab());
const form = ref<InstanceType<typeof LocationForm> | null>(null);
const editor = ref<InstanceType<typeof ScheduleEditor> | null>(null);
const schedule = ref<Omit<ScheduleItem, 'id'>[]>([]);
const formKey = ref(0);

const tabs = computed(() =>
  isAdmin.value
    ? [
        { value: 'datos' as const, label: 'Datos y ubicación', icon: MapPin },
        { value: 'fiscal' as const, label: 'Datos fiscales', icon: Landmark, disabled: isNew.value },
        { value: 'horario' as const, label: 'Horario y festivos', icon: Clock, disabled: isNew.value },
        { value: 'cierres' as const, label: 'Cierres temporales', icon: CalendarOff, disabled: isNew.value, count: location.value?.closures.length },
      ]
    : [{ value: 'fiscal' as const, label: 'Datos fiscales', icon: Landmark }],
);
// Un enlace «Completar» (`?campo=ciiu`) abre la sección fiscal aunque ya estés en la sede.
watch(campo, (c) => c && (tab.value = 'fiscal'));

async function load() {
  if (!id.value) return;
  // El contador y solo lectura solo necesitan la sección fiscal (que carga sus propios datos).
  if (!isAdmin.value) return;
  loading.value = true;
  try {
    location.value = await locationsApi.get(id.value);
    schedule.value = location.value.schedules.map(({ weekday, opensAt, closesAt }) => ({ weekday, opensAt, closesAt }));
    formKey.value++;
  } catch (e) {
    notifyError(e, 'No pudimos cargar la sede');
    await router.replace({ name: 'settings-locations' });
  } finally {
    loading.value = false;
  }
}

onMounted(load);
watch(id, load);
watch(tab, (t) => void router.replace({ query: { ...route.query, tab: t } }));
const title = computed(() => (isNew.value ? 'Nueva sede' : (location.value?.name ?? fiscalName.value ?? 'Sede')));
const fiscalName = computed(() => fiscal.summary?.locations?.find((l) => l.locationId === id.value)?.name ?? null);
if (!isAdmin.value) void fiscal.ensureSummary();

async function saveData() {
  const values = await form.value?.getValues();
  if (!values) return;
  saving.value = true;
  try {
    if (isNew.value) {
      const created = await locationsApi.create(values);
      toast.success('Sede creada', 'Ahora configura su horario de atención.');
      await router.replace({ name: 'settings-location', params: { id: created.id }, query: { tab: 'horario' } });
      tab.value = 'horario';
    } else {
      await locationsApi.update(id.value!, values);
      await load();
      toast.success('Sede actualizada');
    }
  } catch (e) {
    notifyError(e, 'No se pudo guardar la sede');
  } finally {
    saving.value = false;
  }
}

async function saveSchedule() {
  if (editor.value?.hasErrors) {
    toast.error('Revisa el horario', 'Hay franjas con la hora de cierre antes de la apertura.');
    return;
  }
  saving.value = true;
  try {
    location.value = await locationsApi.setSchedules(id.value!, schedule.value);
    toast.success('Horario guardado');
  } catch (e) {
    notifyError(e, 'No se pudo guardar el horario');
  } finally {
    saving.value = false;
  }
}

async function remove() {
  const ok = await confirm({
    title: `¿Eliminar “${location.value?.name}”?`,
    description: 'La sede dejará de operar y de aparecer en el catálogo. Debe estar sin inventario.',
    confirmLabel: 'Eliminar sede',
    danger: true,
  });
  if (!ok) return;
  try {
    await locationsApi.remove(id.value!);
    toast.success('Sede eliminada');
    await router.replace({ name: 'settings-locations' });
  } catch (e) {
    notifyError(e, 'No se pudo eliminar la sede');
  }
}

// ── Festivos ──
const thisYear = Number(new Intl.DateTimeFormat('en', { year: 'numeric', timeZone: 'America/Bogota' }).format(new Date()));
const year = ref(thisYear);
const holidays = ref<Holiday[]>([]);
const todayIso = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date());
const yearOptions = [thisYear, thisYear + 1].map((y) => ({ value: y, label: String(y) }));

watch(
  [year, () => tab.value === 'horario'],
  async ([y, visible]) => {
    if (!visible) return;
    try {
      holidays.value = await merchantApi.holidays(y);
    } catch (e) {
      notifyError(e, 'No pudimos cargar los festivos');
    }
  },
  { immediate: true },
);

const weekdayName = (iso: string) => new Intl.DateTimeFormat('es-CO', { weekday: 'long', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`));

// ── Cierres ──
const closure = ref({ startsAt: '', endsAt: '', reason: '' });
const closureError = ref<string | null>(null);
/** Los campos datetime-local se interpretan en hora de Colombia (UTC−5, sin horario de verano). */
const bogotaToIso = (v: string) => new Date(`${v}:00-05:00`).toISOString();

async function addClosure() {
  closureError.value = null;
  if (!closure.value.startsAt || !closure.value.endsAt) {
    closureError.value = 'Indica la fecha y hora de inicio y fin.';
    return;
  }
  if (closure.value.endsAt <= closure.value.startsAt) {
    closureError.value = 'El fin debe ser posterior al inicio.';
    return;
  }
  saving.value = true;
  try {
    await locationsApi.addClosure(id.value!, {
      startsAt: bogotaToIso(closure.value.startsAt),
      endsAt: bogotaToIso(closure.value.endsAt),
      reason: closure.value.reason.trim() || undefined,
    });
    closure.value = { startsAt: '', endsAt: '', reason: '' };
    await load();
    toast.success('Cierre programado');
  } catch (e) {
    notifyError(e, 'No se pudo programar el cierre');
  } finally {
    saving.value = false;
  }
}

async function removeClosure(closureId: string) {
  if (!(await confirm({ title: '¿Quitar este cierre?', confirmLabel: 'Quitar', danger: true }))) return;
  try {
    await locationsApi.removeClosure(id.value!, closureId);
    await load();
    toast.success('Cierre eliminado');
  } catch (e) {
    notifyError(e);
  }
}
</script>

<template>
  <div>
    <PageHeader :title="title" :back="{ name: 'settings-locations' }" back-label="Sedes">
      <template v-if="location && isAdmin" #actions>
        <Badge v-if="location.status" :variant="location.status.open ? 'success' : 'default'" dot>
          {{ location.status.open ? 'Abierta ahora' : `Cerrada · ${location.status.reason}` }}
        </Badge>
        <Button variant="outline" size="sm" @click="remove"><Trash2 class="h-4 w-4" /> Eliminar</Button>
      </template>
    </PageHeader>

    <Card v-if="loading && !location"><Skeleton :lines="6" /></Card>
    <template v-else>
      <Tabs v-model="tab" :tabs="tabs" label="Secciones de la sede" class="mb-5" />

      <LocationFiscalSection v-if="tab === 'fiscal' && id" :location-id="id" :can-edit="fiscal.canEdit" :focus="campo" />

      <form v-else-if="tab === 'datos'" novalidate @submit.prevent="saveData">
        <Card>
          <LocationForm ref="form" :key="formKey" :initial="location ?? { name: '' }" />
          <template #footer>
            <Button v-if="isNew" variant="ghost" :to="{ name: 'settings-locations' }">Cancelar</Button>
            <Button type="submit" :loading="saving">{{ isNew ? 'Crear sede' : 'Guardar cambios' }}</Button>
          </template>
        </Card>
      </form>

      <div v-else-if="tab === 'horario' && location" class="space-y-6">
        <Card title="Horario semanal" description="Hora de Colombia (America/Bogota). Puedes tener hasta 3 franjas por día.">
          <Alert v-if="!schedule.length" variant="info" class="mb-4">Esta sede aún no tiene horario: aparecerá como cerrada. Activa los días en que atiendes.</Alert>
          <ScheduleEditor ref="editor" v-model="schedule" />
          <template #footer>
            <Button :loading="saving" @click="saveSchedule">Guardar horario</Button>
          </template>
        </Card>

        <Card title="Festivos de Colombia" :description="location.openOnHolidays ? 'Esta sede abre en festivos con su horario normal.' : 'Esta sede cierra en los festivos. Puedes cambiarlo en Datos y ubicación.'">
          <template #actions>
            <Select v-model="year" :options="yearOptions" aria-label="Año" class="w-28" />
          </template>
          <ul class="grid gap-x-6 sm:grid-cols-2">
            <li v-for="h in holidays" :key="h.date" :class="['flex items-center gap-3 border-b border-border py-2.5 text-sm', h.date < todayIso ? 'opacity-50' : '']">
              <PartyPopper class="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
              <span class="flex-1 text-fg">{{ h.name }}</span>
              <span class="tabular-nums text-fg-muted"><span class="capitalize">{{ weekdayName(h.date).slice(0, 3) }}</span> {{ formatDate(`${h.date}T12:00:00-05:00`) }}</span>
            </li>
          </ul>
        </Card>
      </div>

      <div v-else-if="tab === 'cierres' && location" class="space-y-6">
        <Card title="Programar un cierre" description="Vacaciones, inventario, remodelación… La sede no recibirá pedidos en ese rango.">
          <Alert v-if="closureError" variant="danger" class="mb-4">{{ closureError }}</Alert>
          <form class="grid gap-4 sm:grid-cols-2" novalidate @submit.prevent="addClosure">
            <FormField label="Desde" for="c-start">
              <Input id="c-start" v-model="closure.startsAt" type="datetime-local" />
            </FormField>
            <FormField label="Hasta" for="c-end">
              <Input id="c-end" v-model="closure.endsAt" type="datetime-local" />
            </FormField>
            <FormField label="Motivo" for="c-reason" optional class="sm:col-span-2">
              <Input id="c-reason" v-model="closure.reason" maxlength="120" placeholder="Ej.: inventario anual" />
            </FormField>
            <div class="sm:col-span-2">
              <Button type="submit" :loading="saving"><Plus class="h-4 w-4" /> Programar cierre</Button>
            </div>
          </form>
        </Card>
        <Card title="Cierres vigentes y próximos" :padded="false">
          <EmptyState v-if="!location.closures.length" :icon="CalendarX2" title="Sin cierres programados" description="Cuando programes un cierre aparecerá aquí." />
          <ul v-else class="mt-4 divide-y divide-border border-t border-border">
            <li v-for="c in location.closures" :key="c.id" class="flex items-center gap-3 px-5 py-3">
              <CalendarOff class="h-4 w-4 shrink-0 text-fg-muted" aria-hidden="true" />
              <div class="min-w-0 flex-1">
                <p class="text-sm font-medium text-fg">{{ formatDateTime(c.startsAt) }} → {{ formatDateTime(c.endsAt) }}</p>
                <p class="truncate text-xs text-fg-muted">{{ c.reason || 'Sin motivo' }}</p>
              </div>
              <Button variant="ghost" size="icon-sm" :aria-label="`Quitar cierre del ${formatDateTime(c.startsAt)}`" @click="removeClosure(c.id)">
                <Trash2 class="h-4 w-4" />
              </Button>
            </li>
          </ul>
        </Card>
        <p class="flex items-center gap-1.5 text-xs text-fg-muted"><Info class="h-3.5 w-3.5" aria-hidden="true" /> Las fechas se interpretan en hora de Colombia.</p>
      </div>
    </template>
  </div>
</template>
