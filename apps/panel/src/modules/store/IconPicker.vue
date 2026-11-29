<script setup lang="ts">
import { resolveIcon, STORE_ICONS, type StoreIcon } from '@vendeya/shared';
import { Ban, ChevronDown, Search } from 'lucide-vue-next';
import { computed, nextTick, ref, useId } from 'vue';
import Input from '@/components/ui/Input.vue';
import { cn } from '@/lib/utils';
import { ICON_COMPONENTS } from './iconComponents';
import { filterIcons } from './iconSearch';

/**
 * Selector de ícono: cuadrícula con búsqueda (nombre o palabras en español) de la lista blanca
 * `STORE_ICONS`. `allowNone` agrega la opción «Sin ícono» (valor null).
 */
const model = defineModel<string | null | undefined>();
const props = withDefaults(defineProps<{ label: string; allowNone?: boolean; dataField?: string; compact?: boolean }>(), { allowNone: true });

const open = ref(false);
const q = ref('');
const id = useId();
const searchRef = ref<InstanceType<typeof Input> | null>(null);
const current = computed<StoreIcon | null>(() => resolveIcon(model.value ?? null));
const list = computed(() => filterIcons(q.value, STORE_ICONS));

async function toggle() {
  open.value = !open.value;
  if (open.value) {
    q.value = '';
    await nextTick();
    searchRef.value?.focus();
  }
}
function choose(v: StoreIcon | null) {
  model.value = v;
  open.value = false;
}
function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    e.stopPropagation();
    open.value = false;
  }
}
</script>

<template>
  <div class="relative" @keydown="onKey">
    <button
      type="button"
      :data-field="dataField"
      :aria-expanded="open"
      :aria-controls="`${id}-grid`"
      :aria-label="`${props.label}: ${current ?? 'sin ícono'}`"
      :class="cn('inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface text-sm text-fg shadow-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', compact ? 'h-9 px-2' : 'h-9 px-2.5')"
      @click="toggle"
    >
      <component :is="ICON_COMPONENTS[current]" v-if="current" class="h-4 w-4" aria-hidden="true" />
      <Ban v-else class="h-4 w-4 text-fg-muted" aria-hidden="true" />
      <span v-if="!compact" class="max-w-[8rem] truncate text-xs text-fg-muted">{{ current ?? 'Sin ícono' }}</span>
      <ChevronDown class="h-3.5 w-3.5 text-fg-muted" aria-hidden="true" />
    </button>
    <div v-if="open" :id="`${id}-grid`" class="absolute left-0 z-30 mt-1 w-[18rem] rounded-xl border border-border bg-surface p-2 shadow-pop" role="dialog" :aria-label="props.label">
      <div class="relative mb-2">
        <Search class="pointer-events-none absolute left-2.5 top-1/2 z-[1] h-3.5 w-3.5 -translate-y-1/2 text-fg-muted" aria-hidden="true" />
        <Input ref="searchRef" v-model="q" type="search" placeholder="Buscar: envío, regalo, café…" aria-label="Buscar ícono" class="[&_input]:pl-8" />
      </div>
      <div class="grid max-h-56 grid-cols-7 gap-1 overflow-y-auto" role="listbox" :aria-label="props.label">
        <button
          v-if="allowNone"
          type="button"
          role="option"
          :aria-selected="!current"
          title="Sin ícono"
          aria-label="Sin ícono"
          :class="cn('flex h-8 w-8 items-center justify-center rounded-md border text-fg-muted', !current ? 'border-primary bg-primary/10 text-primary' : 'border-transparent hover:bg-muted')"
          @click="choose(null)"
        >
          <Ban class="h-4 w-4" />
        </button>
        <button
          v-for="ic in list"
          :key="ic"
          type="button"
          role="option"
          :aria-selected="current === ic"
          :title="ic"
          :aria-label="ic"
          :class="cn('flex h-8 w-8 items-center justify-center rounded-md border', current === ic ? 'border-primary bg-primary/10 text-primary' : 'border-transparent text-fg hover:bg-muted')"
          @click="choose(ic)"
        >
          <component :is="ICON_COMPONENTS[ic]" class="h-4 w-4" />
        </button>
      </div>
      <p v-if="!list.length" class="px-1 py-3 text-center text-xs text-fg-muted">No encontramos íconos con «{{ q }}».</p>
    </div>
  </div>
</template>
