<script setup lang="ts">
import { formatDateTime } from '@vendeya/shared';
import { CheckCheck, GitCompareArrows } from 'lucide-vue-next';
import { computed, ref, shallowRef } from 'vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import { notifyError } from '@/lib/notify';
import { toast } from '@/stores/toast';
import { fiscalApi, sourceText, type MergeConflict } from '../api';

/**
 * Revisión de diferencias: cuando los módulos tenían valores distintos para el mismo dato, al unificarlos se eligió uno
 * (el más reciente). Aquí se ven ambos valores con su origen y se marcan como revisados (`POST /fiscal/conflicts/review`).
 */
defineProps<{ canEdit: boolean }>();
const emit = defineEmits<{ reviewed: [pending: number] }>();

const list = shallowRef<MergeConflict[]>([]);
const loading = ref(true);
const error = ref(false);
const busy = ref<string | null>(null);

async function load() {
  loading.value = true;
  error.value = false;
  try {
    const r = await fiscalApi.conflicts();
    list.value = Array.isArray(r) ? r : [];
  } catch {
    error.value = true;
  } finally {
    loading.value = false;
  }
}
void load();

const pending = computed(() => list.value.filter((c) => c.pending));
const done = computed(() => list.value.filter((c) => !c.pending));

function show(v: unknown): string {
  if (v === null || v === undefined || v === '') return 'vacío';
  if (typeof v === 'boolean') return v ? 'Sí' : 'No';
  if (Array.isArray(v)) return v.length ? v.join(', ') : 'ninguna';
  if (typeof v === 'object') return Object.values(v as Record<string, unknown>).filter((x) => x !== null && x !== undefined).join(' · ');
  return String(v);
}

async function review(ids?: string[]) {
  busy.value = ids?.[0] ?? 'all';
  try {
    const r = await fiscalApi.reviewConflicts(ids);
    list.value = Array.isArray(r) ? r : list.value.map((c) => (!ids || ids.includes(c.id) ? { ...c, pending: false, reviewedAt: new Date().toISOString() } : c));
    toast.success(ids ? 'Diferencia marcada como revisada' : 'Todas las diferencias quedaron revisadas');
    emit('reviewed', pending.value.length);
  } catch (e) {
    notifyError(e, 'No se pudo marcar como revisado');
  } finally {
    busy.value = null;
  }
}
</script>

<template>
  <Card id="revision" data-field="revision" tabindex="-1" data-testid="conflicts">
    <template #header>
      <div class="flex w-full flex-wrap items-start justify-between gap-2">
        <div class="min-w-0">
          <h2 class="flex items-center gap-1.5 text-[15px] font-semibold"><GitCompareArrows class="h-4 w-4 text-primary" aria-hidden="true" /> Revisión de diferencias</h2>
          <p class="mt-0.5 text-sm text-fg-muted">Antes cada módulo guardaba su propia copia. Donde no coincidían elegimos el valor más reciente; revisa que sea el correcto.</p>
        </div>
        <Button v-if="canEdit && pending.length > 1" variant="outline" size="sm" :loading="busy === 'all'" data-testid="conflicts-review-all" @click="review()"><CheckCheck class="h-3.5 w-3.5" aria-hidden="true" /> Marcar todas revisadas</Button>
      </div>
    </template>
    <div v-if="loading" class="space-y-2"><Skeleton class="h-16" /></div>
    <p v-else-if="error" class="text-sm text-danger" role="alert">No pudimos cargar las diferencias. <Button variant="link" size="sm" @click="load">Reintentar</Button></p>
    <p v-else-if="!list.length" class="text-sm text-fg-muted" data-testid="conflicts-empty">No encontramos diferencias entre los módulos. Todo coincide.</p>
    <div v-else class="space-y-4">
      <p v-if="!pending.length" class="text-sm text-success" data-testid="conflicts-all-done">Ya revisaste todas las diferencias.</p>
      <ul class="space-y-3">
        <li v-for="c in [...pending, ...done]" :key="c.id" class="rounded-lg border border-border p-3 text-sm" :data-testid="`conflict-${c.id}`">
          <div class="flex flex-wrap items-start justify-between gap-2">
            <p class="font-medium">{{ c.label }}</p>
            <Badge v-if="c.pending" variant="warning" dot>Por revisar</Badge>
            <Badge v-else variant="success" dot>Revisado{{ c.reviewedAt ? ` el ${formatDateTime(c.reviewedAt)}` : '' }}</Badge>
          </div>
          <p class="mt-1">Quedó: <strong>{{ show(c.chosen) }}</strong> <span class="text-fg-muted">(de {{ sourceText(c.chosenSource) }})</span></p>
          <ul class="mt-1 space-y-0.5 text-xs text-fg-muted">
            <li v-for="(v, i) in c.values" :key="i">En {{ sourceText(v.source) }}: <span class="text-fg">{{ show(v.value) }}</span><template v-if="v.updatedAt"> · {{ formatDateTime(v.updatedAt) }}</template></li>
          </ul>
          <p v-if="c.note" class="mt-1 text-xs text-fg-muted">{{ c.note }}</p>
          <div v-if="canEdit && c.pending" class="mt-2 flex flex-wrap gap-2">
            <Button size="sm" variant="outline" :loading="busy === c.id" :data-testid="`conflict-review-${c.id}`" @click="review([c.id])">Marcar revisado</Button>
          </div>
        </li>
      </ul>
      <p v-if="canEdit" class="text-xs text-fg-muted">Si el valor que quedó no es el correcto, cámbialo arriba y guarda; luego márcalo como revisado.</p>
    </div>
  </Card>
</template>
