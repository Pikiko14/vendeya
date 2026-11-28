<script setup lang="ts">
import { Copy, Plus, X } from 'lucide-vue-next';
import { computed } from 'vue';
import type { ScheduleItem } from '@/lib/types';
import { minutesToTime, timeToMinutes } from '@/lib/utils';
import Switch from './ui/Switch.vue';

const model = defineModel<Omit<ScheduleItem, 'id'>[]>({ required: true });
defineProps<{ disabled?: boolean }>();

/** Orden colombiano: lunes primero (0 = domingo en el backend). */
const DAYS = [
  { wd: 1, label: 'Lunes' },
  { wd: 2, label: 'Martes' },
  { wd: 3, label: 'Miércoles' },
  { wd: 4, label: 'Jueves' },
  { wd: 5, label: 'Viernes' },
  { wd: 6, label: 'Sábado' },
  { wd: 0, label: 'Domingo' },
];

const byDay = computed(() => {
  const map = new Map<number, Omit<ScheduleItem, 'id'>[]>();
  for (const d of DAYS) map.set(d.wd, []);
  for (const s of [...model.value].sort((a, b) => a.opensAt - b.opensAt)) map.get(s.weekday)?.push(s);
  return map;
});

function setDay(wd: number, ranges: Omit<ScheduleItem, 'id'>[]) {
  model.value = [...model.value.filter((s) => s.weekday !== wd), ...ranges.map((r) => ({ ...r, weekday: wd }))];
}

function toggle(wd: number, on: boolean) {
  setDay(wd, on ? [{ weekday: wd, opensAt: 8 * 60, closesAt: 18 * 60 }] : []);
}

function update(wd: number, idx: number, field: 'opensAt' | 'closesAt', value: string) {
  if (!value) return;
  const ranges = [...(byDay.value.get(wd) ?? [])];
  const minutes = timeToMinutes(value);
  ranges[idx] = { ...ranges[idx]!, [field]: field === 'closesAt' && minutes === 0 ? 1440 : minutes };
  setDay(wd, ranges);
}

function addRange(wd: number) {
  const ranges = [...(byDay.value.get(wd) ?? [])];
  const last = ranges[ranges.length - 1];
  const start = Math.min(last ? last.closesAt + 60 : 8 * 60, 22 * 60);
  ranges.push({ weekday: wd, opensAt: start, closesAt: Math.min(start + 4 * 60, 1440) });
  setDay(wd, ranges);
}

function removeRange(wd: number, idx: number) {
  const ranges = [...(byDay.value.get(wd) ?? [])];
  ranges.splice(idx, 1);
  setDay(wd, ranges);
}

function copyMondayToAll() {
  const monday = byDay.value.get(1) ?? [];
  model.value = DAYS.flatMap((d) => (d.wd === 0 ? byDay.value.get(0) ?? [] : monday.map((r) => ({ ...r, weekday: d.wd }))));
}

const invalid = (r: Omit<ScheduleItem, 'id'>) => r.closesAt <= r.opensAt;
const hasErrors = computed(() => model.value.some(invalid));
defineExpose({ hasErrors });
</script>

<template>
  <div>
    <div class="mb-3 flex justify-end">
      <button type="button" class="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline disabled:opacity-50" :disabled="disabled" @click="copyMondayToAll">
        <Copy class="h-3.5 w-3.5" aria-hidden="true" /> Copiar horario del lunes a lunes–sábado
      </button>
    </div>
    <ul class="divide-y divide-border rounded-xl border border-border">
      <li v-for="d in DAYS" :key="d.wd" class="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-start">
        <div class="flex w-40 shrink-0 items-center pt-1">
          <Switch :id="`day-${d.wd}`" :model-value="(byDay.get(d.wd)?.length ?? 0) > 0" :disabled="disabled" :label="d.label" @update:model-value="toggle(d.wd, $event)" />
        </div>
        <div class="flex-1 space-y-2">
          <p v-if="!byDay.get(d.wd)?.length" class="pt-1.5 text-sm text-fg-muted">Cerrado</p>
          <div v-for="(r, idx) in byDay.get(d.wd)" :key="idx" class="flex flex-wrap items-center gap-2">
            <input
              type="time"
              step="900"
              :value="minutesToTime(r.opensAt)"
              :aria-label="`${d.label}: abre`"
              :disabled="disabled"
              class="h-9 rounded-lg border border-border bg-surface px-2.5 text-sm text-fg shadow-sm focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring/60"
              @change="update(d.wd, idx, 'opensAt', ($event.target as HTMLInputElement).value)"
            />
            <span class="text-fg-muted">a</span>
            <input
              type="time"
              step="900"
              :value="minutesToTime(r.closesAt === 1440 ? 0 : r.closesAt)"
              :aria-label="`${d.label}: cierra`"
              :aria-invalid="invalid(r) || undefined"
              :disabled="disabled"
              :class="[
                'h-9 rounded-lg border bg-surface px-2.5 text-sm text-fg shadow-sm focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring/60',
                invalid(r) ? 'border-danger' : 'border-border',
              ]"
              @change="update(d.wd, idx, 'closesAt', ($event.target as HTMLInputElement).value)"
            />
            <button
              v-if="(byDay.get(d.wd)?.length ?? 0) > 1"
              type="button"
              class="rounded-md p-1.5 text-fg-muted hover:bg-muted hover:text-fg"
              :aria-label="`Quitar franja de ${d.label}`"
              :disabled="disabled"
              @click="removeRange(d.wd, idx)"
            >
              <X class="h-4 w-4" />
            </button>
            <button
              v-if="idx === (byDay.get(d.wd)?.length ?? 0) - 1 && (byDay.get(d.wd)?.length ?? 0) < 3"
              type="button"
              class="inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium text-fg-muted hover:bg-muted hover:text-fg"
              :disabled="disabled"
              @click="addRange(d.wd)"
            >
              <Plus class="h-3.5 w-3.5" aria-hidden="true" /> Franja
            </button>
            <span v-if="invalid(r)" class="w-full text-xs text-danger" role="alert">La hora de cierre debe ser posterior a la de apertura.</span>
          </div>
        </div>
      </li>
    </ul>
  </div>
</template>
