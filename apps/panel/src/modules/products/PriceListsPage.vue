<script setup lang="ts">
import { formatCOP } from '@vendeya/shared';
import { Lock, Pencil, Plus, Tags, Trash2 } from 'lucide-vue-next';
import { computed, onMounted, ref } from 'vue';
import PageHeader from '@/components/PageHeader.vue';
import VariantPicker, { type PickedVariant } from '@/components/VariantPicker.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Dialog from '@/components/ui/Dialog.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import { confirm } from '@/composables/useConfirm';
import { notifyError } from '@/lib/notify';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { useUiStore } from '@/stores/ui';
import { priceListsApi, type PriceList, type PriceRow } from './api';

const auth = useAuthStore();
const ui = useUiStore();
const canEdit = computed(() => auth.hasRole('OWNER', 'ADMIN'));
const lists = ref<PriceList[]>([]);
const loading = ref(true);
const selected = ref<PriceList | null>(null);
const prices = ref<PriceRow[]>([]);
const loadingPrices = ref(false);
const dialog = ref(false);
const editing = ref<PriceList | null>(null);
const form = ref({ name: '', code: '' });
const edits = ref<Record<string, number | null>>({});

const maxLists = computed(() => auth.plan?.maxPriceLists ?? null);
const atLimit = computed(() => maxLists.value !== null && lists.value.length >= maxLists.value);

async function load() {
  try {
    lists.value = await priceListsApi.list();
    if (!selected.value) await select(lists.value.find((l) => !l.isDefault) ?? null);
  } catch (e) {
    notifyError(e, 'No pudimos cargar las listas');
  } finally {
    loading.value = false;
  }
}
onMounted(load);

async function select(l: PriceList | null) {
  selected.value = l;
  prices.value = [];
  edits.value = {};
  if (!l) return;
  loadingPrices.value = true;
  try {
    prices.value = await priceListsApi.prices(l.id);
    edits.value = Object.fromEntries(prices.value.map((p) => [p.variantId, p.price]));
  } catch (e) {
    notifyError(e);
  } finally {
    loadingPrices.value = false;
  }
}

function open(l?: PriceList) {
  if (!l && atLimit.value) return ui.showUpgrade({ resource: 'priceLists', feature: 'unlimitedPriceLists', message: `Tu plan permite ${maxLists.value} lista(s) de precios.` });
  editing.value = l ?? null;
  form.value = l ? { name: l.name, code: l.code } : { name: '', code: '' };
  dialog.value = true;
}

async function saveList() {
  const code = form.value.code.trim().toUpperCase();
  if (form.value.name.trim().length < 2 || !/^[A-Z0-9_]{2,20}$/.test(code)) return toast.error('Nombre (2+ letras) y código en MAYÚSCULAS, números o _ (2 a 20)');
  try {
    const body = { name: form.value.name.trim(), code };
    const saved = editing.value ? await priceListsApi.update(editing.value.id, body) : await priceListsApi.create(body);
    dialog.value = false;
    toast.success('Lista guardada');
    await load();
    if (!editing.value) await select(lists.value.find((l) => l.id === saved.id) ?? null);
  } catch (e) {
    notifyError(e, 'No se pudo guardar la lista');
  }
}

async function removeList(l: PriceList) {
  if (!(await confirm({ title: `¿Eliminar la lista “${l.name}”?`, description: 'Los clientes asignados volverán al precio normal.', confirmLabel: 'Eliminar', danger: true }))) return;
  try {
    await priceListsApi.remove(l.id);
    if (selected.value?.id === l.id) selected.value = null;
    await load();
  } catch (e) {
    notifyError(e);
  }
}

function addVariant(v: PickedVariant) {
  if (prices.value.some((p) => p.variantId === v.variantId)) return;
  prices.value = [
    ...prices.value,
    { variantId: v.variantId, priceListId: selected.value!.id, price: v.price, variant: { id: v.variantId, sku: v.sku, title: v.title, price: v.price, product: { name: v.productName } } },
  ];
  edits.value[v.variantId] = v.price;
}

async function savePrices() {
  if (!selected.value) return;
  const items = Object.entries(edits.value)
    .filter(([, p]) => p !== null && p !== undefined && Number(p) >= 0)
    .map(([variantId, price]) => ({ variantId, price: Number(price) }));
  try {
    if (items.length) await priceListsApi.setPrices(selected.value.id, items);
    toast.success('Precios guardados');
    await select(selected.value);
    lists.value = await priceListsApi.list();
  } catch (e) {
    notifyError(e, 'No se pudieron guardar los precios');
  }
}

async function removePrice(row: PriceRow) {
  try {
    if (selected.value) await priceListsApi.removePrice(selected.value.id, row.variantId).catch(() => undefined);
    prices.value = prices.value.filter((p) => p.variantId !== row.variantId);
    delete edits.value[row.variantId];
  } catch (e) {
    notifyError(e);
  }
}
</script>

<template>
  <div class="page-container">
    <PageHeader title="Listas de precios" description="Precios especiales por tipo de cliente (mayorista, VIP, tienda a tienda). Asigna la lista en la ficha del cliente." :back="{ name: 'products' }" back-label="Productos">
      <template v-if="canEdit" #actions>
        <span v-if="maxLists !== null" class="text-sm tabular-nums text-fg-muted">{{ lists.length }} de {{ maxLists }}</span>
        <Button @click="open()"><Lock v-if="atLimit" class="h-4 w-4" /><Plus v-else class="h-4 w-4" /> Nueva lista</Button>
      </template>
    </PageHeader>
    <div v-if="loading" class="grid gap-4 lg:grid-cols-[280px_1fr]"><Skeleton class="h-48" /><Skeleton class="h-48" /></div>
    <div v-else class="grid gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
      <Card :padded="false">
        <ul class="divide-y divide-border">
          <li v-for="l in lists" :key="l.id">
            <button
              type="button"
              :disabled="l.isDefault"
              :class="cn('flex w-full items-center gap-2 px-4 py-3 text-left text-sm', selected?.id === l.id ? 'bg-primary/5' : 'hover:bg-muted/50', l.isDefault && 'cursor-default')"
              @click="select(l)"
            >
              <span class="min-w-0 flex-1">
                <span class="block truncate font-medium text-fg">{{ l.name }}</span>
                <span class="block text-xs text-fg-muted">{{ l.code }} · {{ l.isDefault ? 'precio normal de cada producto' : `${l._count.prices} precio(s)` }}</span>
              </span>
              <Badge v-if="l.isDefault" variant="outline">Principal</Badge>
            </button>
          </li>
        </ul>
      </Card>
      <Card v-if="selected" :title="selected.name" :description="`Código ${selected.code}`" :padded="false">
        <template v-if="canEdit" #actions>
          <Button variant="ghost" size="icon-sm" aria-label="Editar lista" @click="open(selected)"><Pencil class="h-4 w-4" /></Button>
          <Button variant="ghost" size="icon-sm" aria-label="Eliminar lista" @click="removeList(selected)"><Trash2 class="h-4 w-4" /></Button>
        </template>
        <div v-if="canEdit" class="mt-4 border-y border-border p-4"><VariantPicker placeholder="Agregar producto a la lista…" @pick="addVariant" /></div>
        <div v-if="loadingPrices" class="space-y-2 p-4"><Skeleton v-for="i in 3" :key="i" class="h-9" /></div>
        <EmptyState v-else-if="!prices.length" :icon="Tags" title="Sin precios especiales" description="Busca productos arriba para asignarles un precio en esta lista." />
        <ul v-else class="divide-y divide-border">
          <li v-for="p in prices" :key="p.variantId" class="flex flex-wrap items-center gap-3 px-4 py-2.5">
            <span class="min-w-0 flex-1">
              <span class="block truncate text-sm font-medium text-fg">{{ p.variant.product.name }}<span v-if="p.variant.title !== 'Única'" class="text-fg-muted"> · {{ p.variant.title }}</span></span>
              <span class="block text-xs text-fg-muted">{{ p.variant.sku }} · normal {{ formatCOP(p.variant.price) }}</span>
            </span>
            <Input v-model="edits[p.variantId]" type="number" min="0" prefix="$" :aria-label="`Precio en ${selected.name}`" :disabled="!canEdit" class="w-36" />
            <Button v-if="canEdit" variant="ghost" size="icon-sm" :aria-label="`Quitar ${p.variant.product.name}`" @click="removePrice(p)"><Trash2 class="h-4 w-4" /></Button>
          </li>
        </ul>
        <template v-if="canEdit && prices.length" #footer><Button @click="savePrices">Guardar precios</Button></template>
      </Card>
      <Card v-else>
        <EmptyState :icon="Tags" title="Crea tu primera lista" description="Por ejemplo “Mayorista” con precios por debajo del normal.">
          <Button v-if="canEdit" @click="open()"><Plus class="h-4 w-4" /> Nueva lista</Button>
        </EmptyState>
      </Card>
    </div>

    <Dialog v-model:open="dialog" :title="editing ? 'Editar lista' : 'Nueva lista de precios'" size="sm">
      <form id="pl-form" class="space-y-4" @submit.prevent="saveList">
        <FormField label="Nombre" for="pl-name"><Input id="pl-name" v-model="form.name" maxlength="40" placeholder="Mayorista" data-autofocus /></FormField>
        <FormField label="Código" for="pl-code" hint="MAYÚSCULAS, números o guion bajo. Se usa en importaciones."><Input id="pl-code" v-model="form.code" maxlength="20" placeholder="MAYORISTA" /></FormField>
      </form>
      <template #footer>
        <Button variant="outline" @click="dialog = false">Cancelar</Button>
        <Button type="submit" form="pl-form">Guardar</Button>
      </template>
    </Dialog>
  </div>
</template>
