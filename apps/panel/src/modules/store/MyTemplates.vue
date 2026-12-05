<script setup lang="ts">
import type { StoreDesign } from '@vendeya/shared';
import { Bookmark, Check, Pencil, Save, Sparkles, Trash2, X } from 'lucide-vue-next';
import { computed, onMounted, ref } from 'vue';
import Button from '@/components/ui/Button.vue';
import Input from '@/components/ui/Input.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import { confirm } from '@/composables/useConfirm';
import { notifyError } from '@/lib/notify';
import { toast } from '@/stores/toast';
import { asStoreTemplate, storeApi, type SavedTemplate } from './api';
import TemplateThumb from './TemplateThumb.vue';
import { useSavedTemplates } from './useSavedTemplates';

/** "Mis plantillas": diseños guardados por el comercio (con IA o desde el editor) para reutilizarlos. */
const props = defineProps<{ currentDesign: () => StoreDesign; storeName?: string }>();
const emit = defineEmits<{ use: [template: SavedTemplate] }>();

const { list, loading, loaded, failed, load, add, renamed, removed } = useSavedTemplates();
onMounted(() => load());

const thumbs = computed(() => new Map(list.value.map((t) => [t.id, asStoreTemplate(t)])));
const fmtDate = (s: string) => new Date(s).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' });

// ── Guardar el diseño actual ──
const saving = ref(false);
const newName = ref<string | null>(null);
function startSave() {
  newName.value = `${props.storeName ?? 'Mi tienda'} · ${new Date().toLocaleDateString('es-CO', { day: 'numeric', month: 'short' })}`.slice(0, 60);
}
async function saveCurrent() {
  const name = newName.value?.trim();
  if (!name) return toast.error('Ponle un nombre a la plantilla');
  saving.value = true;
  try {
    add(await storeApi.saveTemplate({ name, source: 'EDITOR', design: props.currentDesign() }));
    newName.value = null;
    toast.success('Plantilla guardada', 'La encuentras en «Mis plantillas» para usarla cuando quieras.');
  } catch (e) {
    notifyError(e, 'No se pudo guardar la plantilla');
  } finally {
    saving.value = false;
  }
}

// ── Renombrar ──
const editingId = ref<string | null>(null);
const editName = ref('');
function startRename(t: SavedTemplate) {
  editingId.value = t.id;
  editName.value = t.name;
}
async function saveRename(t: SavedTemplate) {
  const name = editName.value.trim();
  if (!name) return toast.error('Ponle un nombre a la plantilla');
  if (name === t.name) return (editingId.value = null);
  try {
    const r = await storeApi.renameTemplate(t.id, name);
    renamed(t.id, r.name);
    editingId.value = null;
  } catch (e) {
    notifyError(e, 'No se pudo cambiar el nombre');
  }
}

// ── Borrar (borrado lógico en el servidor) ──
async function remove(t: SavedTemplate) {
  const ok = await confirm({
    title: `¿Borrar la plantilla «${t.name}»?`,
    description: 'Deja de aparecer en «Mis plantillas». Tu tienda no cambia.',
    confirmLabel: 'Borrar plantilla',
    danger: true,
  });
  if (!ok) return;
  try {
    await storeApi.deleteTemplate(t.id);
    removed(t.id);
    toast.success('Plantilla borrada');
  } catch (e) {
    notifyError(e, 'No se pudo borrar la plantilla');
  }
}
</script>

<template>
  <section class="space-y-3" aria-labelledby="mis-plantillas">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div>
        <h3 id="mis-plantillas" class="flex items-center gap-1.5 text-sm font-semibold text-fg"><Bookmark class="h-4 w-4 text-primary" aria-hidden="true" /> Mis plantillas</h3>
        <p class="text-xs text-fg-muted">Tus diseños guardados, listos para volver a usarlos.</p>
      </div>
      <Button v-if="newName === null" size="sm" variant="outline" @click="startSave"><Save class="h-4 w-4" /> Guardar mi diseño actual</Button>
    </div>

    <form v-if="newName !== null" class="flex flex-col gap-2 rounded-lg border border-border bg-muted/40 p-3 sm:flex-row sm:items-center" @submit.prevent="saveCurrent">
      <label class="sr-only" for="nueva-plantilla">Nombre de la plantilla</label>
      <Input id="nueva-plantilla" v-model="newName" maxlength="60" placeholder="Ej.: Temporada navideña" class="flex-1" />
      <div class="flex gap-2">
        <Button type="submit" size="sm" :loading="saving"><Check class="h-4 w-4" /> Guardar</Button>
        <Button type="button" size="sm" variant="ghost" @click="newName = null">Cancelar</Button>
      </div>
    </form>

    <div v-if="loading && !loaded" class="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3"><Skeleton class="h-40" /><Skeleton class="h-40" /></div>
    <p v-else-if="failed" class="text-xs text-fg-muted">
      No pudimos cargar tus plantillas. <button type="button" class="font-medium text-primary hover:underline" @click="load(true)">Reintentar</button>
    </p>
    <p v-else-if="!list.length" class="rounded-lg border border-dashed border-border p-4 text-center text-xs text-fg-muted">
      Aún no tienes plantillas guardadas. Guarda tu diseño actual o crea una con IA para reutilizarla cuando quieras.
    </p>
    <ul v-else class="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3" data-testid="mis-plantillas">
      <li v-for="t in list" :key="t.id" class="overflow-hidden rounded-xl border border-border bg-surface shadow-card">
        <button type="button" class="group relative block w-full border-b border-border text-left" :aria-label="`Usar mi plantilla ${t.name}`" @click="emit('use', t)">
          <TemplateThumb :template="thumbs.get(t.id)!" />
          <span class="absolute inset-0 hidden items-center justify-center bg-slate-950/40 text-sm font-semibold text-white group-hover:flex group-focus-visible:flex">Usar esta plantilla</span>
          <span v-if="t.source === 'AI'" class="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-slate-950/80 px-2 py-0.5 text-[10px] font-semibold text-white shadow"><Sparkles class="h-3 w-3" aria-hidden="true" /> Creada con IA</span>
        </button>
        <div class="flex items-center gap-2 p-3">
          <form v-if="editingId === t.id" class="flex min-w-0 flex-1 items-center gap-1" @submit.prevent="saveRename(t)">
            <label class="sr-only" :for="`nombre-${t.id}`">Nuevo nombre</label>
            <Input :id="`nombre-${t.id}`" v-model="editName" maxlength="60" class="min-w-0 flex-1" />
            <Button type="submit" size="icon-sm" aria-label="Guardar nombre"><Check class="h-4 w-4" /></Button>
            <Button type="button" size="icon-sm" variant="ghost" aria-label="Cancelar" @click="editingId = null"><X class="h-4 w-4" /></Button>
          </form>
          <template v-else>
            <div class="min-w-0 flex-1">
              <p class="truncate text-sm font-semibold text-fg" :title="t.name">{{ t.name }}</p>
              <p class="text-[11px] text-fg-muted">Guardada el {{ fmtDate(t.createdAt) }}</p>
            </div>
            <Button size="icon-sm" variant="ghost" :aria-label="`Cambiar el nombre de ${t.name}`" title="Cambiar nombre" @click="startRename(t)"><Pencil class="h-4 w-4" /></Button>
            <Button size="icon-sm" variant="ghost" :aria-label="`Borrar ${t.name}`" title="Borrar" @click="remove(t)"><Trash2 class="h-4 w-4 text-danger" /></Button>
          </template>
        </div>
      </li>
    </ul>
  </section>
</template>
