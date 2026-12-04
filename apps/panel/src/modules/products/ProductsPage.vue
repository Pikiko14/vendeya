<script setup lang="ts">
import { formatCOP, PRODUCT_STATUSES, type ProductStatus } from '@vendeya/shared';
import { Download, FileSpreadsheet, FolderTree, Package, Plus, ScanBarcode, Search, Sparkles, Star, Tags } from 'lucide-vue-next';
import { computed, onMounted, ref } from 'vue';
import BarcodeScanner from '@/components/BarcodeScanner.vue';
import PageHeader from '@/components/PageHeader.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import Input from '@/components/ui/Input.vue';
import Pagination from '@/components/ui/Pagination.vue';
import Select from '@/components/ui/Select.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Table from '@/components/ui/Table.vue';
import { usePaged } from '@/composables/usePaged';
import { downloadFile } from '@/lib/download';
import { notifyError } from '@/lib/notify';
import { confirm } from '@/composables/useConfirm';
import { useAuthStore } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { useUiStore } from '@/stores/ui';
import { categoriesApi, flattenCategories, PRODUCT_STATUS_LABELS, productsApi, type Category } from './api';

const auth = useAuthStore();
const ui = useUiStore();
const aiBusy = ref(false);

/** Fotos con IA para todos los productos sin foto (en segundo plano). */
async function generateMissingPhotos() {
  if (!auth.can('ai')) return ui.showUpgrade({ feature: 'ai' });
  const ok = await confirm({
    title: '¿Generar fotos con IA?',
    description: 'Creamos una foto de referencia para cada producto que todavía no tiene foto (hasta 200 por vez). Cada foto usa 5 créditos de IA. Se hace en segundo plano: puedes seguir trabajando y las fotos van apareciendo.',
    confirmLabel: 'Generar fotos',
  });
  if (!ok) return;
  aiBusy.value = true;
  try {
    const r = await productsApi.aiImagesBulk();
    if (!r.queued) toast.info(r.message ?? 'Todos tus productos ya tienen foto.');
    else toast.success(`Generando ${r.queued} foto(s)`, r.message ?? `Usará ${r.credits} créditos. Recarga la lista en unos minutos para verlas.`);
  } catch (e) {
    notifyError(e, 'No se pudieron generar las fotos');
  } finally {
    aiBusy.value = false;
  }
}
const canEdit = computed(() => auth.hasRole('OWNER', 'ADMIN', 'WAREHOUSE'));
const categories = ref<Category[]>([]);
const scanning = ref(false);
const exporting = ref(false);

const list = usePaged(productsApi.list, { categoryId: '', status: '', barcode: '', sort: 'updatedAt' }, { errorTitle: 'No pudimos cargar los productos' });

onMounted(async () => {
  categories.value = await categoriesApi.tree().catch(() => []);
});

const categoryOptions = computed(() => [{ value: '', label: 'Todas las categorías' }, ...flattenCategories(categories.value).map((c) => ({ value: c.id, label: c.label }))]);
const statusOptions = [{ value: '', label: 'Todos los estados' }, ...PRODUCT_STATUSES.map((s) => ({ value: s as string, label: PRODUCT_STATUS_LABELS[s] }))];
const sortOptions = [
  { value: 'updatedAt', label: 'Recientes' },
  { value: 'name', label: 'Nombre (A–Z)' },
  { value: 'createdAt', label: 'Creación' },
];

const statusVariant = (s: ProductStatus) => (s === 'ACTIVE' ? 'success' : s === 'HIDDEN' ? 'default' : s === 'SOLD_OUT' ? 'danger' : 'warning');
const stockOf = (p: { variants: { available: number }[] }) => p.variants.reduce((s, v) => s + v.available, 0);

async function exportExcel() {
  exporting.value = true;
  try {
    await downloadFile('/products/export', 'productos.xlsx');
  } catch (e) {
    notifyError(e, 'No se pudo exportar');
  } finally {
    exporting.value = false;
  }
}

function onScan(code: string) {
  list.q.value = '';
  list.filters.barcode = code;
}
</script>

<template>
  <div class="page-container">
    <PageHeader title="Productos" description="Tu catálogo: variantes, precios, unidades de venta e imágenes.">
      <template #actions>
        <Button variant="outline" :to="{ name: 'categories' }"><FolderTree class="h-4 w-4" /> <span class="hidden sm:inline">Categorías</span></Button>
        <Button variant="outline" :to="{ name: 'price-lists' }"><Tags class="h-4 w-4" /> <span class="hidden sm:inline">Listas de precios</span></Button>
        <Button v-if="canEdit" variant="outline" :loading="aiBusy" :title="auth.can('ai') ? 'Fotos de referencia para los productos sin foto' : 'Disponible en el plan Distribuidor'" @click="generateMissingPhotos"><Sparkles class="h-4 w-4 text-amber-500" /> <span class="hidden sm:inline">Fotos con IA</span></Button>
        <Button v-if="canEdit" variant="outline" :to="{ name: 'products-import' }"><FileSpreadsheet class="h-4 w-4" /> <span class="hidden sm:inline">Importar</span></Button>
        <Button v-if="auth.hasRole('OWNER', 'ADMIN')" variant="outline" :loading="exporting" @click="exportExcel"><Download class="h-4 w-4" /> <span class="hidden sm:inline">Exportar</span></Button>
        <Button v-if="canEdit" :to="{ name: 'product-new' }"><Plus class="h-4 w-4" /> Nuevo producto</Button>
      </template>
    </PageHeader>

    <Card :padded="false">
      <div class="flex flex-col gap-2 border-b border-border p-4 lg:flex-row lg:items-center">
        <Input v-model="list.q.value" type="search" placeholder="Buscar por nombre, marca, SKU o etiqueta" aria-label="Buscar productos" class="lg:max-w-sm">
          <template #leading><Search class="ml-3 h-4 w-4 text-fg-muted" aria-hidden="true" /></template>
        </Input>
        <div class="grid grid-cols-2 gap-2 sm:flex">
          <Select v-model="list.filters.categoryId" :options="categoryOptions" aria-label="Categoría" class="sm:w-48" />
          <Select v-model="list.filters.status" :options="statusOptions" aria-label="Estado" class="sm:w-40" />
          <Select v-model="list.filters.sort" :options="sortOptions" aria-label="Ordenar" class="sm:w-36" />
          <Button variant="outline" aria-label="Buscar por código de barras" @click="scanning = true"><ScanBarcode class="h-4 w-4" /> <span class="sm:hidden">Escanear</span></Button>
        </div>
      </div>
      <div v-if="list.filters.barcode" class="flex items-center gap-2 border-b border-border px-4 py-2 text-sm">
        <span class="text-fg-muted">Código de barras:</span> <Badge>{{ list.filters.barcode }}</Badge>
        <button type="button" class="text-primary hover:underline" @click="list.filters.barcode = ''">Quitar</button>
      </div>

      <div v-if="!list.loaded.value" class="space-y-3 p-4"><Skeleton v-for="i in 6" :key="i" class="h-12" /></div>
      <EmptyState
        v-else-if="!list.items.value.length"
        :icon="Package"
        :title="list.q.value || list.filters.categoryId || list.filters.status || list.filters.barcode ? 'Sin resultados' : 'Aún no tienes productos'"
        :description="list.q.value || list.filters.status ? 'Prueba con otra búsqueda o quita los filtros.' : 'Crea tu primer producto o impórtalos desde Excel.'"
      >
        <template v-if="canEdit && !list.q.value">
          <Button :to="{ name: 'product-new' }"><Plus class="h-4 w-4" /> Crear producto</Button>
          <Button variant="outline" :to="{ name: 'products-import' }"><FileSpreadsheet class="h-4 w-4" /> Importar Excel</Button>
        </template>
      </EmptyState>
      <template v-else>
        <Table caption="Productos" :class="['hidden md:block', list.loading.value && 'opacity-60']">
          <thead>
            <tr>
              <th>Producto</th>
              <th>Categoría</th>
              <th>Variantes</th>
              <th class="text-right">Precio</th>
              <th class="text-right">Disponible</th>
              <th>Estado</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="p in list.items.value" :key="p.id" class="cursor-pointer" @click="$router.push({ name: 'product', params: { id: p.id } })">
              <td>
                <RouterLink :to="{ name: 'product', params: { id: p.id } }" class="flex items-center gap-3" @click.stop>
                  <img v-if="p.thumbUrl" :src="p.thumbUrl" :alt="p.name" class="h-10 w-10 shrink-0 rounded-lg object-cover" loading="lazy" />
                  <span v-else class="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-muted text-fg-muted"><Package class="h-4 w-4" /></span>
                  <span class="min-w-0">
                    <span class="flex items-center gap-1.5 font-medium text-fg">{{ p.name }} <Star v-if="p.featured" class="h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-label="Destacado" /></span>
                    <span class="block text-xs text-fg-muted">{{ p.brand ?? p.variants[0]?.sku }}</span>
                  </span>
                </RouterLink>
              </td>
              <td class="text-fg-muted">{{ p.category?.name ?? '—' }}</td>
              <td class="text-fg-muted">{{ p.variants.length }}</td>
              <td class="text-right tabular-nums">{{ p.variants.length > 1 ? 'Desde ' : '' }}{{ formatCOP(p.priceFrom) }}</td>
              <td :class="['text-right tabular-nums', stockOf(p) <= 0 ? 'text-danger' : '']">{{ stockOf(p).toLocaleString('es-CO') }}</td>
              <td><Badge :variant="statusVariant(p.status)" dot>{{ PRODUCT_STATUS_LABELS[p.status] }}</Badge></td>
            </tr>
          </tbody>
        </Table>
        <ul class="divide-y divide-border md:hidden">
          <li v-for="p in list.items.value" :key="p.id">
            <RouterLink :to="{ name: 'product', params: { id: p.id } }" class="flex items-center gap-3 p-4">
              <img v-if="p.thumbUrl" :src="p.thumbUrl" :alt="p.name" class="h-12 w-12 shrink-0 rounded-lg object-cover" loading="lazy" />
              <span v-else class="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-muted text-fg-muted"><Package class="h-5 w-5" /></span>
              <span class="min-w-0 flex-1">
                <span class="block truncate font-medium text-fg">{{ p.name }}</span>
                <span class="block text-xs text-fg-muted">{{ p.variants.length }} variante(s) · {{ stockOf(p).toLocaleString('es-CO') }} disp.</span>
              </span>
              <span class="text-right">
                <span class="block text-sm font-medium tabular-nums text-fg">{{ formatCOP(p.priceFrom) }}</span>
                <Badge :variant="statusVariant(p.status)" class="mt-1">{{ PRODUCT_STATUS_LABELS[p.status] }}</Badge>
              </span>
            </RouterLink>
          </li>
        </ul>
        <div class="border-t border-border px-4">
          <Pagination v-model="list.page.value" :pages="list.pages.value" :total="list.total.value" :page-size="list.pageSize" />
        </div>
      </template>
    </Card>
    <BarcodeScanner v-model:open="scanning" @detected="onScan" />
  </div>
</template>
