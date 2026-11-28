<script setup lang="ts">
import { onMounted, ref } from 'vue';
import LocationForm from '@/components/LocationForm.vue';
import ScheduleEditor from '@/components/ScheduleEditor.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import { notifyError } from '@/lib/notify';
import type { Location, Merchant, ScheduleItem } from '@/lib/types';
import { toast } from '@/stores/toast';
import { locationsApi } from '../../settings/api';
import StepShell from './StepShell.vue';

defineProps<{ merchant: Merchant; saving: boolean }>();
const emit = defineEmits<{ next: []; back: [] }>();

const location = ref<Location | null>(null);
const schedule = ref<Omit<ScheduleItem, 'id'>[]>([]);
const form = ref<InstanceType<typeof LocationForm> | null>(null);
const editor = ref<InstanceType<typeof ScheduleEditor> | null>(null);
const busy = ref(false);

onMounted(async () => {
  try {
    const list = await locationsApi.list();
    location.value = list[0] ?? null;
    schedule.value = (location.value?.schedules ?? []).map(({ weekday, opensAt, closesAt }) => ({ weekday, opensAt, closesAt }));
  } catch (e) {
    notifyError(e, 'No pudimos cargar tu sede');
  }
});

async function submit() {
  if (!location.value || !form.value) return;
  const values = await form.value.getValues();
  if (!values) return;
  if (editor.value?.hasErrors) {
    toast.error('Revisa el horario', 'Hay franjas con la hora de cierre antes de la apertura.');
    return;
  }
  busy.value = true;
  try {
    await locationsApi.update(location.value.id, values);
    await locationsApi.setSchedules(location.value.id, schedule.value);
    emit('next');
  } catch (e) {
    notifyError(e, 'No se pudo guardar la sede');
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <StepShell
    title="Tu primera sede"
    description="Ya creamos tu “Sede principal”. Completa la dirección y el horario de atención."
    :saving="saving || busy"
    show-back
    @submit="submit"
    @back="emit('back')"
  >
    <div v-if="!location" class="space-y-3">
      <Skeleton class="h-9" />
      <Skeleton class="h-64" />
    </div>
    <div v-else class="space-y-8">
      <LocationForm ref="form" :initial="location" compact />
      <section>
        <h2 class="mb-1 text-sm font-semibold text-fg">Horario de atención</h2>
        <p class="mb-3 text-sm text-fg-muted">Hora de Colombia. Los festivos se manejan aparte en Configuración &gt; Sedes.</p>
        <ScheduleEditor ref="editor" v-model="schedule" />
      </section>
    </div>
  </StepShell>
</template>
