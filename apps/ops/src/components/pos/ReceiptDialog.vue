<script setup lang="ts">
import { Loader2, Mail, MessageCircle, Printer, ShoppingCart } from 'lucide-vue-next';
import { computed, onMounted, ref } from 'vue';
import { errorMessage } from '@/lib/errors';
import { isOnline } from '@/lib/network';
import type { PosSaleRecord } from '@/pos/types';
import { useAuthStore } from '@/stores/auth';
import { usePosStore } from '@/stores/pos';
import { toast } from '@/stores/toast';
import PosModal from './PosModal.vue';
import PosReceipt from './PosReceipt.vue';

/** Vista previa de la tirilla con imprimir (80/58 mm) y envío por correo o WhatsApp. */
const props = defineProps<{ clientId: string; newSale?: boolean }>();
const emit = defineEmits<{ close: [] }>();
const pos = usePosStore();
const auth = useAuthStore();

const WIDTH_KEY = 'vy-pos-receipt-width';
function readWidth(): '80' | '58' {
  try {
    return localStorage.getItem(WIDTH_KEY) === '58' ? '58' : '80';
  } catch {
    return '80';
  }
}
const width = ref<'80' | '58'>(readWidth());
function setWidth(w: '80' | '58') {
  width.value = w;
  try {
    localStorage.setItem(WIDTH_KEY, w);
  } catch {
    /* sin almacenamiento */
  }
}

const localCopy = ref<PosSaleRecord | null>(null);
const sale = computed(() => pos.sales.find((s) => s.clientId === props.clientId) ?? localCopy.value);
onMounted(async () => {
  if (!pos.sales.some((s) => s.clientId === props.clientId)) localCopy.value = (await pos.allLocalSales()).find((s) => s.clientId === props.clientId) ?? null;
  // Si ya está sincronizada pero el documento sigue pendiente, se consulta su estado.
  const s = sale.value;
  if (s?.result && s.document !== 'NONE' && !s.result.document?.cufe && isOnline.value) {
    const next = await pos.refreshDocument(s);
    if (localCopy.value) localCopy.value = next;
  }
});

function print() {
  const html = document.documentElement;
  const style = document.createElement('style');
  style.id = 'pos-page-size';
  style.textContent = `@page { size: ${width.value}mm auto; margin: 0; }`;
  document.getElementById('pos-page-size')?.remove();
  document.head.appendChild(style);
  html.classList.add('pos-printing');
  const done = () => {
    html.classList.remove('pos-printing');
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  window.print();
  // Algunos navegadores no disparan afterprint (p. ej. impresión silenciosa en kiosco).
  setTimeout(done, 60_000);
}

const email = ref('');
const sending = ref<'email' | 'chat' | null>(null);
async function send(kind: 'email' | 'chat') {
  if (!sale.value) return;
  sending.value = kind;
  try {
    await pos.sendReceipt(sale.value, kind === 'email' ? { email: email.value.trim() } : { chat: true });
    toast.success(kind === 'email' ? 'Tirilla enviada por correo' : 'Tirilla enviada por WhatsApp');
  } catch (e) {
    toast.error('No se pudo enviar', errorMessage(e));
  } finally {
    sending.value = null;
  }
}
const canSend = computed(() => isOnline.value && !!sale.value?.result?.saleId);
</script>

<template>
  <PosModal :title="sale ? `Venta ${sale.provisionalNumber}` : 'Tirilla'" size="lg" @close="emit('close')">
    <div v-if="sale" class="grid gap-4 md:grid-cols-[auto_1fr]">
      <div class="mx-auto overflow-hidden rounded-lg border border-border bg-white shadow-card">
        <PosReceipt :sale="sale" :merchant-name="auth.merchantName" :location="pos.catalog?.location ?? null" :footer="pos.settings.receiptFooter" :width="width" />
      </div>
      <div class="space-y-4">
        <div class="rounded-xl p-3 text-sm font-medium" :class="sale.status === 'synced' ? 'bg-success/10 text-success' : sale.status === 'failed' ? 'bg-danger/10 text-danger' : sale.status === 'voided' ? 'bg-muted text-fg-muted' : 'bg-warning/15 text-warning'" role="status">
          <template v-if="sale.status === 'synced'">Sincronizada · venta #{{ sale.result?.orderNumber }}</template>
          <template v-else-if="sale.status === 'failed'">Error al sincronizar: {{ sale.error }}</template>
          <template v-else-if="sale.status === 'voided'">Venta anulada</template>
          <template v-else>Guardada en el equipo · se enviará al haber conexión</template>
        </div>
        <div>
          <p class="label">Ancho del papel</p>
          <div class="grid grid-cols-2 gap-2">
            <button v-for="w in ['80', '58'] as const" :key="w" class="btn border" :class="width === w ? 'border-primary bg-primary/10 text-primary' : 'border-border'" @click="setWidth(w)">{{ w }} mm</button>
          </div>
        </div>
        <button class="btn-primary w-full" data-testid="receipt-print" @click="print"><Printer class="h-5 w-5" /> Imprimir</button>
        <form class="flex gap-2" @submit.prevent="send('email')">
          <input v-model="email" class="input" type="email" required placeholder="correo@cliente.com" aria-label="Correo para enviar la tirilla" />
          <button class="btn-secondary shrink-0" :disabled="!canSend || sending !== null" :title="canSend ? '' : 'Requiere conexión y venta sincronizada'">
            <Loader2 v-if="sending === 'email'" class="h-5 w-5 animate-spin" /><Mail v-else class="h-5 w-5" />
          </button>
        </form>
        <button class="btn-secondary w-full" :disabled="!canSend || !sale.customer || sending !== null" :title="sale.customer ? '' : 'Asigna un cliente con celular'" @click="send('chat')">
          <Loader2 v-if="sending === 'chat'" class="h-5 w-5 animate-spin" /><MessageCircle v-else class="h-5 w-5" /> Enviar por WhatsApp
        </button>
        <p v-if="!canSend" class="text-xs text-fg-muted">Enviar por correo o WhatsApp requiere conexión y que la venta esté sincronizada.</p>
        <button v-if="newSale" class="btn-secondary w-full" autofocus @click="emit('close')"><ShoppingCart class="h-5 w-5" /> Nueva venta</button>
      </div>
    </div>
    <p v-else class="text-fg-muted">No se encontró la venta en este equipo.</p>
  </PosModal>
  <Teleport to="body">
    <div v-if="sale" class="pos-print-root" aria-hidden="true">
      <PosReceipt :sale="sale" :merchant-name="auth.merchantName" :location="pos.catalog?.location ?? null" :footer="pos.settings.receiptFooter" :width="width" />
    </div>
  </Teleport>
</template>
