<script setup lang="ts">
import { CheckCircle2, Download, FileSpreadsheet, Upload, XCircle } from 'lucide-vue-next';
import { ref } from 'vue';
import PageHeader from '@/components/PageHeader.vue';
import Alert from '@/components/ui/Alert.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Table from '@/components/ui/Table.vue';
import { downloadFile } from '@/lib/download';
import { notifyError } from '@/lib/notify';
import { toast } from '@/stores/toast';
import { productsApi, type ImportResult } from './api';

const file = ref<File | null>(null);
const result = ref<ImportResult | null>(null);
const busy = ref(false);
const dragging = ref(false);

function setFile(f: File | undefined) {
  result.value = null;
  if (!f) return;
  if (!/\.xlsx$/i.test(f.name)) return toast.error('El archivo debe ser Excel (.xlsx)');
  if (f.size > 5 * 1024 * 1024) return toast.error('El archivo supera 5 MB');
  file.value = f;
  void run(true);
}

async function run(dryRun: boolean) {
  if (!file.value) return;
  busy.value = true;
  try {
    result.value = await productsApi.importFile(file.value, dryRun);
    if (!dryRun && result.value.valid) toast.success(`Importamos ${result.value.created} producto(s)`);
  } catch (e) {
    notifyError(e, 'No se pudo procesar el archivo');
  } finally {
    busy.value = false;
  }
}

async function template() {
  try {
    await downloadFile('/products/import/template', 'plantilla-productos.xlsx');
  } catch (e) {
    notifyError(e);
  }
}
</script>

<template>
  <div class="page-container max-w-4xl space-y-6">
    <PageHeader title="Importar productos desde Excel" description="Carga cientos de productos de una vez. Primero revisamos el archivo y te mostramos los errores por fila; nada se guarda hasta que confirmes." :back="{ name: 'products' }" back-label="Productos" />

    <Card>
      <ol class="grid gap-4 sm:grid-cols-3">
        <li class="rounded-xl border border-border p-4">
          <p class="text-xs font-semibold text-primary">Paso 1</p>
          <p class="mt-1 font-medium text-fg">Descarga la plantilla</p>
          <p class="mt-1 text-sm text-fg-muted">Columnas: Nombre, Precio, SKU, Código de barras, Atributos (Talla:M;Color:Rojo), IVA…</p>
          <Button variant="outline" size="sm" class="mt-3" @click="template"><Download class="h-4 w-4" /> Plantilla .xlsx</Button>
        </li>
        <li class="rounded-xl border border-border p-4">
          <p class="text-xs font-semibold text-primary">Paso 2</p>
          <p class="mt-1 font-medium text-fg">Sube tu archivo</p>
          <p class="mt-1 text-sm text-fg-muted">Revisamos cada fila sin guardar nada (máximo 5 MB).</p>
        </li>
        <li class="rounded-xl border border-border p-4">
          <p class="text-xs font-semibold text-primary">Paso 3</p>
          <p class="mt-1 font-medium text-fg">Confirma la importación</p>
          <p class="mt-1 text-sm text-fg-muted">Si no hay errores, crea los productos con sus variantes.</p>
        </li>
      </ol>
    </Card>

    <label
      :class="[
        'flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed p-10 text-center transition-colors',
        dragging ? 'border-primary bg-primary/5' : 'border-border bg-surface hover:border-primary/60',
      ]"
      @dragover.prevent="dragging = true"
      @dragleave="dragging = false"
      @drop.prevent="(dragging = false), setFile($event.dataTransfer?.files[0])"
    >
      <FileSpreadsheet class="h-8 w-8 text-success" aria-hidden="true" />
      <span class="font-medium text-fg">{{ file ? file.name : 'Arrastra tu Excel aquí o haz clic para elegirlo' }}</span>
      <span class="text-sm text-fg-muted">Solo archivos .xlsx</span>
      <input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" class="sr-only" @change="setFile(($event.target as HTMLInputElement).files?.[0])" />
    </label>

    <p v-if="busy" class="text-center text-sm text-fg-muted" role="status">Procesando archivo…</p>

    <template v-if="result && !busy">
      <Alert v-if="!result.dryRun && result.valid" variant="success" :icon="CheckCircle2" title="Importación completada">
        Creamos {{ result.created }} producto(s).
        <RouterLink :to="{ name: 'products' }" class="font-medium text-primary hover:underline">Ver productos</RouterLink>
      </Alert>
      <Alert v-if="!result.dryRun && result.valid" variant="info" data-testid="import-initial-tip">
        ¿Ya tienes esta mercancía en tu local? Cárgala como
        <RouterLink :to="{ name: 'inventory-adjustments', query: { tipo: 'inicial' } }" class="font-medium text-primary hover:underline">inventario inicial</RouterLink>
        con su costo: así tu inventario y tu contabilidad empiezan con lo que de verdad tienes.
      </Alert>
      <Alert v-else-if="result.valid" variant="success" :icon="CheckCircle2" title="El archivo está listo">
        Encontramos {{ result.products }} producto(s) sin errores.
        <template #action><Button @click="run(false)"><Upload class="h-4 w-4" /> Importar {{ result.products }} producto(s)</Button></template>
      </Alert>
      <Card v-else :padded="false">
        <template #header>
          <div class="flex items-center gap-2">
            <XCircle class="h-5 w-5 text-danger" aria-hidden="true" />
            <h2 class="text-[15px] font-semibold text-fg">{{ result.errors.length }} fila(s) con errores</h2>
          </div>
        </template>
        <p class="px-5 pt-1 text-sm text-fg-muted">Corrige el archivo y vuelve a subirlo. No se guardó nada.</p>
        <Table caption="Errores de importación" class="mt-3">
          <thead>
            <tr>
              <th class="w-24">Fila</th>
              <th>Errores</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="e in result.errors" :key="e.row">
              <td class="tabular-nums">{{ e.row }}</td>
              <td>
                <ul class="list-disc pl-4 text-danger">
                  <li v-for="m in e.errors" :key="m">{{ m }}</li>
                </ul>
              </td>
            </tr>
          </tbody>
        </Table>
      </Card>
    </template>
  </div>
</template>
