<script setup lang="ts">
import { ChevronDown, ChevronRight, ListTree, MoreHorizontal, Pencil, Plus, Power, Search, Trash2 } from 'lucide-vue-next';
import { computed, reactive, ref } from 'vue';
import PageHeader from '@/components/PageHeader.vue';
import Alert from '@/components/ui/Alert.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Checkbox from '@/components/ui/Checkbox.vue';
import Dialog from '@/components/ui/Dialog.vue';
import DropdownItem from '@/components/ui/DropdownItem.vue';
import DropdownMenu from '@/components/ui/DropdownMenu.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Switch from '@/components/ui/Switch.vue';
import { confirm } from '@/composables/useConfirm';
import { notifyError } from '@/lib/notify';
import { cn } from '@/lib/utils';
import { toast } from '@/stores/toast';
import { accountingApi, accountTree, auxiliaryErrors, filterTree, isSubaccount, nextSuffix, type Account, type AccountNode } from '../api';
import { LEVEL_LABELS, levelOf, NATURE_LABELS } from '../labels';
import SearchSelect from '../components/SearchSelect.vue';
import { useAccountingStore } from '../store';

const store = useAccountingStore();
const q = ref('');
const showInactive = ref(false);
const loading = ref(true);
const expanded = ref(new Set<string>());

async function load() {
  loading.value = true;
  await store.ensureAccounts(true);
  loading.value = false;
}
void load();

const tree = computed(() => accountTree(store.accounts.filter((a) => showInactive.value || a.active)));
const searching = computed(() => q.value.trim().length > 0);
const visible = computed<AccountNode[]>(() => {
  if (searching.value) return filterTree(tree.value, q.value);
  const byCode = new Map(tree.value.map((n) => [n.code, n]));
  return tree.value.filter((n) => {
    let p = n.parentCode ? byCode.get(n.parentCode) : undefined;
    while (p) {
      if (!expanded.value.has(p.code)) return false;
      p = p.parentCode ? byCode.get(p.parentCode) : undefined;
    }
    return true;
  });
});
function toggle(code: string) {
  const s = new Set(expanded.value);
  if (s.has(code)) s.delete(code);
  else s.add(code);
  expanded.value = s;
}
const isOpen = (n: AccountNode) => searching.value || expanded.value.has(n.code);
const level = (a: Account) => levelOf(a.code);

// ── Crear auxiliar / editar ──
const dialog = ref(false);
const parent = ref<Account | null>(null);
const editing = ref<Account | null>(null);
/** Abierto desde «Nueva cuenta»: el usuario elige dentro de qué subcuenta va. */
const choosingParent = ref(false);
const parentCode = ref<string | null>(null);
/** Subcuentas activas donde se pueden crear cuentas (6 dígitos). */
const subaccounts = computed(() => store.accounts.filter((a) => isSubaccount(a) && a.active).sort((x, y) => x.code.localeCompare(y.code)));
const parentOptions = computed(() =>
  subaccounts.value.map((a) => ({
    value: a.code,
    label: store.accountantMode ? `${a.code} · ${a.name}` : store.label(a),
    hint: store.accountantMode ? store.label(a) : `${a.code} · ${a.name}`,
  })),
);
/** Sugerencias comunes (solo las que existen en el plan del comercio). */
const COMMON_PARENTS = [
  { code: '111005', friendly: 'Bancos', example: 'tu cuenta de Bancolombia' },
  { code: '112005', friendly: 'Ahorros y billeteras', example: 'el Nequi del negocio' },
  { code: '110505', friendly: 'Caja', example: 'una caja de otra sede' },
  { code: '519595', friendly: 'Gastos diversos', example: 'aseo y cafetería' },
  { code: '233595', friendly: 'Gastos por pagar', example: 'servicios que aún debes' },
  { code: '429595', friendly: 'Otros ingresos', example: 'arriendos que cobras' },
];
const suggestions = computed(() => COMMON_PARENTS.filter((c) => subaccounts.value.some((a) => a.code === c.code)));
function pickParent(code: string | null) {
  parentCode.value = code;
  const sub = code ? subaccounts.value.find((a) => a.code === code) ?? null : null;
  parent.value = sub;
  form.suffix = sub ? nextSuffix(sub.code, store.accounts) : '';
  form.requiresThirdParty = sub?.requiresThirdParty ?? false;
  form.requiresCostCenter = sub?.requiresCostCenter ?? false;
  errors.value = {};
}
function openNew() {
  editing.value = null;
  choosingParent.value = true;
  Object.assign(form, { suffix: '', name: '', requiresThirdParty: false, requiresCostCenter: false });
  pickParent(null);
  dialog.value = true;
}
const form = reactive({ suffix: '', name: '', requiresThirdParty: false, requiresCostCenter: false });
const errors = ref<Record<string, string>>({});
const saving = ref(false);

function openCreate(sub: Account) {
  parent.value = sub;
  parentCode.value = sub.code;
  choosingParent.value = false;
  editing.value = null;
  Object.assign(form, { suffix: nextSuffix(sub.code, store.accounts), name: '', requiresThirdParty: sub.requiresThirdParty, requiresCostCenter: sub.requiresCostCenter });
  errors.value = {};
  dialog.value = true;
}
function openEdit(a: Account) {
  editing.value = a;
  parent.value = null;
  choosingParent.value = false;
  Object.assign(form, { suffix: '', name: a.name, requiresThirdParty: a.requiresThirdParty, requiresCostCenter: a.requiresCostCenter });
  errors.value = {};
  dialog.value = true;
}
async function save() {
  errors.value = auxiliaryErrors(form, parent.value?.code ?? '', editing.value ? [] : store.accounts);
  if (!editing.value && !parent.value) errors.value.parent = 'Elige dentro de qué cuenta va la nueva';
  if (Object.keys(errors.value).length) return;
  saving.value = true;
  try {
    if (editing.value) {
      store.upsertAccount(await accountingApi.updateAccount(editing.value.id, { name: form.name.trim(), requiresThirdParty: form.requiresThirdParty, requiresCostCenter: form.requiresCostCenter }));
      toast.success('Cuenta actualizada');
    } else if (parent.value) {
      const a = await accountingApi.createAccount({
        parentCode: parent.value.code,
        code: form.suffix ? `${parent.value.code}${form.suffix}` : undefined,
        name: form.name.trim(),
        requiresThirdParty: form.requiresThirdParty,
        requiresCostCenter: form.requiresCostCenter,
      });
      store.upsertAccount(a);
      expanded.value = new Set([...expanded.value, ...ancestors(parent.value.code)]);
      toast.success('Cuenta creada', `${a.code} · ${a.name} ya puede recibir movimientos.`);
    }
    dialog.value = false;
  } catch (e) {
    notifyError(e, 'No se pudo guardar la cuenta');
  } finally {
    saving.value = false;
  }
}
function ancestors(code: string): string[] {
  const out: string[] = [];
  let cur = store.accounts.find((a) => a.code === code);
  while (cur) {
    out.push(cur.code);
    cur = cur.parentCode ? store.accounts.find((a) => a.code === cur!.parentCode) : undefined;
  }
  return out;
}

async function setActive(a: Account, active: boolean) {
  if (!active && !(await confirm({ title: `¿Desactivar «${a.name}»?`, description: 'No se borra ni pierde su historia; solo deja de aparecer para nuevos movimientos. Las reglas que la usen quedarán pendientes.', confirmLabel: 'Desactivar' }))) return;
  try {
    store.upsertAccount(await accountingApi.updateAccount(a.id, { active }));
    toast.success(active ? 'Cuenta activada' : 'Cuenta desactivada');
  } catch (e) {
    notifyError(e, 'No se pudo cambiar la cuenta');
  }
}
async function remove(a: Account) {
  if (!(await confirm({ title: `¿Eliminar «${a.name}»?`, description: 'Nunca tuvo movimientos, así que se puede borrar. Esta acción no se puede deshacer.', confirmLabel: 'Eliminar', danger: true }))) return;
  try {
    await accountingApi.deleteAccount(a.id);
    store.removeAccount(a.id);
    toast.success('Cuenta eliminada');
  } catch (e) {
    notifyError(e, 'No se pudo eliminar la cuenta');
  }
}
</script>

<template>
  <div>
    <PageHeader
      title="Plan de cuentas"
      :description="store.accountantMode ? 'PUC (Decreto 2650 de 1993). Solo las auxiliares reciben movimientos.' : 'Las «cajitas» donde se ordena tu dinero, basadas en el PUC colombiano. Viene listo: normalmente no necesitas tocarlo.'"
    >
      <template #actions>
        <Button v-if="store.canManage" data-testid="acc-new-account" :disabled="!subaccounts.length" @click="openNew"><Plus class="h-4 w-4" /> Nueva cuenta</Button>
        <span v-else class="inline-flex flex-col items-end gap-1">
          <Button data-testid="acc-new-account" disabled aria-describedby="acc-new-account-why"><Plus class="h-4 w-4" /> Nueva cuenta</Button>
          <span id="acc-new-account-why" class="text-xs text-fg-muted">Solo el propietario, un administrador o el contador pueden crear cuentas.</span>
        </span>
      </template>
    </PageHeader>
    <Alert v-if="!store.accountantMode" variant="info" class="mb-4">Activa «Modo contador» arriba para ver los códigos PUC y los nombres técnicos.</Alert>

    <Card :padded="false">
      <div class="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center">
        <Input v-model="q" type="search" placeholder="Busca por nombre o código" aria-label="Buscar cuentas" class="sm:max-w-sm">
          <template #leading><Search class="ml-3 h-4 w-4 text-fg-muted" aria-hidden="true" /></template>
        </Input>
        <label class="flex items-center gap-2 text-sm text-fg-muted"><Checkbox id="acc-show-inactive" v-model="showInactive" /> Ver desactivadas</label>
      </div>

      <div v-if="loading && !store.accounts.length" class="space-y-2 p-4"><Skeleton v-for="i in 8" :key="i" class="h-9" /></div>
      <EmptyState v-else-if="!store.accounts.length" :icon="ListTree" title="Tu plan de cuentas aún no está listo" description="Se crea al configurar la contabilidad desde Inicio.">
        <Button variant="outline" :to="{ name: 'accounting' }">Ir a Inicio</Button>
      </EmptyState>
      <EmptyState v-else-if="!visible.length" :icon="Search" title="Sin resultados" description="Prueba con otra palabra o con el código PUC." />
      <ul v-else role="tree" aria-label="Plan de cuentas" class="divide-y divide-border">
        <li
          v-for="n in visible"
          :key="n.id"
          role="treeitem"
          :aria-level="n.depth + 1"
          :aria-expanded="n.childCount ? isOpen(n) : undefined"
          :class="cn('flex items-center gap-2 py-2 pr-3', !n.active && 'opacity-60')"
          :style="{ paddingLeft: `${0.75 + Math.min(n.depth, 5) * 1.1}rem` }"
        >
          <button
            v-if="n.childCount && !searching"
            type="button"
            class="rounded p-0.5 text-fg-muted hover:bg-muted hover:text-fg"
            :aria-label="`${isOpen(n) ? 'Contraer' : 'Expandir'} ${store.label(n)}`"
            @click="toggle(n.code)"
          >
            <ChevronDown v-if="isOpen(n)" class="h-4 w-4" />
            <ChevronRight v-else class="h-4 w-4" />
          </button>
          <span v-else class="w-5" aria-hidden="true" />
          <div class="min-w-0 flex-1">
            <p :class="cn('truncate text-sm', n.depth === 0 ? 'font-semibold' : n.postable ? '' : 'font-medium')">
              <span v-if="store.accountantMode" class="mr-1.5 font-mono text-xs text-fg-muted">{{ n.code }}</span>{{ store.accountantMode ? n.name : store.label(n) }}
            </p>
            <p v-if="store.hint(n)" class="truncate text-xs text-fg-muted">{{ store.hint(n) }}</p>
          </div>
          <div class="hidden shrink-0 flex-wrap items-center justify-end gap-1 sm:flex">
            <Badge v-if="store.accountantMode" variant="outline">{{ LEVEL_LABELS[level(n)] ?? 'Auxiliar' }}</Badge>
            <Badge v-if="store.accountantMode && n.postable" variant="outline">{{ NATURE_LABELS[n.nature]?.technical ?? n.nature }}</Badge>
            <Badge v-if="n.requiresThirdParty" variant="primary">Pide tercero</Badge>
            <Badge v-if="n.requiresCostCenter" variant="primary">Pide centro de costo</Badge>
            <Badge v-if="!n.active" variant="warning">Desactivada</Badge>
          </div>
          <DropdownMenu v-if="store.canManage && (isSubaccount(n) || n.postable)" :label="`Acciones de ${store.label(n)}`">
            <template #trigger>
              <Button variant="ghost" size="icon-sm" :aria-label="`Acciones de ${store.label(n)}`"><MoreHorizontal class="h-4 w-4" /></Button>
            </template>
            <DropdownItem v-if="isSubaccount(n) && n.active" :icon="Plus" @select="openCreate(n)">Crear auxiliar</DropdownItem>
            <DropdownItem v-if="n.postable" :icon="Pencil" @select="openEdit(n)">Renombrar y opciones</DropdownItem>
            <DropdownItem v-if="n.postable" :icon="Power" @select="setActive(n, !n.active)">{{ n.active ? 'Desactivar' : 'Activar' }}</DropdownItem>
            <DropdownItem v-if="n.postable && n.custom && !n.hasMovements" :icon="Trash2" danger @select="remove(n)">Eliminar</DropdownItem>
          </DropdownMenu>
        </li>
      </ul>
    </Card>

    <Dialog
      v-model:open="dialog"
      :title="editing ? 'Editar cuenta' : choosingParent ? 'Nueva cuenta' : 'Crear cuenta auxiliar'"
      :description="editing ? `${editing.code} · ${editing.name}` : !choosingParent && parent ? `Dentro de ${parent.code} · ${parent.name}` : undefined"
    >
      <form id="acc-account-form" class="space-y-4" novalidate @submit.prevent="save">
        <template v-if="!editing && choosingParent">
          <p v-if="!store.accountantMode" class="rounded-lg bg-muted/50 p-3 text-sm text-fg-muted" data-testid="acc-new-account-help">
            Una cuenta es una «cajita» nueva para ordenar tu dinero. Por ejemplo, una cuenta para el Nequi del negocio dentro de «Ahorros y billeteras», o una
            para el aseo y la cafetería dentro de «Gastos diversos».
          </p>
          <p v-else class="text-sm text-fg-muted">Crea una auxiliar (8 dígitos) bajo una subcuenta activa del PUC.</p>
          <FormField label="¿Dentro de qué cuenta va?" for="acc-new-parent" :error="errors.parent" required>
            <SearchSelect
              id="acc-new-parent"
              :model-value="parentCode"
              :options="parentOptions"
              placeholder="Busca por nombre o código (ej.: Bancos, 1110, gastos)"
              aria-label="Cuenta dentro de la que va la nueva"
              :invalid="!!errors.parent"
              @update:model-value="pickParent($event)"
            />
          </FormField>
          <div v-if="suggestions.length" class="flex flex-wrap gap-2" aria-label="Sugerencias comunes">
            <button
              v-for="c in suggestions"
              :key="c.code"
              type="button"
              :class="cn('rounded-full border px-3 py-1 text-xs font-medium transition', parentCode === c.code ? 'border-primary bg-primary/10 text-primary' : 'border-border text-fg-muted hover:border-primary hover:text-fg')"
              :title="`Ej.: ${c.example}`"
              @click="pickParent(c.code)"
            >
              {{ c.friendly }} <span v-if="store.accountantMode" class="font-mono">{{ c.code.slice(0, 4) }}</span>
            </button>
          </div>
        </template>
        <FormField v-if="!editing && parent" label="Código" for="acc-aux-code" :error="errors.suffix" :hint="choosingParent ? `Va dentro de ${parent.code} · ${store.label(parent)}. Te sugerimos el siguiente código libre; puedes cambiar los últimos dígitos.` : 'Lo sugerimos; puedes cambiar los últimos dígitos.'">
          <Input id="acc-aux-code" v-model="form.suffix" :prefix="parent.code" inputmode="numeric" maxlength="2" class="w-40" :invalid="!!errors.suffix" />
        </FormField>
        <FormField label="Nombre" for="acc-aux-name" :error="errors.name" required>
          <Input id="acc-aux-name" v-model="form.name" maxlength="120" placeholder="Ej.: Bancolombia ahorros 1234" :invalid="!!errors.name" />
        </FormField>
        <div class="space-y-3">
          <div>
            <Switch id="acc-aux-tp" v-model="form.requiresThirdParty" label="Exige tercero" />
            <p class="mt-0.5 text-xs text-fg-muted">Cada movimiento debe decir con quién fue (cliente, proveedor, empleado…). Útil para deudas y préstamos.</p>
          </div>
          <div>
            <Switch id="acc-aux-cc" v-model="form.requiresCostCenter" label="Exige centro de costo" />
            <p class="mt-0.5 text-xs text-fg-muted">Cada movimiento debe decir de qué sede o área es. Útil si quieres ver gastos por sede.</p>
          </div>
        </div>
      </form>
      <template #footer>
        <Button variant="ghost" @click="dialog = false">Cancelar</Button>
        <Button type="submit" form="acc-account-form" :loading="saving">Guardar</Button>
      </template>
    </Dialog>
  </div>
</template>
