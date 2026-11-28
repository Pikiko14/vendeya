<script setup lang="ts">
import { AlertTriangle, ArrowLeftRight, Boxes, ClipboardCheck, History, PackagePlus, SlidersHorizontal, Truck } from 'lucide-vue-next';
import { computed } from 'vue';
import SectionLayout, { type Section } from '@/components/SectionLayout.vue';
import { useAuthStore } from '@/stores/auth';
import { useLocationsStore } from '@/stores/locations';

const auth = useAuthStore();
void useLocationsStore().ensure();

const sections = computed<Section[]>(() => [
  { name: 'inventory', label: 'Existencias', icon: Boxes },
  { name: 'inventory-movements', label: 'Kardex', icon: History },
  { name: 'inventory-entries', label: 'Entradas', icon: PackagePlus },
  { name: 'inventory-adjustments', label: 'Ajustes', icon: SlidersHorizontal },
  { name: 'inventory-transfers', label: 'Traslados', icon: ArrowLeftRight, locked: !auth.can('transfers') },
  { name: 'inventory-counts', label: 'Conteos', icon: ClipboardCheck, locked: !auth.can('stockCounts') },
  { name: 'inventory-alerts', label: 'Alertas', icon: AlertTriangle },
  { name: 'inventory-suppliers', label: 'Proveedores', icon: Truck },
]);
</script>

<template>
  <SectionLayout title="Inventario" :sections="sections" />
</template>
