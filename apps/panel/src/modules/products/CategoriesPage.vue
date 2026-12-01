<script setup lang="ts">
import { CornerDownRight, FolderTree, ImagePlus, Pencil, Plus, Trash2 } from 'lucide-vue-next';
import { computed, onMounted, ref } from 'vue';
import PageHeader from '@/components/PageHeader.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Dialog from '@/components/ui/Dialog.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import { confirm } from '@/composables/useConfirm';
import { notifyError } from '@/lib/notify';
import { useAuthStore } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { CATEGORY_EDITOR_ROLES, categoriesApi, flattenCategories, type Category, type CategoryImage } from './api';
import CategoryImageDialog from './CategoryImageDialog.vue';
import CategoryThumb from './CategoryThumb.vue';

const auth = useAuthStore();
const canEdit = computed(() => auth.hasRole(...CATEGORY_EDITOR_ROLES));
const tree = ref<Category[]>([]);
const loading = ref(true);
const dialog = ref(false);
const editing = ref<Category | null>(null);
const form = ref<{ name: string; parentId: string | null; sortOrder: number }>({ name: '', parentId: null, sortOrder: 0 });
const saving = ref(false);

async function load() {
  try {
    tree.value = await categoriesApi.tree();
  } catch (e) {
    notifyError(e, 'No pudimos cargar las categorías');
  } finally {
    loading.value = false;
  }
}
onMounted(load);

const flat = computed(() => {
  const walk = (list: Category[], depth: number): { c: Category; depth: number }[] => list.flatMap((c) => [{ c, depth }, ...walk(c.children, depth + 1)]);
  return walk(tree.value, 0);
});

/** Ids de la categoría y sus descendientes (no pueden ser su propio padre). */
function descendants(c: Category): string[] {
  return [c.id, ...c.children.flatMap(descendants)];
}

const parentOptions = computed(() => {
  const blocked = editing.value ? descendants(editing.value) : [];
  return [
    { value: null as string | null, label: 'Ninguna (categoría principal)' },
    ...flattenCategories(tree.value)
      .filter((c) => !blocked.includes(c.id))
      .map((c) => ({ value: c.id as string | null, label: c.label })),
  ];
});

function open(c?: Category, parentId: string | null = null) {
  editing.value = c ?? null;
  form.value = c ? { name: c.name, parentId: c.parentId, sortOrder: c.sortOrder } : { name: '', parentId, sortOrder: 0 };
  dialog.value = true;
}

async function save() {
  if (form.value.name.trim().length < 1) return toast.error('Escribe el nombre de la categoría');
  saving.value = true;
  try {
    const body = { name: form.value.name.trim(), parentId: form.value.parentId, sortOrder: Number(form.value.sortOrder) || 0 };
    if (editing.value) await categoriesApi.update(editing.value.id, body);
    else await categoriesApi.create(body);
    dialog.value = false;
    toast.success(editing.value ? 'Categoría actualizada' : 'Categoría creada');
    await load();
  } catch (e) {
    notifyError(e, 'No se pudo guardar la categoría');
  } finally {
    saving.value = false;
  }
}

// ── Imagen de la categoría ──
const imageDialog = ref(false);
const imageFor = ref<Category | null>(null);
function openImage(c: Category) {
  imageFor.value = c;
  imageDialog.value = true;
}
/** Actualiza la categoría en el árbol sin recargar todo. */
function patchImage(id: string, img: CategoryImage | null) {
  const walk = (list: Category[]): boolean =>
    list.some((c) => {
      if (c.id !== id) return walk(c.children);
      c.imageUrl = img?.imageUrl ?? null;
      c.imageThumbUrl = img?.imageThumbUrl ?? null;
      c.imageBlur = img?.imageBlur ?? null;
      return true;
    });
  walk(tree.value);
}
function onImageSaved(img: CategoryImage) {
  if (imageFor.value) patchImage(imageFor.value.id, img);
  toast.success('Imagen de la categoría actualizada');
}
function onImageRemoved() {
  if (imageFor.value) patchImage(imageFor.value.id, null);
  toast.success('Imagen quitada');
}

async function remove(c: Category) {
  const n = c._count.products;
  const ok = await confirm({
    title: `¿Eliminar “${c.name}”?`,
    description: n ? `Tiene ${n} producto(s); quedarán sin categoría. Las subcategorías pasan a la categoría superior.` : 'Las subcategorías pasan a la categoría superior.',
    confirmLabel: 'Eliminar',
    danger: true,
  });
  if (!ok) return;
  try {
    await categoriesApi.remove(c.id);
    toast.success('Categoría eliminada');
    await load();
  } catch (e) {
    notifyError(e);
  }
}
</script>

<template>
  <div class="page-container max-w-3xl">
    <PageHeader title="Categorías" description="Organiza tu catálogo. Puedes anidar subcategorías (Ropa › Camisetas) y ponerle una imagen a cada una." :back="{ name: 'products' }" back-label="Productos">
      <template v-if="canEdit" #actions><Button @click="open()"><Plus class="h-4 w-4" /> Nueva categoría</Button></template>
    </PageHeader>
    <Card :padded="false">
      <div v-if="loading" class="space-y-2 p-5"><Skeleton v-for="i in 5" :key="i" class="h-9" /></div>
      <EmptyState v-else-if="!flat.length" :icon="FolderTree" title="Sin categorías" description="Crea categorías para que tus clientes encuentren rápido lo que buscan.">
        <Button v-if="canEdit" @click="open()"><Plus class="h-4 w-4" /> Crear categoría</Button>
      </EmptyState>
      <ul v-else class="divide-y divide-border">
        <li v-for="{ c, depth } in flat" :key="c.id" class="group flex items-center gap-2 px-5 py-2.5" :style="{ paddingLeft: `${1.25 + depth * 1.5}rem` }">
          <CornerDownRight v-if="depth" class="h-3.5 w-3.5 shrink-0 text-fg-muted" aria-hidden="true" />
          <CategoryThumb :category="c" :can-edit="canEdit" @edit="openImage(c)" />
          <span class="flex-1 truncate text-sm font-medium text-fg">{{ c.name }}</span>
          <span class="text-xs tabular-nums text-fg-muted">{{ c._count.products }} producto(s)</span>
          <template v-if="canEdit">
            <Button variant="ghost" size="icon-sm" :aria-label="`Agregar subcategoría a ${c.name}`" @click="open(undefined, c.id)"><Plus class="h-4 w-4" /></Button>
            <Button variant="ghost" size="icon-sm" :aria-label="`Imagen de ${c.name}`" title="Imagen" @click="openImage(c)"><ImagePlus class="h-4 w-4" /></Button>
            <Button variant="ghost" size="icon-sm" :aria-label="`Editar ${c.name}`" @click="open(c)"><Pencil class="h-4 w-4" /></Button>
            <Button v-if="auth.hasRole('OWNER', 'ADMIN')" variant="ghost" size="icon-sm" :aria-label="`Eliminar ${c.name}`" @click="remove(c)"><Trash2 class="h-4 w-4" /></Button>
          </template>
        </li>
      </ul>
    </Card>

    <CategoryImageDialog v-if="canEdit" v-model:open="imageDialog" :category="imageFor" @saved="onImageSaved" @removed="onImageRemoved" />

    <Dialog v-model:open="dialog" :title="editing ? 'Editar categoría' : 'Nueva categoría'" size="sm">
      <form id="cat-form" class="space-y-4" @submit.prevent="save">
        <FormField label="Nombre" for="cat-name" required><Input id="cat-name" v-model="form.name" maxlength="60" data-autofocus /></FormField>
        <FormField label="Categoría superior" for="cat-parent"><Select id="cat-parent" v-model="form.parentId" :options="parentOptions" /></FormField>
        <FormField label="Orden" for="cat-order" hint="Menor número aparece primero."><Input id="cat-order" v-model="form.sortOrder" type="number" min="0" max="10000" class="w-28" /></FormField>
      </form>
      <template #footer>
        <Button variant="outline" @click="dialog = false">Cancelar</Button>
        <Button type="submit" form="cat-form" :loading="saving">Guardar</Button>
      </template>
    </Dialog>
  </div>
</template>
