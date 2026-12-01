<script setup lang="ts">
import { CUSTOM_CSS_MAX_BYTES } from '@vendeya/shared';
import { AlertCircle, Check, ClipboardCopy, Loader2, Lock, Plus, ShieldCheck } from 'lucide-vue-next';
import { computed, ref, useId } from 'vue';
import PlanLock from '@/components/PlanLock.vue';
import Alert from '@/components/ui/Alert.vue';
import Button from '@/components/ui/Button.vue';
import Switch from '@/components/ui/Switch.vue';
import { cn } from '@/lib/utils';
import { toast } from '@/stores/toast';
import type { CssIssue, CustomCss } from './api';
import CssCodeEditor from './CssCodeEditor.vue';
import { cssBytes, CSS_EXAMPLES } from './cssTokens';
import type { CssAccess } from './editor';
import type { CssServerStatus } from './useCssCheck';

/**
 * CSS personalizado (Pro / Distribuidor, dueño o administrador). Los cambios van al borrador
 * (autoguardado, deshacer/rehacer) y a la vista previa, que vuelve a sanear el CSS.
 */
const model = defineModel<CustomCss | null>({ required: true });
const props = defineProps<{ access: CssAccess; issues: CssIssue[]; checking?: boolean; serverStatus?: CssServerStatus }>();
const id = useId();
const editor = ref<InstanceType<typeof CssCodeEditor> | null>(null);

const source = computed({
  get: () => model.value?.source ?? '',
  set: (v: string) => {
    model.value = { source: v, enabled: model.value ? model.value.enabled : true };
  },
});
const enabled = computed({
  get: () => model.value?.enabled ?? true,
  set: (v: boolean) => {
    model.value = { source: model.value?.source ?? '', enabled: v };
  },
});
const bytes = computed(() => cssBytes(source.value));
const pct = computed(() => Math.min(100, Math.round((bytes.value / CUSTOM_CSS_MAX_BYTES) * 100)));
const sorted = computed(() => [...props.issues].sort((a, b) => a.line - b.line || a.column - b.column));
const hasSource = computed(() => !!source.value.trim());

function insert(code: string) {
  const sep = source.value && !source.value.endsWith('\n') ? '\n\n' : source.value ? '\n' : '';
  source.value = `${source.value}${sep}${code}\n`;
  toast.success('Ejemplo agregado', 'Revísalo en la vista previa y ajústalo a tu gusto.');
}
async function copy(code: string) {
  try {
    await navigator.clipboard.writeText(code);
    toast.success('Copiado');
  } catch {
    toast.error('No se pudo copiar');
  }
}
const kb = (n: number) => (n / 1024).toFixed(1).replace('.', ',');
</script>

<template>
  <div class="space-y-4">
    <!-- Sin plan -->
    <div v-if="access === 'plan'" class="space-y-3 rounded-xl border border-dashed border-border bg-muted/30 p-4">
      <span class="flex h-9 w-9 items-center justify-center rounded-xl bg-surface text-fg-muted shadow-card"><Lock class="h-4 w-4" aria-hidden="true" /></span>
      <p class="font-medium text-fg">CSS personalizado</p>
      <p class="text-sm text-fg-muted">Ajusta cada detalle de tu tienda con tu propio CSS, de forma segura. Disponible en los planes Pro y Distribuidor.</p>
      <PlanLock feature="customCss" compact />
    </div>
    <!-- Sin permiso -->
    <Alert v-else-if="access === 'role'" variant="warning" :icon="Lock" class="text-sm">Solo el dueño o un administrador de la tienda pueden editar el CSS personalizado.</Alert>

    <template v-else>
      <p class="text-xs text-fg-muted">
        Para ajustes finos que no están en el editor. Se aplica solo dentro de tu tienda y lo revisamos por seguridad antes de guardarlo y publicarlo.
      </p>

      <div class="flex items-center justify-between gap-3 rounded-lg border border-border p-2.5">
        <Switch :id="`${id}-on`" v-model="enabled" label="Activado" description="Desactívalo para quitarlo de la tienda sin borrarlo." />
      </div>
      <Alert v-if="hasSource && !enabled" variant="info" class="text-xs">El CSS está desactivado: no se aplica en la vista previa ni en tu tienda al publicar.</Alert>

      <div>
        <div class="mb-1 flex items-center justify-between gap-2">
          <label :for="`${id}-ed`" class="text-[13px] font-medium text-fg">Tu CSS</label>
          <span class="flex items-center gap-1.5 text-[11px]" role="status" aria-live="polite" data-css-status>
            <template v-if="!hasSource" />
            <template v-else-if="checking"><Loader2 class="h-3 w-3 animate-spin" aria-hidden="true" /> Revisando…</template>
            <template v-else-if="issues.length"><AlertCircle class="h-3 w-3 text-danger" aria-hidden="true" /><span class="text-danger">{{ issues.length }} {{ issues.length === 1 ? 'error' : 'errores' }}</span></template>
            <template v-else-if="serverStatus === 'checking'"><Loader2 class="h-3 w-3 animate-spin" aria-hidden="true" /> Verificando en el servidor…</template>
            <template v-else-if="serverStatus === 'ok'"><ShieldCheck class="h-3 w-3 text-success" aria-hidden="true" /><span class="text-success">Verificado</span></template>
            <template v-else><Check class="h-3 w-3 text-success" aria-hidden="true" /><span class="text-success">Sin errores</span></template>
          </span>
        </div>
        <CssCodeEditor :input-id="`${id}-ed`" ref="editor" v-model="source" :issues="issues" label="CSS personalizado" :describedby="`${id}-help`" />
        <div class="mt-1.5 flex items-center gap-2 text-[11px] text-fg-muted">
          <div class="h-1.5 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden="true">
            <div :class="cn('h-full rounded-full', bytes > CUSTOM_CSS_MAX_BYTES ? 'bg-danger' : pct > 85 ? 'bg-warning' : 'bg-primary')" :style="{ width: `${pct}%` }" />
          </div>
          <span :class="bytes > CUSTOM_CSS_MAX_BYTES && 'font-medium text-danger'" data-css-bytes>{{ kb(bytes) }} / {{ kb(CUSTOM_CSS_MAX_BYTES) }} KB</span>
        </div>
        <p class="mt-1 text-[11px] text-fg-muted">Tab agrega sangría; presiona Esc y luego Tab para salir del editor.</p>
      </div>

      <!-- Errores por línea -->
      <div v-if="issues.length" class="rounded-lg border border-danger/40 bg-danger/5 p-2.5" data-css-errors>
        <p class="mb-1.5 text-xs font-medium text-danger">
          {{ serverStatus === 'rejected' ? 'El servidor rechazó el CSS:' : 'Corrige estos errores para guardar y publicar:' }}
        </p>
        <ul class="space-y-1">
          <li v-for="(e, i) in sorted" :key="`${e.line}-${e.column}-${i}`">
            <button type="button" class="w-full rounded px-1.5 py-1 text-left text-xs hover:bg-danger/10" @click="editor?.jumpTo(e.line, e.column)">
              <span class="font-mono font-medium text-danger">Línea {{ e.line }}:{{ e.column }}</span>
              <span class="text-fg"> {{ e.message }}</span>
            </button>
          </li>
        </ul>
      </div>

      <!-- Ayuda -->
      <details :id="`${id}-help`" class="rounded-lg border border-border p-2.5 text-xs text-fg-muted" open>
        <summary class="cursor-pointer text-[13px] font-medium text-fg">Qué se permite</summary>
        <ul class="mt-2 list-disc space-y-1 pl-4">
          <li>Todo se aplica solo dentro de tu tienda: cada regla queda limitada a <code class="rounded bg-muted px-1">.vy-store</code>.</li>
          <li>Propiedades de estilo comunes (colores, fondos, bordes, sombras, tipografía, espaciado, flex/grid, transiciones y animaciones).</li>
          <li><code class="rounded bg-muted px-1">url()</code> solo hacia imágenes que subiste a tu tienda.</li>
          <li>Reglas <code class="rounded bg-muted px-1">@media</code>, <code class="rounded bg-muted px-1">@supports</code> y <code class="rounded bg-muted px-1">@keyframes</code>.</li>
          <li>No se permite <code class="rounded bg-muted px-1">@import</code>, <code class="rounded bg-muted px-1">@font-face</code>, <code class="rounded bg-muted px-1">position: fixed</code>, ni selectores como <code class="rounded bg-muted px-1">html</code>, <code class="rounded bg-muted px-1">body</code> o <code class="rounded bg-muted px-1">:root</code>.</li>
          <li>Máximo 10 KB. Si algo no está permitido, te mostramos la línea exacta.</li>
        </ul>
      </details>

      <div class="space-y-2">
        <p class="text-[13px] font-medium text-fg">Ejemplos</p>
        <div v-for="ex in CSS_EXAMPLES" :key="ex.title" class="rounded-lg border border-border">
          <div class="flex items-center justify-between gap-2 border-b border-border px-2.5 py-1.5">
            <span class="text-xs font-medium text-fg">{{ ex.title }}</span>
            <span class="flex gap-0.5">
              <Button variant="ghost" size="icon-sm" :aria-label="`Copiar: ${ex.title}`" title="Copiar" @click="copy(ex.code)"><ClipboardCopy class="h-3.5 w-3.5" /></Button>
              <Button variant="ghost" size="icon-sm" :aria-label="`Agregar a mi CSS: ${ex.title}`" title="Agregar a mi CSS" @click="insert(ex.code)"><Plus class="h-3.5 w-3.5" /></Button>
            </span>
          </div>
          <pre class="overflow-x-auto p-2.5 font-mono text-[11.5px] leading-5 text-fg">{{ ex.code }}</pre>
        </div>
      </div>
    </template>
  </div>
</template>
