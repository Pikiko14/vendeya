<script setup lang="ts">
import { formatCOP, PRODUCT_STATUSES, SALE_CHANNELS, TAX_CODES, taxCodeFromRate, type ProductStatus, type SaleChannel, type TaxCode } from '@vendeya/shared';
import { ArrowDown, ArrowUp, BookOpenCheck, ImagePlus, Plus, ScanBarcode, Sparkles, Trash2, Wand2, X } from 'lucide-vue-next';
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { z } from 'zod';
import BarcodeScanner from '@/components/BarcodeScanner.vue';
import ChipsInput from '@/components/ChipsInput.vue';
import PageHeader from '@/components/PageHeader.vue';
import Alert from '@/components/ui/Alert.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Checkbox from '@/components/ui/Checkbox.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Switch from '@/components/ui/Switch.vue';
import Textarea from '@/components/ui/Textarea.vue';
import { confirm } from '@/composables/useConfirm';
import { toApiError } from '@/lib/errors';
import { notifyError } from '@/lib/notify';
import { cn, minutesToTime, timeToMinutes } from '@/lib/utils';
import { useAuthStore } from '@/stores/auth';
import { useLocationsStore } from '@/stores/locations';
import { toast } from '@/stores/toast';
import { useUiStore } from '@/stores/ui';
import { useDraftsStore } from '@/stores/drafts';
import {
  attrsKey,
  categoriesApi,
  flattenCategories,
  PRODUCT_STATUS_LABELS,
  priceListsApi,
  productsApi,
  SALE_CHANNEL_LABELS,
  variantMatrix,
  type Attribute,
  type Category,
  type PriceList,
  type Product,
  type ProductImage,
  type ProductInput,
  type SaleUnit,
  type SoldOutBehavior,
  type VariantRow,
} from './api';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const locations = useLocationsStore();
const ui = useUiStore();
const drafts = useDraftsStore();
const aiDraft = ref(false);
const id = computed(() => (route.params.id as string | undefined) ?? null);
const isNew = computed(() => !id.value);
const canEdit = computed(() => auth.hasRole('OWNER', 'ADMIN', 'WAREHOUSE'));

const loading = ref(false);
const saving = ref(false);
const errors = ref<string[]>([]);
const categories = ref<Category[]>([]);
const priceLists = ref<PriceList[]>([]);
const images = ref<ProductImage[]>([]);
const uploading = ref(false);
const generating = ref(false);
const hasAiImages = computed(() => images.value.some((i) => i.aiGenerated));
const scanOpen = ref(false);
const lookupCode = ref('');
const showSaleDates = ref(false);
const basePrice = ref<number | null>(null);
const baseCost = ref<number | null>(null);

interface FormState {
  name: string;
  brand: string;
  categoryId: string | null;
  description: string;
  tags: string[];
  status: ProductStatus;
  onDemandDays: number | null;
  presaleUntil: string;
  taxRate: number;
  taxCode: TaxCode;
  soldOutBehavior: SoldOutBehavior;
  lowStockThreshold: number | null;
  trackLots: boolean;
  channels: SaleChannel[];
  availableDays: number[];
  availableFrom: string;
  availableTo: string;
  locationIds: string[];
  featured: boolean;
  attributes: Attribute[];
  variants: VariantRow[];
  saleUnits: SaleUnit[];
}

const blank = (): FormState => ({
  name: '',
  brand: '',
  categoryId: null,
  description: '',
  tags: [],
  status: 'ACTIVE',
  onDemandDays: null,
  presaleUntil: '',
  taxRate: 0,
  taxCode: 'EXCLUIDO',
  soldOutBehavior: 'SHOW',
  lowStockThreshold: null,
  trackLots: false,
  channels: ['CATALOG', 'BOT', 'B2B'],
  availableDays: [],
  availableFrom: '',
  availableTo: '',
  locationIds: [],
  featured: false,
  attributes: [],
  variants: [{ attributes: {}, price: 0, active: true }],
  saleUnits: [],
});

const form = reactive<FormState>(blank());
/** Precios por lista: priceListId → variantId → precio (string vacío = sin precio especial). */
const listPrices = reactive<Record<string, Record<string, number | null>>>({});
const originalListPrices: Record<string, Record<string, number>> = {};

const isoDate = (d: string | null | undefined) => (d ? d.slice(0, 10) : '');

function fill(p: Product) {
  Object.assign(form, {
    name: p.name,
    brand: p.brand ?? '',
    categoryId: p.categoryId,
    description: p.description ?? '',
    tags: [...p.tags],
    status: p.status,
    onDemandDays: p.onDemandDays,
    presaleUntil: isoDate(p.presaleUntil),
    taxRate: p.taxRate,
    taxCode: p.taxCode ?? taxCodeFromRate(p.taxRate),
    soldOutBehavior: p.soldOutBehavior,
    lowStockThreshold: p.lowStockThreshold,
    trackLots: p.trackLots,
    channels: [...p.channels],
    availableDays: [...p.availableDays],
    availableFrom: p.availableFrom !== null ? minutesToTime(p.availableFrom) : '',
    availableTo: p.availableTo !== null ? minutesToTime(p.availableTo === 1440 ? 0 : p.availableTo) : '',
    locationIds: [...p.locationIds],
    featured: p.featured,
    attributes: (p.attributes ?? []).map((a) => ({ name: a.name, values: [...a.values] })),
    variants: p.variants.map((v) => ({
      id: v.id,
      attributes: (v.attributes ?? {}) as Record<string, string>,
      title: v.title,
      sku: v.sku,
      barcode: v.barcode ?? '',
      price: v.price,
      salePrice: v.salePrice,
      saleStartsAt: isoDate(v.saleStartsAt),
      saleEndsAt: isoDate(v.saleEndsAt),
      cost: v.cost === null || v.cost === undefined ? null : Number(v.cost),
      active: v.active,
    })),
    saleUnits: p.saleUnits.map((u) => ({ ...u, barcode: u.barcode ?? '' })),
  });
  images.value = p.images;
  for (const pl of priceLists.value) {
    listPrices[pl.id] = {};
    originalListPrices[pl.id] = {};
    for (const v of p.variants) {
      const found = v.prices?.find((x) => x.priceListId === pl.id);
      listPrices[pl.id]![v.id] = found ? found.price : null;
      if (found) originalListPrices[pl.id]![v.id] = found.price;
    }
  }
  showSaleDates.value = form.variants.some((v) => v.saleStartsAt || v.saleEndsAt);
}

async function load() {
  loading.value = true;
  try {
    const [cats, pls] = await Promise.all([categoriesApi.tree(), priceListsApi.list(), locations.ensure()]);
    categories.value = cats;
    priceLists.value = pls.filter((p) => !p.isDefault);
    if (id.value) fill(await productsApi.get(id.value));
    else applyDraft();
  } catch (e) {
    notifyError(e, 'No pudimos cargar el producto');
  } finally {
    loading.value = false;
  }
}
onMounted(load);
watch(id, (v, old) => v && v !== old && load());

/** Sugerencia de IA (producto desde foto): se precarga y el usuario la revisa antes de guardar. */
function applyDraft() {
  const d = drafts.takeProduct();
  if (!d) return;
  aiDraft.value = true;
  form.name = d.name;
  form.brand = d.brand ?? '';
  form.description = d.description ?? '';
  if (d.category) {
    const match = flattenCategories(categories.value).find((c) => c.name.toLowerCase() === d.category!.toLowerCase());
    if (match) form.categoryId = match.id;
  }
  if (d.attributes?.length) form.attributes = d.attributes.slice(0, 3).map((a) => ({ name: a.name, values: [...a.values] }));
  if (d.barcode && form.variants.length === 1) form.variants[0]!.barcode = d.barcode;
}

// ── Matriz de atributos → variantes ──
function syncMatrix() {
  const combos = form.attributes.some((a) => a.name.trim() && a.values.length) ? variantMatrix(form.attributes) : [{}];
  const byKey = new Map(form.variants.map((v) => [attrsKey(v.attributes), v]));
  const fallback = form.variants[0];
  form.variants = combos.map(
    (attrs) =>
      byKey.get(attrsKey(attrs)) ?? {
        attributes: attrs,
        price: basePrice.value ?? fallback?.price ?? 0,
        cost: baseCost.value ?? fallback?.cost ?? null,
        active: true,
      },
  );
}
watch(() => JSON.stringify(form.attributes), syncMatrix);

function addAttribute() {
  if (form.attributes.length >= 3) return;
  form.attributes.push({ name: form.attributes.length === 0 ? 'Talla' : form.attributes.length === 1 ? 'Color' : '', values: [] });
}

function applyBase() {
  for (const v of form.variants) {
    if (basePrice.value !== null) v.price = basePrice.value;
    if (baseCost.value !== null) v.cost = baseCost.value;
  }
}

const variantTitle = (v: VariantRow) => Object.values(v.attributes).join(' / ') || 'Única';

// ── Unidades de venta ──
function addSaleUnit() {
  form.saleUnits.push(
    form.saleUnits.length === 0 ? { name: 'Unidad', factor: 1, price: null, barcode: '', isDefault: true } : { name: 'Paca x12', factor: 12, price: null, barcode: '', isDefault: false },
  );
}
function setDefaultUnit(i: number) {
  form.saleUnits.forEach((u, j) => (u.isDefault = i === j));
}

// ── Biblioteca de códigos ──
async function lookup(code = lookupCode.value.trim()) {
  if (!code) return;
  try {
    const g = await productsApi.library(code);
    form.name ||= g.name;
    form.brand ||= g.brand ?? '';
    form.description ||= g.description ?? '';
    if (form.variants.length === 1) form.variants[0]!.barcode = g.barcode;
    toast.success('Encontramos el producto en la biblioteca', 'Completamos nombre, marca y descripción.');
  } catch (e) {
    const err = toApiError(e);
    if (err.status === 404) {
      if (form.variants.length === 1) form.variants[0]!.barcode = code;
      toast.info('No está en la biblioteca', 'Agregamos el código a la variante; completa los datos.');
    } else notifyError(e);
  }
}

// ── Imágenes ──
/** Foto de referencia con IA: queda de portada; usa créditos de IA (plan Distribuidor). */
async function generateAiImage() {
  if (!auth.can('ai')) return ui.showUpgrade({ feature: 'ai' });
  if (!id.value || generating.value) return;
  generating.value = true;
  try {
    const img = await productsApi.aiImage(id.value);
    images.value = [img, ...images.value];
    toast.success('Foto generada', 'Quedó de portada. Es una foto de referencia: cuando puedas, sube la foto real.');
  } catch (err) {
    notifyError(err, 'No se pudo generar la foto');
  } finally {
    generating.value = false;
  }
}

async function onFiles(e: Event) {
  const files = Array.from((e.target as HTMLInputElement).files ?? []);
  (e.target as HTMLInputElement).value = '';
  if (!id.value || !files.length) return;
  uploading.value = true;
  try {
    for (const f of files.slice(0, 10 - images.value.length)) {
      if (f.size > 5 * 1024 * 1024) {
        toast.error(`${f.name} supera 5 MB`);
        continue;
      }
      images.value = [...images.value, await productsApi.addImage(id.value, f)];
    }
  } catch (err) {
    notifyError(err, 'No se pudo subir la imagen');
  } finally {
    uploading.value = false;
  }
}

async function moveImage(i: number, dir: -1 | 1) {
  const j = i + dir;
  if (!id.value || j < 0 || j >= images.value.length) return;
  const next = [...images.value];
  [next[i], next[j]] = [next[j]!, next[i]!];
  images.value = next;
  try {
    await productsApi.reorderImages(id.value, next.map((x) => x.id));
  } catch (e) {
    notifyError(e);
  }
}

const dragFrom = ref<number | null>(null);
async function dropImage(to: number) {
  const from = dragFrom.value;
  dragFrom.value = null;
  if (from === null || from === to || !id.value) return;
  const next = [...images.value];
  const [m] = next.splice(from, 1);
  next.splice(to, 0, m!);
  images.value = next;
  try {
    await productsApi.reorderImages(id.value, next.map((x) => x.id));
  } catch (e) {
    notifyError(e);
  }
}

async function removeImage(img: ProductImage) {
  if (!id.value || !(await confirm({ title: '¿Eliminar esta imagen?', confirmLabel: 'Eliminar', danger: true }))) return;
  try {
    await productsApi.removeImage(id.value, img.id);
    images.value = images.value.filter((x) => x.id !== img.id);
  } catch (e) {
    notifyError(e);
  }
}

// ── Guardar ──
const money = z.number({ invalid_type_error: 'precio inválido' }).int().min(0).max(100_000_000);
const schema = z.object({
  name: z.string().trim().min(2, 'El nombre debe tener al menos 2 caracteres').max(120),
  variants: z
    .array(
      z.object({
        price: money,
        salePrice: money.nullable().optional(),
        cost: money.nullable().optional(),
        sku: z.string().regex(/^[A-Za-z0-9._-]{1,40}$/, 'SKU: solo letras, números, punto, guion y guion bajo').optional(),
        barcode: z.string().regex(/^[0-9A-Za-z-]{4,30}$/, 'Código de barras inválido').optional(),
      }),
    )
    .min(1)
    .max(100, 'Máximo 100 variantes'),
});

const opt = (s: string | null | undefined) => (s && s.trim() ? s.trim() : undefined);
const num = (n: number | null | undefined) => (n === null || n === undefined || Number.isNaN(n) ? null : n);

function payload(): ProductInput {
  return {
    name: form.name.trim(),
    brand: opt(form.brand),
    categoryId: form.categoryId || null,
    description: form.description || undefined,
    tags: form.tags,
    status: form.status,
    onDemandDays: form.status === 'ON_DEMAND' ? num(form.onDemandDays) : null,
    presaleUntil: form.status === 'PRESALE' && form.presaleUntil ? `${form.presaleUntil}T23:59:00-05:00` : null,
    taxRate: taxRateFor(form.taxCode),
    taxCode: form.taxCode,
    soldOutBehavior: form.soldOutBehavior,
    lowStockThreshold: num(form.lowStockThreshold),
    trackLots: form.trackLots,
    channels: form.channels,
    availableDays: form.availableDays,
    availableFrom: form.availableFrom ? timeToMinutes(form.availableFrom) : null,
    availableTo: form.availableTo ? timeToMinutes(form.availableTo) || 1440 : null,
    locationIds: form.locationIds,
    featured: form.featured,
    attributes: form.attributes.filter((a) => a.name.trim() && a.values.length).map((a) => ({ name: a.name.trim(), values: a.values })),
    generateMatrix: false,
    variants: form.variants.map((v) => ({
      ...(v.id ? { id: v.id } : {}),
      attributes: v.attributes,
      sku: opt(v.sku),
      barcode: opt(v.barcode ?? undefined),
      price: Number(v.price),
      salePrice: num(v.salePrice),
      saleStartsAt: v.saleStartsAt ? `${v.saleStartsAt}T00:00:00-05:00` : null,
      saleEndsAt: v.saleEndsAt ? `${v.saleEndsAt}T23:59:59-05:00` : null,
      cost: num(v.cost),
      active: v.active !== false,
    })),
    saleUnits: form.saleUnits.map((u) => ({
      ...(u.id ? { id: u.id } : {}),
      name: u.name.trim(),
      factor: Number(u.factor),
      price: num(u.price),
      barcode: opt(u.barcode ?? undefined),
      isDefault: !!u.isDefault,
    })),
  };
}

function validate(): boolean {
  const body = payload();
  const r = schema.safeParse(body);
  const list: string[] = r.success ? [] : r.error.issues.map((i) => (i.path[0] === 'variants' ? `Variante ${Number(i.path[1]) + 1}: ${i.message}` : i.message));
  form.variants.forEach((v, i) => {
    if (v.salePrice !== null && v.salePrice !== undefined && v.salePrice >= v.price) list.push(`Variante ${i + 1}: la oferta debe ser menor que el precio`);
  });
  if (form.saleUnits.some((u) => !u.name.trim() || !(u.factor >= 1))) list.push('Cada unidad de venta necesita nombre y factor (1 o más)');
  if (form.availableFrom && form.availableTo && timeToMinutes(form.availableTo) !== 0 && timeToMinutes(form.availableTo) <= timeToMinutes(form.availableFrom))
    list.push('La hora final de disponibilidad debe ser posterior a la inicial');
  errors.value = [...new Set(list)];
  if (errors.value.length) window.scrollTo({ top: 0, behavior: 'smooth' });
  return !errors.value.length;
}

async function saveListPrices(product: Product) {
  for (const pl of priceLists.value) {
    const map = listPrices[pl.id] ?? {};
    const toSet: { variantId: string; price: number }[] = [];
    for (const v of product.variants) {
      const val = map[v.id];
      const before = originalListPrices[pl.id]?.[v.id];
      if (val !== null && val !== undefined && val !== before) toSet.push({ variantId: v.id, price: Number(val) });
      else if ((val === null || val === undefined) && before !== undefined) await priceListsApi.removePrice(pl.id, v.id);
    }
    if (toSet.length) await priceListsApi.setPrices(pl.id, toSet);
  }
}

async function save() {
  if (!validate()) return;
  saving.value = true;
  try {
    if (isNew.value) {
      const p = await productsApi.create(payload());
      toast.success('Producto creado', 'Ahora puedes subir sus imágenes.');
      await router.replace({ name: 'product', params: { id: p.id } });
    } else {
      let p = await productsApi.update(id.value!, payload());
      if (priceLists.value.length && auth.hasRole('OWNER', 'ADMIN')) {
        await saveListPrices(p);
        p = await productsApi.get(id.value!);
      }
      fill(p);
      toast.success('Producto guardado');
    }
  } catch (e) {
    const err = toApiError(e);
    errors.value = err.messages;
    notifyError(e, 'No se pudo guardar el producto');
  } finally {
    saving.value = false;
  }
}

async function remove() {
  if (!(await confirm({ title: `¿Eliminar “${form.name}”?`, description: 'Dejará de aparecer en el catálogo. El historial de ventas e inventario se conserva.', confirmLabel: 'Eliminar', danger: true })))
    return;
  try {
    await productsApi.remove(id.value!);
    toast.success('Producto eliminado');
    await router.replace({ name: 'products' });
  } catch (e) {
    notifyError(e);
  }
}

const categoryOptions = computed(() => [{ value: null as string | null, label: 'Sin categoría' }, ...flattenCategories(categories.value).map((c) => ({ value: c.id as string | null, label: c.label }))]);
const statusOptions = PRODUCT_STATUSES.map((s) => ({ value: s, label: PRODUCT_STATUS_LABELS[s] }));
const taxOptions = (Object.keys(TAX_CODES) as TaxCode[]).map((k) => ({ value: k, label: TAX_CODES[k].label }));
/** Tarifa histórica (taxRate) que sigue usando el cálculo de pedidos: IVA o INC incluidos en el precio. */
const taxRateFor = (code: TaxCode) => TAX_CODES[code].rate;
const soldOutOptions = [
  { value: 'SHOW' as const, label: 'Mostrar como agotado' },
  { value: 'HIDE' as const, label: 'Ocultar del catálogo' },
  { value: 'WAITLIST' as const, label: 'Lista de espera (avísame)' },
];
const DAYS = [
  { wd: 1, l: 'L' },
  { wd: 2, l: 'M' },
  { wd: 3, l: 'X' },
  { wd: 4, l: 'J' },
  { wd: 5, l: 'V' },
  { wd: 6, l: 'S' },
  { wd: 0, l: 'D' },
];
const DAY_NAMES = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const toggleIn = <T,>(list: T[], v: T, on: boolean) => (on ? [...new Set([...list, v])] : list.filter((x) => x !== v));
const margin = (v: VariantRow) => (v.cost && v.price ? Math.round(((v.price - v.cost) / v.price) * 100) : null);
</script>

<template>
  <div class="page-container max-w-5xl pb-28">
    <PageHeader :title="isNew ? 'Nuevo producto' : form.name || 'Producto'" :back="{ name: 'products' }" back-label="Productos">
      <template v-if="isNew && auth.can('ai')" #actions>
        <Button variant="outline" size="sm" :to="{ name: 'ai' }"><Sparkles class="h-4 w-4" /> Crear desde foto (IA)</Button>
      </template>
      <template v-else-if="!isNew && canEdit && auth.hasRole('OWNER', 'ADMIN')" #actions>
        <Button variant="outline" size="sm" @click="remove"><Trash2 class="h-4 w-4" /> Eliminar</Button>
      </template>
    </PageHeader>

    <div v-if="loading" class="space-y-4"><Card v-for="i in 3" :key="i"><Skeleton :lines="4" /></Card></div>
    <form v-else class="space-y-6" novalidate @submit.prevent="save">
      <Alert v-if="errors.length" variant="danger" title="Revisa estos datos">
        <ul class="list-disc pl-4">
          <li v-for="e in errors" :key="e">{{ e }}</li>
        </ul>
      </Alert>
      <Alert v-if="!canEdit" variant="info">Tu rol permite ver el producto, no modificarlo.</Alert>
      <Alert v-if="aiDraft" variant="warning" :icon="Sparkles" title="Sugerencia de IA, revisa antes de guardar">Completamos nombre, descripción y variantes a partir de la foto. Agrega precios y verifica los datos.</Alert>

      <fieldset :disabled="!canEdit" class="space-y-6">
        <Card v-if="isNew" title="¿Tiene código de barras?" description="Búscalo en la biblioteca de VendeYa para completar los datos automáticamente.">
          <div class="flex flex-col gap-2 sm:flex-row">
            <Input v-model="lookupCode" placeholder="7702001012345" inputmode="numeric" aria-label="Código de barras" class="sm:max-w-xs" @keydown.enter.prevent="lookup()" />
            <Button variant="outline" @click="lookup()"><BookOpenCheck class="h-4 w-4" /> Buscar en biblioteca</Button>
            <Button variant="ghost" @click="scanOpen = true"><ScanBarcode class="h-4 w-4" /> Escanear</Button>
          </div>
        </Card>

        <Card title="Información básica">
          <div class="grid gap-4 sm:grid-cols-2">
            <FormField label="Nombre" for="p-name" required class="sm:col-span-2">
              <Input id="p-name" v-model="form.name" maxlength="120" placeholder="Ej.: Camiseta oversize algodón" />
            </FormField>
            <FormField label="Marca" for="p-brand">
              <Input id="p-brand" v-model="form.brand" maxlength="60" />
            </FormField>
            <FormField label="Categoría" for="p-cat">
              <Select id="p-cat" v-model="form.categoryId" :options="categoryOptions" />
            </FormField>
            <FormField label="Descripción" for="p-desc" class="sm:col-span-2" hint="Texto plano. Se muestra en el catálogo.">
              <Textarea id="p-desc" v-model="form.description" :rows="4" maxlength="4000" />
            </FormField>
            <FormField label="Etiquetas" for="p-tags" class="sm:col-span-2" hint="Ayudan a la búsqueda del catálogo y del bot. Enter para agregar.">
              <ChipsInput id="p-tags" v-model="form.tags" :max="20" :max-length="30" placeholder="verano, algodón…" />
            </FormField>
          </div>
        </Card>

        <Card title="Imágenes" description="Hasta 10 imágenes (JPG, PNG o WebP de máximo 5 MB). Arrastra para ordenar: la primera es la portada.">
          <p v-if="isNew" class="text-sm text-fg-muted">Guarda el producto para poder subir imágenes.</p>
          <div v-else class="grid grid-cols-3 gap-3 sm:grid-cols-5">
            <div
              v-for="(img, i) in images"
              :key="img.id"
              draggable="true"
              :class="cn('group relative aspect-square overflow-hidden rounded-xl border bg-muted', i === 0 ? 'border-primary ring-1 ring-primary' : 'border-border')"
              @dragstart="dragFrom = i"
              @dragover.prevent
              @drop.prevent="dropImage(i)"
            >
              <img :src="img.thumbUrl ?? img.url ?? ''" :alt="`Imagen ${i + 1} de ${form.name}`" class="h-full w-full object-cover" />
              <span v-if="i === 0" class="absolute left-1.5 top-1.5 rounded bg-primary px-1.5 py-0.5 text-[10px] font-semibold text-primary-fg">Portada</span>
              <span v-if="img.aiGenerated" class="absolute right-1.5 top-1.5 flex items-center gap-0.5 rounded bg-amber-500 px-1.5 py-0.5 text-[10px] font-semibold text-white" title="Foto de referencia generada con IA"><Sparkles class="h-2.5 w-2.5" aria-hidden="true" />IA</span>
              <div class="absolute inset-x-1 bottom-1 flex justify-between opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                <span class="flex gap-1">
                  <button type="button" class="rounded bg-surface/90 p-1 text-fg shadow" :aria-label="`Mover imagen ${i + 1} antes`" @click="moveImage(i, -1)"><ArrowUp class="h-3.5 w-3.5 -rotate-90" /></button>
                  <button type="button" class="rounded bg-surface/90 p-1 text-fg shadow" :aria-label="`Mover imagen ${i + 1} después`" @click="moveImage(i, 1)"><ArrowDown class="h-3.5 w-3.5 -rotate-90" /></button>
                </span>
                <button type="button" class="rounded bg-surface/90 p-1 text-danger shadow" :aria-label="`Eliminar imagen ${i + 1}`" @click="removeImage(img)"><Trash2 class="h-3.5 w-3.5" /></button>
              </div>
            </div>
            <label
              v-if="images.length < 10 && canEdit"
              class="flex aspect-square cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-border text-xs text-fg-muted hover:border-primary hover:text-primary"
            >
              <ImagePlus class="h-5 w-5" aria-hidden="true" />
              {{ uploading ? 'Subiendo…' : 'Agregar' }}
              <input type="file" accept="image/jpeg,image/png,image/webp" multiple class="sr-only" :disabled="uploading" @change="onFiles" />
            </label>
            <button
              v-if="images.length < 10 && canEdit"
              type="button"
              :disabled="generating"
              class="flex aspect-square flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-amber-400/70 bg-amber-50/40 px-2 text-center text-xs text-amber-700 hover:border-amber-500 hover:bg-amber-50 disabled:opacity-60 dark:bg-amber-500/5 dark:text-amber-300"
              :aria-label="auth.can('ai') ? 'Generar foto con IA' : 'Generar foto con IA (plan Distribuidor)'"
              @click="generateAiImage"
            >
              <Sparkles :class="cn('h-5 w-5', generating && 'animate-pulse')" aria-hidden="true" />
              <span class="font-medium">{{ generating ? 'Creando foto…' : 'Generar con IA' }}</span>
              <span class="text-[10px] text-fg-muted">{{ auth.can('ai') ? (generating ? 'Tarda unos segundos' : 'Usa 5 créditos') : 'Plan Distribuidor' }}</span>
            </button>
          </div>
          <p v-if="!isNew && hasAiImages" class="mt-3 flex items-start gap-1.5 text-xs text-fg-muted">
            <Sparkles class="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" aria-hidden="true" />
            Las fotos marcadas con <b>IA</b> son de referencia: se parecen al producto pero no son la foto real. Te recomendamos subir la foto real cuando la tengas.
          </p>
        </Card>

        <Card title="Variantes y precios" description="Define atributos como Talla o Color y generamos todas las combinaciones. Precios en pesos, IVA incluido.">
          <div class="space-y-3">
            <div v-for="(a, i) in form.attributes" :key="i" class="flex flex-col gap-2 rounded-xl border border-border p-3 sm:flex-row sm:items-start">
              <Input v-model="a.name" maxlength="30" placeholder="Atributo (Talla)" :aria-label="`Nombre del atributo ${i + 1}`" class="sm:w-40" />
              <ChipsInput v-model="a.values" :max="30" :max-length="30" placeholder="Valores: S, M, L…" class="flex-1" />
              <Button variant="ghost" size="icon" :aria-label="`Quitar atributo ${a.name}`" @click="form.attributes.splice(i, 1)"><X class="h-4 w-4" /></Button>
            </div>
            <div class="flex flex-wrap items-end gap-3">
              <Button v-if="form.attributes.length < 3" variant="outline" size="sm" @click="addAttribute"><Plus class="h-4 w-4" /> Agregar atributo</Button>
              <div class="ml-auto flex flex-wrap items-end gap-2">
                <FormField label="Precio base" for="p-base"><Input id="p-base" v-model="basePrice" type="number" min="0" prefix="$" class="w-32" /></FormField>
                <FormField label="Costo base" for="p-basecost"><Input id="p-basecost" v-model="baseCost" type="number" min="0" prefix="$" class="w-32" /></FormField>
                <Button variant="secondary" size="sm" class="mb-0.5" @click="applyBase"><Wand2 class="h-4 w-4" /> Aplicar a todas</Button>
              </div>
            </div>
          </div>
          <div class="-mx-5 mt-4 overflow-x-auto border-t border-border">
            <table class="w-full min-w-[760px] text-sm">
              <thead>
                <tr class="text-left text-xs uppercase tracking-wide text-fg-muted">
                  <th class="px-3 py-2 pl-5 font-medium">Variante</th>
                  <th class="px-2 py-2 font-medium">SKU</th>
                  <th class="px-2 py-2 font-medium">Código de barras</th>
                  <th class="px-2 py-2 font-medium">Precio</th>
                  <th class="px-2 py-2 font-medium">Oferta</th>
                  <th v-if="showSaleDates" class="px-2 py-2 font-medium">Vigencia de la oferta</th>
                  <th class="px-2 py-2 font-medium">Costo</th>
                  <th class="px-2 py-2 pr-5 font-medium">Activa</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-border">
                <tr v-for="(v, i) in form.variants" :key="attrsKey(v.attributes)">
                  <td class="px-3 py-2 pl-5 font-medium text-fg">{{ variantTitle(v) }}</td>
                  <td class="px-2 py-2"><Input v-model="v.sku" maxlength="40" placeholder="Automático" :aria-label="`SKU de ${variantTitle(v)}`" class="w-32" /></td>
                  <td class="px-2 py-2"><Input v-model="v.barcode" maxlength="30" inputmode="numeric" :aria-label="`Código de barras de ${variantTitle(v)}`" class="w-36" /></td>
                  <td class="px-2 py-2"><Input v-model="v.price" type="number" min="0" prefix="$" :aria-label="`Precio de ${variantTitle(v)}`" class="w-32" /></td>
                  <td class="px-2 py-2"><Input v-model="v.salePrice" type="number" min="0" prefix="$" :aria-label="`Precio de oferta de ${variantTitle(v)}`" class="w-32" /></td>
                  <td v-if="showSaleDates" class="px-2 py-2">
                    <div class="flex gap-1">
                      <Input v-model="v.saleStartsAt" type="date" :aria-label="`Inicio de la oferta de ${variantTitle(v)}`" class="w-36" />
                      <Input v-model="v.saleEndsAt" type="date" :aria-label="`Fin de la oferta de ${variantTitle(v)}`" class="w-36" />
                    </div>
                  </td>
                  <td class="px-2 py-2">
                    <Input v-model="v.cost" type="number" min="0" prefix="$" :aria-label="`Costo de ${variantTitle(v)}`" class="w-32" />
                    <p v-if="margin(v) !== null" :class="['mt-0.5 text-[11px]', (margin(v) ?? 0) < 0 ? 'text-danger' : 'text-fg-muted']">Margen {{ margin(v) }}%</p>
                  </td>
                  <td class="px-2 py-2 pr-5"><Switch :model-value="v.active !== false" :label="`Variante ${variantTitle(v)} activa`" hide-label @update:model-value="form.variants[i]!.active = $event" /></td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-fg-muted">
            <span>{{ form.variants.length }} variante(s){{ form.variants.length > 100 ? ' — máximo 100' : '' }}. El SKU se genera si lo dejas vacío.</span>
            <button type="button" class="font-medium text-primary hover:underline" @click="showSaleDates = !showSaleDates">{{ showSaleDates ? 'Ocultar' : 'Programar' }} vigencia de ofertas</button>
          </div>
        </Card>

        <Card title="Unidades de venta" description="Vende por unidad, paca, caja o bulto. El precio de la unidad es opcional: si lo dejas vacío se calcula precio × factor.">
          <div v-if="form.saleUnits.length" class="space-y-2">
            <div v-for="(u, i) in form.saleUnits" :key="i" class="grid grid-cols-2 items-end gap-2 rounded-xl border border-border p-3 sm:grid-cols-[1fr_6rem_9rem_9rem_auto_auto]">
              <FormField label="Nombre" :for="`su-n-${i}`"><Input :id="`su-n-${i}`" v-model="u.name" maxlength="30" /></FormField>
              <FormField label="Factor" :for="`su-f-${i}`"><Input :id="`su-f-${i}`" v-model="u.factor" type="number" min="1" max="10000" /></FormField>
              <FormField label="Precio" :for="`su-p-${i}`"><Input :id="`su-p-${i}`" v-model="u.price" type="number" min="0" prefix="$" placeholder="Auto" /></FormField>
              <FormField label="Código" :for="`su-b-${i}`"><Input :id="`su-b-${i}`" v-model="u.barcode" maxlength="30" /></FormField>
              <label class="flex h-9 items-center gap-2 text-sm"><input type="radio" name="default-unit" :checked="u.isDefault" class="accent-[rgb(var(--primary))]" @change="setDefaultUnit(i)" /> Principal</label>
              <Button variant="ghost" size="icon" :aria-label="`Quitar unidad ${u.name}`" @click="form.saleUnits.splice(i, 1)"><Trash2 class="h-4 w-4" /></Button>
              <p v-if="u.factor > 1 && form.variants[0]" class="col-span-full text-xs text-fg-muted">
                {{ u.name }} = {{ u.factor }} unidades · {{ formatCOP(u.price ?? form.variants[0].price * u.factor) }}
              </p>
            </div>
          </div>
          <Button variant="outline" size="sm" :class="form.saleUnits.length ? 'mt-3' : ''" @click="addSaleUnit"><Plus class="h-4 w-4" /> Agregar unidad de venta</Button>
        </Card>

        <Card title="Venta y disponibilidad">
          <div class="grid gap-5 sm:grid-cols-2">
            <FormField label="Estado" for="p-status">
              <Select id="p-status" v-model="form.status" :options="statusOptions" />
            </FormField>
            <FormField v-if="form.status === 'ON_DEMAND'" label="Días de fabricación / entrega" for="p-ondemand">
              <Input id="p-ondemand" v-model="form.onDemandDays" type="number" min="1" max="365" suffix="días" />
            </FormField>
            <FormField v-else-if="form.status === 'PRESALE'" label="Preventa hasta" for="p-presale">
              <Input id="p-presale" v-model="form.presaleUntil" type="date" />
            </FormField>
            <div v-else />
            <FormField label="Impuesto incluido en el precio" for="p-tax" hint="Define cómo se factura ante la DIAN. El precio de venta siempre incluye el impuesto.">
              <Select id="p-tax" v-model="form.taxCode" :options="taxOptions" />
            </FormField>
            <FormField label="Cuando se agote" for="p-soldout">
              <Select id="p-soldout" v-model="form.soldOutBehavior" :options="soldOutOptions" />
            </FormField>
            <FormField label="Alerta de stock bajo (propia)" for="p-low" hint="Vacío = usa el valor general de Ajustes.">
              <Input id="p-low" v-model="form.lowStockThreshold" type="number" min="0" max="10000" suffix="unidades" />
            </FormField>
            <div class="space-y-3 sm:pt-6">
              <Switch id="p-featured" v-model="form.featured" label="Producto destacado" description="Aparece en la sección Destacados del catálogo." />
              <Switch id="p-lots" v-model="form.trackLots" label="Controlar lotes y vencimientos" />
            </div>
            <fieldset class="sm:col-span-2">
              <legend class="mb-1.5 text-[13px] font-medium text-fg">Canales de venta</legend>
              <div class="flex flex-wrap gap-4">
                <Checkbox v-for="c in SALE_CHANNELS" :key="c" :model-value="form.channels.includes(c)" @update:model-value="form.channels = toggleIn(form.channels, c, $event)">
                  {{ SALE_CHANNEL_LABELS[c] }}
                </Checkbox>
              </div>
            </fieldset>
            <fieldset class="sm:col-span-2">
              <legend class="mb-1.5 text-[13px] font-medium text-fg">Días y horas en que se vende</legend>
              <div class="flex flex-wrap items-center gap-3">
                <div class="flex gap-1">
                  <button
                    v-for="d in DAYS"
                    :key="d.wd"
                    type="button"
                    :aria-pressed="form.availableDays.includes(d.wd)"
                    :aria-label="DAY_NAMES[d.wd]"
                    :class="cn('h-9 w-9 rounded-lg text-sm font-medium', form.availableDays.includes(d.wd) ? 'bg-primary text-primary-fg' : 'bg-muted text-fg-muted hover:text-fg')"
                    @click="form.availableDays = toggleIn(form.availableDays, d.wd, !form.availableDays.includes(d.wd))"
                  >
                    {{ d.l }}
                  </button>
                </div>
                <div class="flex items-center gap-2">
                  <Input v-model="form.availableFrom" type="time" aria-label="Disponible desde" class="w-32" />
                  <span class="text-fg-muted">a</span>
                  <Input v-model="form.availableTo" type="time" aria-label="Disponible hasta" class="w-32" />
                </div>
              </div>
              <p class="mt-1 text-xs text-fg-muted">Sin días ni horas = se vende siempre que la sede esté abierta (útil para menús de desayuno o almuerzo).</p>
            </fieldset>
            <fieldset class="sm:col-span-2">
              <legend class="mb-1.5 text-[13px] font-medium text-fg">Sedes donde se vende</legend>
              <div class="flex flex-wrap gap-4">
                <Checkbox v-for="l in locations.list" :key="l.id" :model-value="form.locationIds.includes(l.id)" @update:model-value="form.locationIds = toggleIn(form.locationIds, l.id, $event)">
                  {{ l.name }}
                </Checkbox>
              </div>
              <p class="mt-1 text-xs text-fg-muted">Si no marcas ninguna, se vende en todas las sedes.</p>
            </fieldset>
          </div>
        </Card>

        <Card v-if="!isNew && priceLists.length" title="Precios por lista" description="Precios especiales para mayoristas, clientes VIP, etc. Vacío = usa el precio normal.">
          <div class="-mx-5 overflow-x-auto">
            <table class="w-full min-w-[480px] text-sm">
              <thead>
                <tr class="text-left text-xs uppercase tracking-wide text-fg-muted">
                  <th class="px-5 py-2 font-medium">Variante</th>
                  <th class="px-2 py-2 font-medium">Normal</th>
                  <th v-for="pl in priceLists" :key="pl.id" class="px-2 py-2 font-medium">{{ pl.name }}</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-border">
                <tr v-for="v in form.variants.filter((x) => x.id)" :key="v.id">
                  <td class="px-5 py-2 font-medium">{{ variantTitle(v) }}</td>
                  <td class="px-2 py-2 tabular-nums text-fg-muted">{{ formatCOP(v.price) }}</td>
                  <td v-for="pl in priceLists" :key="pl.id" class="px-2 py-2">
                    <Input v-model="listPrices[pl.id]![v.id!]" type="number" min="0" prefix="$" :aria-label="`Precio ${pl.name} de ${variantTitle(v)}`" :disabled="!auth.hasRole('OWNER', 'ADMIN')" class="w-32" />
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </Card>

        <div v-if="!auth.can('ai')" class="flex items-center gap-3 rounded-xl border border-dashed border-border p-4 text-sm">
          <Sparkles class="h-4 w-4 shrink-0 text-amber-500" aria-hidden="true" />
          <p class="flex-1 text-fg-muted">Genera descripciones y etiquetas con IA a partir de la foto del producto.</p>
          <button type="button" class="font-medium text-primary hover:underline" @click="ui.showUpgrade({ feature: 'ai' })">Subir a Distribuidor</button>
        </div>
      </fieldset>

      <div v-if="canEdit" class="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20 border-t border-border bg-surface/95 px-4 py-3 backdrop-blur md:bottom-0 md:left-auto md:w-[calc(100%-var(--vy-sidebar,16rem))]">
        <div class="mx-auto flex max-w-5xl justify-end gap-2">
          <Button variant="ghost" :to="{ name: 'products' }">Cancelar</Button>
          <Button type="submit" :loading="saving">{{ isNew ? 'Crear producto' : 'Guardar cambios' }}</Button>
        </div>
      </div>
    </form>
    <BarcodeScanner v-model:open="scanOpen" @detected="(c) => ((lookupCode = c), lookup(c))" />
  </div>
</template>
