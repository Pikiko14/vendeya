<script setup lang="ts">
import { formatCOP } from '@vendeya/shared';
import { AlertTriangle, CalendarX2 } from 'lucide-vue-next';
import { computed, ref, shallowRef, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import PageHeader from '@/components/PageHeader.vue';
import Alert from '@/components/ui/Alert.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import Select from '@/components/ui/Select.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Tabs from '@/components/ui/Tabs.vue';
import { accountingDay } from '@/modules/accounting/api';
import { dueText, dueTone, friendlyError, obligationLabel, obligationRoute, taxesApi, taxLink, todayISO, type CalendarView, type Obligation } from '../api';
import UnverifiedBadge from '../components/UnverifiedBadge.vue';
import StatusBadge from '../components/StatusBadge.vue';
import { useTaxesStore } from '../store';

/** Calendario tributario del año: vencimientos por obligación (según el último dígito del NIT) con su estado. */
const route = useRoute();
const router = useRouter();
const store = useTaxesStore();
const thisYear = Number(todayISO().slice(0, 4));

const year = computed<number>({
  get: () => Number(route.query.anio) || thisYear,
  set: (y) => void router.replace({ query: { ...route.query, anio: String(y) } }),
});
const yearOptions = [thisYear + 1, thisYear, thisYear - 1].map((y) => ({ value: y, label: String(y) }));
const view = ref<'list' | 'byObligation'>('list');

const data = shallowRef<CalendarView | null>(null);
const loading = ref(true);
const error = ref<string | null>(null);

async function load() {
  loading.value = true;
  error.value = null;
  try {
    data.value = await taxesApi.calendar(year.value);
  } catch (e) {
    data.value = null;
    error.value = friendlyError(e, 'No pudimos cargar el calendario');
  } finally {
    loading.value = false;
  }
}
watch(year, load, { immediate: true });

const sorted = computed(() => [...(data.value?.obligations ?? [])].sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') || a.obligation.localeCompare(b.obligation)));
/** Agrupa por obligación y, en las municipales, por ciudad («ICA · Bogotá D.C.»). */
const groups = computed(() => {
  const out: { key: string; title: string; items: Obligation[] }[] = [];
  for (const o of sorted.value) {
    const key = `${o.obligation}-${o.jurisdiction ?? ''}`;
    let g = out.find((x) => x.key === key);
    if (!g) out.push((g = { key, title: title(o), items: [] }));
    g.items.push(o);
  }
  return out;
});
const target = (o: Obligation) => taxLink(o.link) ?? obligationRoute(o.obligation, o.period, o.jurisdiction);
/** Nombre de la obligación con su ciudad (ICA y ReteICA son por municipio). */
const title = (o: Obligation) => `${obligationLabel(o.obligation, store.accountantMode)}${o.jurisdictionName ? ` · ${o.jurisdictionName}` : ''}`;
const missing = computed(() => data.value?.missingCalendars ?? []);
</script>

<template>
  <div>
    <PageHeader title="Calendario tributario" description="Cuándo vence cada declaración (nacional y de cada ciudad) según el último dígito de tu NIT, y en qué va cada una.">
      <template #actions>
        <Select id="tax-cal-year" v-model="year" :options="yearOptions" aria-label="Año" class="w-28" />
      </template>
    </PageHeader>

    <div v-if="loading" class="space-y-2"><Skeleton v-for="i in 5" :key="i" class="h-12" /></div>
    <EmptyState v-else-if="error" :icon="AlertTriangle" title="No pudimos cargar el calendario" :description="error"><Button @click="load">Reintentar</Button></EmptyState>
    <div v-else-if="data" class="space-y-4">
      <Alert v-if="!data.calendarLoaded" variant="warning" :icon="CalendarX2" title="Aún no está cargado el calendario de este año" data-testid="cal-missing">
        {{ data.message || 'Revisa las fechas en el portal de la DIAN. Las cargaremos apenas se publiquen.' }}
      </Alert>
      <Alert v-else-if="data.message" variant="info">{{ data.message }}</Alert>
      <Alert v-if="missing.length" variant="warning" :icon="CalendarX2" title="Fechas por cargar" data-testid="cal-missing-cities">
        <ul class="space-y-0.5">
          <li v-for="(m, i) in missing" :key="i"><strong class="text-fg">{{ obligationLabel(m.obligation) }}<template v-if="m.jurisdictionName"> · {{ m.jurisdictionName }}</template>:</strong> {{ m.message }}</li>
        </ul>
      </Alert>
      <p v-if="data.nit" class="text-sm text-fg-muted">
        NIT terminado en <strong class="text-fg">{{ data.lastDigit }}</strong>.
        <template v-if="store.accountantMode && data.calendarSource"> Fuente: {{ data.calendarSource }}.</template>
        <Badge v-if="store.accountantMode && data.calendarVerified === false" variant="warning" class="ml-1">Fechas por validar</Badge>
      </p>

      <Tabs v-model="view" :tabs="[{ value: 'list', label: 'Por fecha' }, { value: 'byObligation', label: 'Por obligación' }]" label="Vista del calendario" />

      <EmptyState v-if="!sorted.length" title="No tienes obligaciones este año" description="Según tus datos tributarios no tienes declaraciones este año. Si eso cambió, actualízalos." />
      <ul v-else-if="view === 'list'" class="divide-y divide-border rounded-xl border border-border bg-surface" data-testid="cal-list">
        <li
          v-for="o in sorted"
          :key="`${o.obligation}-${o.jurisdiction ?? ''}-${o.period}`"
          class="flex flex-wrap items-center gap-2 p-3 text-sm"
          :data-testid="`cal-${o.obligation}-${o.jurisdiction ? `${o.jurisdiction}-` : ''}${o.period}`"
        >
          <div class="w-24 shrink-0 tabular-nums">
            <p class="font-medium">{{ o.dueDate ? accountingDay(o.dueDate) : 'Sin fecha' }}</p>
            <UnverifiedBadge v-if="o.dueDate && o.dueDateVerified === false && (store.accountantMode || o.jurisdiction)" text="Por validar" />
          </div>
          <div class="min-w-0 flex-1">
            <RouterLink :to="target(o)" class="font-medium hover:underline">{{ title(o) }}</RouterLink>
            <p class="text-xs text-fg-muted">{{ o.periodLabel }}<template v-if="o.amountDue"> · {{ formatCOP(o.amountDue) }}</template></p>
            <p v-if="o.calendarMissing" class="text-xs text-warning">{{ o.calendarMessage || 'Aún no está cargado el calendario de esta ciudad.' }}</p>
          </div>
          <Badge v-if="o.required === false" variant="outline">No hay que presentarla</Badge>
          <Badge v-else-if="o.status !== 'PAID' && o.dueDate" :variant="dueTone(o.daysLeft, o.status)">{{ o.dueText || dueText(o.daysLeft, o.dueDate) }}</Badge>
          <StatusBadge :status="o.status" />
        </li>
      </ul>
      <div v-else class="grid gap-3 lg:grid-cols-2">
        <Card v-for="g in groups" :key="g.key" :title="g.title">
          <ul class="divide-y divide-border text-sm">
            <li v-for="o in g.items" :key="o.period" class="flex flex-wrap items-center gap-2 py-2">
              <RouterLink :to="target(o)" class="min-w-0 flex-1 hover:underline">{{ o.periodLabel }}</RouterLink>
              <span class="text-xs tabular-nums text-fg-muted">{{ o.dueDate ? accountingDay(o.dueDate) : 'Sin fecha' }}</span>
              <Badge v-if="o.required === false" variant="outline">No aplica</Badge>
              <StatusBadge v-else :status="o.status" />
            </li>
          </ul>
        </Card>
      </div>
      <p class="text-xs text-fg-muted">Te avisamos por correo 10, 5 y 1 día antes de cada vencimiento.</p>
    </div>
  </div>
</template>
