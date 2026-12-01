<script setup lang="ts">
import { formatCOP, formatDate, formatDateTime, ORDER_STATUS_LABELS, type OrderStatus } from '@vendeya/shared';
import { Download, Megaphone, Plus, ShieldCheck, Trash2, UserX } from 'lucide-vue-next';
import { computed, onMounted, reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import ChipsInput from '@/components/ChipsInput.vue';
import PageHeader from '@/components/PageHeader.vue';
import Alert from '@/components/ui/Alert.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Dialog from '@/components/ui/Dialog.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Switch from '@/components/ui/Switch.vue';
import Textarea from '@/components/ui/Textarea.vue';
import { confirm } from '@/composables/useConfirm';
import { saveJson } from '@/lib/download';
import { notifyError } from '@/lib/notify';
import { cn } from '@/lib/utils';
import CustomerFiscalCard from '@/modules/einvoicing/components/CustomerFiscalCard.vue';
import { useEInvoicingStore } from '@/modules/einvoicing/store';
import { statusVariant } from '@/modules/orders/api';
import { priceListsApi, type PriceList } from '@/modules/products/api';
import { useAuthStore } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { CONSENT_SOURCE_LABELS, currentConsent, customersApi, type Customer } from './api';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const canEdit = computed(() => auth.hasRole('OWNER', 'ADMIN', 'SELLER', 'CHAT_AGENT'));
const isAdmin = computed(() => auth.hasRole('OWNER', 'ADMIN'));
const einv = useEInvoicingStore();
const canEditFiscal = computed(() => canEdit.value || einv.canEmit);
const customer = ref<Customer | null>(null);
const priceLists = ref<PriceList[]>([]);
const saving = ref(false);
const form = reactive({ name: '', phone: '', email: '', document: '', neighborhood: '', priceListId: null as string | null, creditLimit: 0 as number | null, visitDays: [] as number[], tags: [] as string[], notes: '' });

function fill(c: Customer) {
  customer.value = c;
  Object.assign(form, {
    name: c.name,
    phone: c.phone,
    email: c.email ?? '',
    document: '',
    neighborhood: c.neighborhood ?? '',
    priceListId: c.priceListId,
    creditLimit: c.creditLimit,
    visitDays: [...c.visitDays],
    tags: [...c.tags],
    notes: c.notes ?? '',
  });
}

onMounted(async () => {
  try {
    const [c, pl] = await Promise.all([customersApi.get(route.params.id as string), priceListsApi.list().catch(() => [])]);
    fill(c);
    priceLists.value = pl;
  } catch (e) {
    notifyError(e, 'No pudimos cargar el cliente');
  }
});

async function save() {
  if (form.name.trim().length < 2) return toast.error('El nombre es obligatorio');
  saving.value = true;
  try {
    const body = {
      name: form.name.trim(),
      phone: form.phone.trim(),
      ...(form.email.trim() ? { email: form.email.trim() } : {}),
      ...(form.document.trim() ? { document: form.document.trim() } : {}),
      neighborhood: form.neighborhood.trim() || undefined,
      priceListId: form.priceListId || null,
      creditLimit: Number(form.creditLimit) || 0,
      visitDays: form.visitDays,
      tags: form.tags,
      notes: form.notes.trim() || undefined,
    };
    fill(await customersApi.update(customer.value!.id, body));
    toast.success('Cliente actualizado');
  } catch (e) {
    notifyError(e, 'No se pudo guardar');
  } finally {
    saving.value = false;
  }
}

const orderData = computed(() => (customer.value ? currentConsent(customer.value.consents, 'ORDER_DATA') : null));
const marketing = computed(() => (customer.value ? currentConsent(customer.value.consents, 'MARKETING') : null));
async function toggleConsent(type: 'ORDER_DATA' | 'MARKETING', granted: boolean) {
  if (type === 'ORDER_DATA' && !granted && !(await confirm({ title: '¿Registrar revocación?', description: 'El cliente revocó la autorización de tratamiento de datos para pedidos.', confirmLabel: 'Registrar', danger: true }))) return;
  try {
    await customersApi.consent(customer.value!.id, type, granted);
    fill(await customersApi.get(customer.value!.id));
    toast.success('Consentimiento registrado');
  } catch (e) {
    notifyError(e);
  }
}

async function exportData() {
  try {
    saveJson(await customersApi.exportData(customer.value!.id), `datos-cliente-${customer.value!.id.slice(0, 8)}.json`);
    toast.success('Datos exportados', 'Entrégale el archivo al titular por un canal seguro.');
  } catch (e) {
    notifyError(e, 'No se pudo exportar');
  }
}

const anonOpen = ref(false);
const anonConfirm = ref('');
async function anonymize() {
  try {
    await customersApi.anonymize(customer.value!.id);
    anonOpen.value = false;
    toast.success('Cliente anonimizado', 'Sus datos personales se eliminaron; los pedidos se conservan sin identificarlo.');
    await router.replace({ name: 'customers' });
  } catch (e) {
    notifyError(e, 'No se pudo anonimizar');
  }
}

async function remove() {
  if (!(await confirm({ title: `¿Eliminar a ${customer.value?.name}?`, description: 'Se ocultará de la lista. Para borrar sus datos personales usa “Anonimizar”.', confirmLabel: 'Eliminar', danger: true }))) return;
  try {
    await customersApi.remove(customer.value!.id);
    await router.replace({ name: 'customers' });
  } catch (e) {
    notifyError(e);
  }
}

const priceListOptions = computed(() => [{ value: null as string | null, label: 'Precio normal' }, ...priceLists.value.filter((p) => !p.isDefault).map((p) => ({ value: p.id as string | null, label: p.name }))]);
const DAYS = [
  { wd: 1, l: 'L', n: 'lunes' },
  { wd: 2, l: 'M', n: 'martes' },
  { wd: 3, l: 'X', n: 'miércoles' },
  { wd: 4, l: 'J', n: 'jueves' },
  { wd: 5, l: 'V', n: 'viernes' },
  { wd: 6, l: 'S', n: 'sábado' },
  { wd: 0, l: 'D', n: 'domingo' },
];
const toggleDay = (wd: number) => (form.visitDays = form.visitDays.includes(wd) ? form.visitDays.filter((d) => d !== wd) : [...form.visitDays, wd]);
</script>

<template>
  <div class="page-container max-w-6xl">
    <PageHeader :title="customer?.name ?? 'Cliente'" :back="{ name: 'customers' }" back-label="Clientes">
      <template v-if="customer" #actions>
        <Button v-if="canEdit" variant="outline" size="sm" :to="{ name: 'order-new', query: { customerId: customer.id } }"><Plus class="h-4 w-4" /> Nuevo pedido</Button>
        <Button v-if="isAdmin" variant="ghost" size="sm" @click="remove"><Trash2 class="h-4 w-4" /> Eliminar</Button>
      </template>
    </PageHeader>
    <div v-if="!customer" class="grid gap-4 lg:grid-cols-3"><Skeleton class="h-64 lg:col-span-2" /><Skeleton class="h-64" /></div>
    <template v-else>
      <div class="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card><p class="text-xs text-fg-muted">Pedidos</p><p class="mt-1 text-xl font-semibold tabular-nums">{{ customer.ordersCount }}</p></Card>
        <Card><p class="text-xs text-fg-muted">Total comprado</p><p class="mt-1 text-xl font-semibold tabular-nums">{{ formatCOP(customer.totalSpent) }}</p></Card>
        <Card><p class="text-xs text-fg-muted">Ticket promedio</p><p class="mt-1 text-xl font-semibold tabular-nums">{{ formatCOP(customer.avgTicket) }}</p></Card>
        <Card><p class="text-xs text-fg-muted">Última compra</p><p class="mt-1 text-xl font-semibold">{{ customer.lastOrderAt ? formatDate(customer.lastOrderAt) : '—' }}</p></Card>
      </div>
      <div class="grid items-start gap-6 lg:grid-cols-3">
        <div class="min-w-0 space-y-6 lg:col-span-2">
          <form @submit.prevent="save">
            <Card title="Datos del cliente">
              <fieldset :disabled="!canEdit" class="grid gap-4 sm:grid-cols-2">
                <FormField label="Nombre" for="cu-name"><Input id="cu-name" v-model="form.name" maxlength="80" /></FormField>
                <FormField label="Celular" for="cu-phone"><Input id="cu-phone" v-model="form.phone" type="tel" /></FormField>
                <FormField label="Correo" for="cu-email"><Input id="cu-email" v-model="form.email" type="email" maxlength="160" /></FormField>
                <FormField label="Documento" for="cu-doc" :hint="customer.document ? `Registrado: ${customer.document} (cifrado). Escribe uno nuevo para reemplazarlo.` : 'Se guarda cifrado.'">
                  <Input id="cu-doc" v-model="form.document" maxlength="20" autocomplete="off" />
                </FormField>
                <FormField label="Barrio" for="cu-neigh"><Input id="cu-neigh" v-model="form.neighborhood" maxlength="80" /></FormField>
                <FormField label="Lista de precios" for="cu-pl"><Select id="cu-pl" v-model="form.priceListId" :options="priceListOptions" /></FormField>
                <FormField label="Cupo de crédito" for="cu-credit" :hint="form.creditLimit ? formatCOP(form.creditLimit) : 'Sin crédito'"><Input id="cu-credit" v-model="form.creditLimit" type="number" min="0" prefix="$" /></FormField>
                <fieldset>
                  <legend class="mb-1.5 text-[13px] font-medium text-fg">Días de visita (preventa)</legend>
                  <div class="flex gap-1">
                    <button
                      v-for="d in DAYS"
                      :key="d.wd"
                      type="button"
                      :aria-pressed="form.visitDays.includes(d.wd)"
                      :aria-label="d.n"
                      :class="cn('h-9 w-9 rounded-lg text-sm font-medium', form.visitDays.includes(d.wd) ? 'bg-primary text-primary-fg' : 'bg-muted text-fg-muted')"
                      @click="toggleDay(d.wd)"
                    >
                      {{ d.l }}
                    </button>
                  </div>
                </fieldset>
                <FormField label="Etiquetas" for="cu-tags" class="sm:col-span-2"><ChipsInput id="cu-tags" v-model="form.tags" :max="20" :max-length="30" placeholder="mayorista, vip…" /></FormField>
                <FormField label="Notas internas" for="cu-notes" class="sm:col-span-2"><Textarea id="cu-notes" v-model="form.notes" :rows="2" maxlength="1000" /></FormField>
              </fieldset>
              <template v-if="canEdit" #footer><Button type="submit" :loading="saving">Guardar cambios</Button></template>
            </Card>
          </form>

          <Card title="Pedidos recientes" :padded="false">
            <p v-if="!customer.orders.length" class="px-5 py-6 text-sm text-fg-muted">Sin pedidos todavía.</p>
            <ul v-else class="mt-4 divide-y divide-border border-t border-border">
              <li v-for="o in customer.orders" :key="o.id">
                <RouterLink :to="{ name: 'order', params: { id: o.id } }" class="flex items-center gap-3 px-5 py-3 hover:bg-muted/40">
                  <span class="font-semibold">#{{ o.number }}</span>
                  <span class="flex-1 text-sm text-fg-muted">{{ formatDateTime(o.createdAt) }}</span>
                  <Badge :variant="statusVariant(o.status as OrderStatus)">{{ ORDER_STATUS_LABELS[o.status as OrderStatus] ?? o.status }}</Badge>
                  <span class="w-24 text-right font-medium tabular-nums">{{ formatCOP(o.total) }}</span>
                </RouterLink>
              </li>
            </ul>
          </Card>
        </div>

        <div class="min-w-0 space-y-6">
          <CustomerFiscalCard v-if="einv.enabled" :customer-id="customer.id" :customer-name="customer.name" :email="customer.email" :phone="customer.phone" :can-edit="canEditFiscal" />
          <Card title="Consentimientos" description="Ley 1581 de 2012. Cada cambio queda en el historial.">
            <div class="space-y-4">
              <div class="flex items-start justify-between gap-3">
                <div>
                  <p class="flex items-center gap-1.5 text-sm font-medium"><ShieldCheck class="h-4 w-4 text-fg-muted" aria-hidden="true" /> Tratamiento de datos</p>
                  <p class="text-xs text-fg-muted">{{ orderData ? `${orderData.granted ? 'Autorizado' : 'Revocado'} el ${formatDate(orderData.createdAt)} · ${CONSENT_SOURCE_LABELS[orderData.source] ?? orderData.source}` : 'Sin registro' }}</p>
                </div>
                <Switch :model-value="!!orderData?.granted" label="Autorización de tratamiento de datos" hide-label :disabled="!canEdit" @update:model-value="toggleConsent('ORDER_DATA', $event)" />
              </div>
              <div class="flex items-start justify-between gap-3">
                <div>
                  <p class="flex items-center gap-1.5 text-sm font-medium"><Megaphone class="h-4 w-4 text-fg-muted" aria-hidden="true" /> Marketing</p>
                  <p class="text-xs text-fg-muted">{{ marketing ? `${marketing.granted ? 'Aceptó' : 'No acepta'} desde ${formatDate(marketing.createdAt)} · ${CONSENT_SOURCE_LABELS[marketing.source] ?? marketing.source}` : 'Sin registro (no enviar campañas)' }}</p>
                </div>
                <Switch :model-value="!!marketing?.granted" label="Consentimiento de marketing" hide-label :disabled="!canEdit" @update:model-value="toggleConsent('MARKETING', $event)" />
              </div>
            </div>
            <details class="mt-4 text-sm">
              <summary class="cursor-pointer font-medium text-primary">Historial ({{ customer.consents.length }})</summary>
              <ul class="mt-2 space-y-2">
                <li v-for="c in customer.consents" :key="c.id" class="rounded-lg bg-muted/40 p-2 text-xs">
                  <p class="font-medium">{{ c.type === 'MARKETING' ? 'Marketing' : 'Datos' }} · {{ c.granted ? 'otorgado' : 'revocado' }} · {{ formatDateTime(c.createdAt) }}</p>
                  <p class="text-fg-muted">{{ c.text }}</p>
                </li>
              </ul>
            </details>
          </Card>

          <Card v-if="isAdmin" title="Derechos del titular" description="Consulta y supresión de datos (Ley 1581).">
            <div class="space-y-2">
              <Button variant="outline" block @click="exportData"><Download class="h-4 w-4" /> Exportar datos (JSON)</Button>
              <Button variant="danger" block @click="(anonConfirm = ''), (anonOpen = true)"><UserX class="h-4 w-4" /> Anonimizar cliente</Button>
            </div>
          </Card>
        </div>
      </div>
    </template>

    <Dialog v-model:open="anonOpen" title="Anonimizar cliente" size="sm">
      <div class="space-y-4">
        <Alert variant="danger" title="Esta acción no se puede deshacer">Borraremos nombre, celular, correo, documento, direcciones y notas. Los pedidos se conservan para tu contabilidad, sin datos que lo identifiquen.</Alert>
        <FormField label="Escribe ANONIMIZAR para confirmar" for="anon"><Input id="anon" v-model="anonConfirm" autocomplete="off" data-autofocus /></FormField>
      </div>
      <template #footer>
        <Button variant="outline" @click="anonOpen = false">Cancelar</Button>
        <Button variant="danger" :disabled="anonConfirm.trim().toUpperCase() !== 'ANONIMIZAR'" @click="anonymize">Anonimizar definitivamente</Button>
      </template>
    </Dialog>
  </div>
</template>
