<script setup lang="ts">
import { computed, nextTick, ref, watch, type Component } from 'vue';
import { useRouter, type RouteLocationRaw } from 'vue-router';
import { CornerDownLeft, Lock, Moon, Search, Sun } from 'lucide-vue-next';
import { useFocusTrap } from '@/composables/useFocusTrap';
import { useNav } from '@/composables/useNav';
import { cn, isMac } from '@/lib/utils';
import { useUiStore } from '@/stores/ui';

interface Entry {
  id: string;
  group: string;
  label: string;
  icon: Component;
  hint?: string;
  locked?: boolean;
  keywords: string;
  to?: RouteLocationRaw;
  run?: () => void | Promise<void>;
}

const ui = useUiStore();
const router = useRouter();
const nav = useNav();
const query = ref('');
const active = ref(0);
const panel = ref<HTMLElement | null>(null);
const listEl = ref<HTMLElement | null>(null);
const open = computed({ get: () => ui.commandOpen, set: (v: boolean) => (ui.commandOpen = v) });

useFocusTrap(panel, open, () => (open.value = false));

const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

const entries = computed<Entry[]>(() => [
  ...nav.items.value.map((i) => ({
    id: `nav-${i.id}`,
    group: 'Ir a',
    label: i.label,
    icon: i.icon,
    hint: i.shortcut ? `G ${i.shortcut.toUpperCase()}` : undefined,
    locked: i.locked,
    keywords: normalize([i.label, ...(i.keywords ?? [])].join(' ')),
    to: i.to,
  })),
  ...nav.actions.value.map((a) => ({
    id: `act-${a.id}`,
    group: 'Acciones',
    label: a.label,
    icon: a.icon,
    keywords: normalize([a.label, ...(a.keywords ?? [])].join(' ')),
    to: a.to,
    run: a.run,
  })),
  {
    id: 'theme',
    group: 'Preferencias',
    label: ui.isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro',
    icon: ui.isDark ? Sun : Moon,
    keywords: 'tema modo oscuro claro dark light apariencia',
    run: () => ui.toggleTheme(),
  },
]);

const filtered = computed(() => {
  const q = normalize(query.value.trim());
  if (!q) return entries.value;
  const terms = q.split(/\s+/);
  return entries.value.filter((e) => terms.every((t) => e.keywords.includes(t)));
});

const groups = computed(() => {
  const map = new Map<string, Entry[]>();
  for (const e of filtered.value) map.set(e.group, [...(map.get(e.group) ?? []), e]);
  return [...map.entries()];
});

watch(query, () => (active.value = 0));
watch(open, (v) => {
  if (v) {
    query.value = '';
    active.value = 0;
  }
});

async function select(e: Entry | undefined) {
  if (!e) return;
  open.value = false;
  if (e.to) await router.push(e.to);
  await e.run?.();
}

async function onKey(ev: KeyboardEvent) {
  const n = filtered.value.length;
  if (ev.key === 'ArrowDown') {
    ev.preventDefault();
    active.value = (active.value + 1) % Math.max(n, 1);
  } else if (ev.key === 'ArrowUp') {
    ev.preventDefault();
    active.value = (active.value - 1 + n) % Math.max(n, 1);
  } else if (ev.key === 'Enter') {
    ev.preventDefault();
    await select(filtered.value[active.value]);
    return;
  } else return;
  await nextTick();
  listEl.value?.querySelector(`[data-index="${active.value}"]`)?.scrollIntoView({ block: 'nearest' });
}

const indexOf = (e: Entry) => filtered.value.indexOf(e);
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="fixed inset-0 z-[55]">
      <div class="absolute inset-0 bg-slate-950/50 backdrop-blur-[2px] animate-fade-in" aria-hidden="true" @click="open = false" />
      <div class="absolute inset-x-0 top-0 flex justify-center p-3 pt-[12vh] sm:p-4 sm:pt-[14vh]">
        <div
          ref="panel"
          role="dialog"
          aria-modal="true"
          aria-label="Búsqueda global"
          class="w-full max-w-xl overflow-hidden rounded-2xl border border-border bg-surface shadow-pop animate-zoom-in"
        >
          <div class="flex items-center gap-3 border-b border-border px-4">
            <Search class="h-4 w-4 shrink-0 text-fg-muted" aria-hidden="true" />
            <input
              v-model="query"
              data-autofocus
              type="text"
              role="combobox"
              aria-expanded="true"
              aria-controls="command-list"
              :aria-activedescendant="filtered[active] ? `cmd-${filtered[active]!.id}` : undefined"
              placeholder="Busca páginas y acciones…"
              class="h-12 w-full bg-transparent text-sm text-fg placeholder:text-fg-muted focus:outline-none"
              @keydown="onKey"
            />
            <span class="kbd hidden sm:inline-flex">Esc</span>
          </div>
          <div id="command-list" ref="listEl" role="listbox" class="max-h-[50vh] overflow-y-auto p-2">
            <p v-if="!filtered.length" class="px-3 py-8 text-center text-sm text-fg-muted">Sin resultados para “{{ query }}”.</p>
            <div v-for="[group, list] in groups" :key="group" class="mb-1" role="group" :aria-label="group">
              <p class="px-3 pb-1 pt-2 text-[11px] font-medium uppercase tracking-wide text-fg-muted">{{ group }}</p>
              <button
                v-for="e in list"
                :id="`cmd-${e.id}`"
                :key="e.id"
                type="button"
                role="option"
                :data-index="indexOf(e)"
                :aria-selected="indexOf(e) === active"
                :class="cn('flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm', indexOf(e) === active ? 'bg-muted text-fg' : 'text-fg')"
                @mousemove="active = indexOf(e)"
                @click="select(e)"
              >
                <component :is="e.icon" class="h-4 w-4 shrink-0 text-fg-muted" aria-hidden="true" />
                <span class="flex-1 truncate">{{ e.label }}</span>
                <Lock v-if="e.locked" class="h-3.5 w-3.5 text-fg-muted" aria-label="Requiere mejorar el plan" />
                <span v-if="e.hint" class="kbd">{{ e.hint }}</span>
                <CornerDownLeft v-if="indexOf(e) === active" class="h-3.5 w-3.5 text-fg-muted" aria-hidden="true" />
              </button>
            </div>
          </div>
          <div class="hidden items-center gap-4 border-t border-border px-4 py-2 text-xs text-fg-muted sm:flex">
            <span><span class="kbd">↑</span> <span class="kbd">↓</span> navegar</span>
            <span><span class="kbd">↵</span> abrir</span>
            <span class="ml-auto"><span class="kbd">{{ isMac ? '⌘' : 'Ctrl' }}</span> <span class="kbd">K</span> abrir o cerrar</span>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>
