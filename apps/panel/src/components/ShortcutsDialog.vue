<script setup lang="ts">
import { computed } from 'vue';
import { useNav } from '@/composables/useNav';
import { isMac } from '@/lib/utils';
import { useUiStore } from '@/stores/ui';
import Dialog from './ui/Dialog.vue';

const ui = useUiStore();
const nav = useNav();
const open = computed({ get: () => ui.shortcutsOpen, set: (v: boolean) => (ui.shortcutsOpen = v) });

const general = [
  { keys: [isMac ? '⌘' : 'Ctrl', 'K'], label: 'Búsqueda global' },
  { keys: ['/'], label: 'Abrir búsqueda' },
  { keys: ['?'], label: 'Ver atajos de teclado' },
  { keys: ['['], label: 'Contraer o expandir la barra lateral' },
  { keys: ['Esc'], label: 'Cerrar diálogos' },
];
const go = computed(() => nav.items.value.filter((i) => i.shortcut).map((i) => ({ keys: ['G', i.shortcut!.toUpperCase()], label: `Ir a ${i.label}` })));
</script>

<template>
  <Dialog v-model:open="open" title="Atajos de teclado" size="sm">
    <div class="space-y-5">
      <section v-for="block in [{ t: 'General', items: general }, { t: 'Navegación', items: go }]" :key="block.t">
        <h3 class="mb-2 text-xs font-medium uppercase tracking-wide text-fg-muted">{{ block.t }}</h3>
        <ul class="divide-y divide-border">
          <li v-for="s in block.items" :key="s.label" class="flex items-center justify-between py-2 text-sm">
            <span class="text-fg">{{ s.label }}</span>
            <span class="flex gap-1"><kbd v-for="k in s.keys" :key="k" class="kbd">{{ k }}</kbd></span>
          </li>
        </ul>
      </section>
    </div>
  </Dialog>
</template>
