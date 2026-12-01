<script setup lang="ts">
import { CheckCircle2, CircleDashed, ExternalLink, KeyRound, Monitor, Printer, ScanBarcode, Users, WifiOff } from 'lucide-vue-next';
import { computed, onMounted, ref } from 'vue';
import PageHeader from '@/components/PageHeader.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/stores/auth';
import { useLocationsStore } from '@/stores/locations';
import { EINVOICE_VIEWERS } from '@/modules/einvoicing/api';
import { locationsWithoutRegister, openPosApp, POS_APP_URL, posApi, registerStatus, type PosSettings } from '../api';
import { usePosStore } from '../store';

const auth = useAuthStore();
const store = usePosStore();
const locations = useLocationsStore();
const settings = ref<PosSettings | null>(null);

onMounted(() => {
  if (store.canViewReports) void locations.ensure();
  if (store.canManage) posApi.settings().then((s) => (settings.value = s), () => undefined);
});

const visibleRegisters = computed(() => store.registers.filter((r) => r.active || store.canManage));
const missing = computed(() => (locations.loaded && store.loaded ? locationsWithoutRegister(locations.list, store.registers) : []));
const canSeeInvoicing = computed(() => auth.hasRole(...EINVOICE_VIEWERS));

const checklist = computed(() => {
  const items: { id: string; done: boolean | null; title: string; detail: string; to?: { name: string }; linkLabel?: string }[] = [];
  if (store.canViewReports) {
    items.push({
      id: 'registers',
      done: store.loaded && locations.loaded ? !missing.value.length && store.registers.some((r) => r.active) : null,
      title: 'Una caja por sede',
      detail: missing.value.length ? `Sin caja activa: ${missing.value.map((l) => l.name).join(', ')}.` : 'Cada sede donde vendes en mostrador necesita al menos una caja.',
      to: { name: 'pos-registers' },
      linkLabel: 'Gestionar cajas',
    });
  }
  if (store.canManage) {
    items.push({
      id: 'team',
      done: null,
      title: 'Cajeros con su sede',
      detail: 'Invita a tus cajeros con el rol “Cajero” y asígnales la sede de su caja. No verán costos ni otras áreas del panel.',
      to: { name: 'settings-team' },
      linkLabel: 'Ir a Equipo',
    });
    items.push({
      id: 'pin',
      done: null,
      title: 'PIN de supervisor',
      detail: 'Con tu PIN autorizas descuentos altos y anulaciones desde la caja.',
      to: { name: 'pos-settings' },
      linkLabel: 'Definir mi PIN',
    });
  }
  if (store.canViewReports) {
    items.push({
      id: 'einvoicing',
      done: settings.value?.einvoicingReady ?? null,
      title: 'Documento equivalente POS electrónico (opcional)',
      detail:
        settings.value && !settings.value.einvoicingReady && settings.value.einvoicingIssues?.length
          ? settings.value.einvoicingIssues[0]!
          : 'Si quieres entregar documentos DIAN en mostrador, registra y activa una resolución de numeración tipo “Documento equivalente POS”.',
      ...(canSeeInvoicing.value ? { to: { name: 'einvoicing-resolutions' }, linkLabel: 'Facturación › Resoluciones' } : {}),
    });
  }
  return items;
});
</script>

<template>
  <div>
    <PageHeader title="Punto de venta" description="Vende en mostrador con lector de código de barras, cobra en efectivo, datáfono, Nequi o Bre-B y cuadra la caja al cierre.">
      <template v-if="store.canSell" #actions>
        <Button @click="openPosApp"><ExternalLink class="h-4 w-4" aria-hidden="true" /> Abrir punto de venta</Button>
      </template>
    </PageHeader>

    <Card class="mb-6">
      <div class="flex flex-col gap-4 sm:flex-row sm:items-center">
        <span class="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><Monitor class="h-6 w-6" aria-hidden="true" /></span>
        <div class="min-w-0 flex-1">
          <p class="font-medium text-fg">La caja se abre en una pestaña aparte</p>
          <p class="mt-0.5 text-sm text-fg-muted">
            Úsala en el computador o tableta del mostrador. Ábrela con tu misma cuenta; puedes guardarla como app desde el navegador.
            <span class="break-all text-xs">({{ POS_APP_URL }})</span>
          </p>
        </div>
        <Button v-if="store.canSell" variant="outline" @click="openPosApp"><ExternalLink class="h-4 w-4" aria-hidden="true" /> Abrir caja</Button>
      </div>
      <p v-if="!store.canSell" class="mt-3 text-sm text-fg-muted">Tu rol consulta turnos y reportes; la venta la hacen los cajeros, vendedores y administradores.</p>
    </Card>

    <div class="mb-6 grid gap-4 md:grid-cols-3">
      <Card>
        <WifiOff class="mb-2 h-5 w-5 text-primary" aria-hidden="true" />
        <p class="font-medium text-fg">Funciona sin internet</p>
        <p class="mt-1 text-sm text-fg-muted">
          Si se cae la conexión, la caja sigue vendiendo con el catálogo y los precios guardados en el equipo. Las ventas se sincronizan solas cuando vuelve internet, sin duplicarse.
        </p>
      </Card>
      <Card>
        <ScanBarcode class="mb-2 h-5 w-5 text-primary" aria-hidden="true" />
        <p class="font-medium text-fg">Rápida en mostrador</p>
        <p class="mt-1 text-sm text-fg-muted">Lector de código de barras, búsqueda por nombre o SKU, pago mixto y cálculo del cambio.</p>
      </Card>
      <Card>
        <Printer class="mb-2 h-5 w-5 text-primary" aria-hidden="true" />
        <p class="font-medium text-fg">Arqueo e informe Z</p>
        <p class="mt-1 text-sm text-fg-muted">Abre con base, registra ingresos y retiros, y al cerrar cuenta billetes y monedas. Te mostramos el faltante o sobrante.</p>
      </Card>
    </div>

    <Card v-if="checklist.length" title="Antes de empezar" class="mb-6" :padded="false">
      <ul class="mt-4 divide-y divide-border border-t border-border">
        <li v-for="c in checklist" :key="c.id" class="flex gap-3 px-5 py-3">
          <CheckCircle2 v-if="c.done" class="mt-0.5 h-5 w-5 shrink-0 text-success" aria-label="Listo" />
          <CircleDashed v-else :class="cn('mt-0.5 h-5 w-5 shrink-0', c.done === false ? 'text-warning' : 'text-fg-muted')" :aria-label="c.done === false ? 'Pendiente' : 'Recomendado'" />
          <div class="min-w-0 flex-1">
            <p class="text-sm font-medium text-fg">{{ c.title }}</p>
            <p class="text-sm text-fg-muted">{{ c.detail }}</p>
          </div>
          <RouterLink v-if="c.to" :to="c.to" class="shrink-0 self-center text-sm font-medium text-primary hover:underline">{{ c.linkLabel }}</RouterLink>
        </li>
      </ul>
    </Card>

    <Card title="Estado de las cajas" :padded="false">
      <div v-if="!store.loaded" class="space-y-2 p-5"><Skeleton v-for="i in 3" :key="i" class="h-10" /></div>
      <p v-else-if="store.registersError" class="px-5 py-6 text-sm text-fg-muted">
        No pudimos consultar las cajas. <Button variant="link" size="sm" @click="store.ensure(true)">Reintentar</Button>
      </p>
      <p v-else-if="!visibleRegisters.length" class="px-5 py-6 text-sm text-fg-muted">
        Aún no hay cajas.
        <RouterLink v-if="store.canManage" :to="{ name: 'pos-registers' }" class="font-medium text-primary hover:underline">Crea la primera</RouterLink>
        <span v-else>Pídele al administrador que cree una para tu sede.</span>
      </p>
      <ul v-else class="mt-4 divide-y divide-border border-t border-border">
        <li v-for="r in visibleRegisters" :key="r.id" class="flex items-center gap-3 px-5 py-3">
          <Users v-if="r.openSession" class="h-4 w-4 shrink-0 text-success" aria-hidden="true" />
          <KeyRound v-else class="h-4 w-4 shrink-0 text-fg-muted" aria-hidden="true" />
          <div class="min-w-0 flex-1">
            <p class="truncate text-sm font-medium text-fg">{{ r.name }} <span v-if="r.locationName" class="font-normal text-fg-muted">· {{ r.locationName }}</span></p>
            <p class="truncate text-xs text-fg-muted">{{ registerStatus(r) }}</p>
          </div>
          <Badge :variant="!r.active ? 'default' : r.openSession || r.busy ? 'success' : 'default'">{{ !r.active ? 'Inactiva' : r.openSession || r.busy ? 'Abierta' : 'Cerrada' }}</Badge>
        </li>
      </ul>
    </Card>
  </div>
</template>
