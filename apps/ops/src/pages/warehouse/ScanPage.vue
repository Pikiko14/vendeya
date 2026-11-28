<script setup lang="ts">
import { formatCOP } from '@vendeya/shared';
import { Loader2, PackageX, WifiOff } from 'lucide-vue-next';
import { ref } from 'vue';
import BarcodeScanner from '@/components/BarcodeScanner.vue';
import PageHeader from '@/components/PageHeader.vue';
import { http } from '@/lib/api';
import { errorMessage, toApiError } from '@/lib/errors';
import { isOnline } from '@/lib/network';
import { useDataStore } from '@/stores/data';

interface Lookup {
  variant: {
    id: string;
    sku: string;
    title: string;
    barcode: string | null;
    price?: number;
    product: { id: string; name: string };
    stockLevels?: Array<{ locationId: string; onHand: number; reserved: number }>;
  };
  saleUnit: { id: string; name: string; factor: number } | null;
  offline?: boolean;
}

const data = useDataStore();
const loading = ref(false);
const code = ref<string | null>(null);
const result = ref<Lookup | null>(null);
const notFound = ref(false);
const error = ref<string | null>(null);

/** Búsqueda sin conexión en el catálogo local (sin stock en vivo). */
function localLookup(c: string): Lookup | null {
  for (const p of data.products) {
    for (const v of p.variants) {
      if (v.barcode === c || v.sku.toLowerCase() === c.toLowerCase()) {
        return { variant: { id: v.id, sku: v.sku, title: v.title, barcode: v.barcode, price: v.price, product: { id: p.id, name: p.name } }, saleUnit: null, offline: true };
      }
    }
    const su = p.saleUnits.find((s) => s.barcode === c);
    const v = p.variants[0];
    if (su && v) {
      return { variant: { id: v.id, sku: v.sku, title: v.title, barcode: v.barcode, price: v.price, product: { id: p.id, name: p.name } }, saleUnit: { id: su.id, name: su.name, factor: su.factor }, offline: true };
    }
  }
  return null;
}

async function lookup(c: string) {
  code.value = c;
  result.value = null;
  notFound.value = false;
  error.value = null;
  if (!isOnline.value) {
    result.value = localLookup(c);
    notFound.value = !result.value;
    return;
  }
  loading.value = true;
  try {
    result.value = await http.get<Lookup>('/inventory/lookup', { params: { code: c } });
  } catch (e) {
    const err = toApiError(e);
    if (err.status === 404) notFound.value = true;
    else if (err.status === 0) {
      result.value = localLookup(c);
      notFound.value = !result.value;
    } else error.value = errorMessage(e);
  } finally {
    loading.value = false;
  }
}

function locName(id: string) {
  return data.locationById.get(id)?.name ?? 'Sede';
}
</script>

<template>
  <div class="page space-y-4">
    <PageHeader title="Escanear" subtitle="Consulta stock por código de barras o SKU" back="/bodega" />
    <BarcodeScanner @detected="lookup" />

    <div v-if="loading" class="card flex items-center justify-center gap-2 p-6 text-fg-muted"><Loader2 class="h-5 w-5 animate-spin" /> Buscando {{ code }}…</div>
    <div v-else-if="notFound" class="card flex flex-col items-center p-6 text-center">
      <PackageX class="mb-2 h-10 w-10 text-fg-muted" />
      <p class="font-semibold">No encontramos el código {{ code }}</p>
      <p class="text-sm text-fg-muted">Revisa el código o búscalo por SKU.</p>
    </div>
    <p v-else-if="error" class="rounded-xl bg-danger/10 p-3 text-sm text-danger" role="alert">{{ error }}</p>
    <section v-else-if="result" class="card p-4" aria-live="polite">
      <p class="text-lg font-bold leading-tight">{{ result.variant.product.name }}</p>
      <p class="text-sm text-fg-muted">
        <span v-if="result.variant.title !== 'Única'">{{ result.variant.title }} · </span>SKU {{ result.variant.sku }}<span v-if="result.variant.barcode"> · {{ result.variant.barcode }}</span>
      </p>
      <p v-if="result.saleUnit" class="mt-1 text-sm">Código de <strong>{{ result.saleUnit.name }}</strong> ({{ result.saleUnit.factor }} unidades)</p>
      <p v-if="result.variant.price" class="mt-1 font-semibold">{{ formatCOP(result.variant.price) }}</p>
      <div v-if="result.offline" class="mt-3 flex items-center gap-2 rounded-xl bg-warning/15 p-3 text-sm text-warning"><WifiOff class="h-4 w-4 shrink-0" /> Sin conexión: el stock por sede se ve al reconectar.</div>
      <table v-else-if="result.variant.stockLevels?.length" class="mt-3 w-full text-sm">
        <thead>
          <tr class="text-left text-fg-muted">
            <th class="py-1 font-medium">Sede</th>
            <th class="py-1 text-right font-medium">Físico</th>
            <th class="py-1 text-right font-medium">Reserv.</th>
            <th class="py-1 text-right font-medium">Disp.</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="s in result.variant.stockLevels" :key="s.locationId" class="border-t border-border">
            <td class="py-2">{{ locName(s.locationId) }}</td>
            <td class="py-2 text-right tabular-nums">{{ s.onHand }}</td>
            <td class="py-2 text-right tabular-nums">{{ s.reserved }}</td>
            <td class="py-2 text-right text-base font-bold tabular-nums" :class="s.onHand - s.reserved <= 0 ? 'text-danger' : ''">{{ s.onHand - s.reserved }}</td>
          </tr>
        </tbody>
      </table>
      <p v-else class="mt-3 text-sm text-fg-muted">Sin stock registrado en tus sedes.</p>
    </section>
  </div>
</template>
