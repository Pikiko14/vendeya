<script setup lang="ts">
import { FileText, Receipt } from 'lucide-vue-next';
import { cn } from '@/lib/utils';

/** Pestañas de Ventas: Pedidos y Cotizaciones (navegación entre las dos listas). */
defineProps<{ active: 'orders' | 'quotes' }>();
const tabs = [
  { id: 'orders' as const, label: 'Pedidos', to: { name: 'orders' }, icon: Receipt },
  { id: 'quotes' as const, label: 'Cotizaciones', to: { name: 'quotes' }, icon: FileText },
];
</script>

<template>
  <nav class="mb-4 inline-flex rounded-xl border border-border bg-surface p-1" aria-label="Ventas">
    <RouterLink
      v-for="t in tabs"
      :key="t.id"
      :to="t.to"
      :aria-current="active === t.id ? 'page' : undefined"
      :class="cn('inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium', active === t.id ? 'bg-primary text-primary-fg' : 'text-fg-muted hover:text-fg')"
    >
      <component :is="t.icon" class="h-4 w-4" aria-hidden="true" />{{ t.label }}
    </RouterLink>
  </nav>
</template>
