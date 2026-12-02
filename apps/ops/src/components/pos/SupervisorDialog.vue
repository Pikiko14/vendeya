<script setup lang="ts">
import { formatCOP } from '@vendeya/shared';
import { Loader2, ShieldCheck, WifiOff } from 'lucide-vue-next';
import { ref } from 'vue';
import { errorMessage } from '@/lib/errors';
import { isOnline } from '@/lib/network';
import { usePosStore } from '@/stores/pos';
import PosModal from './PosModal.vue';

/** Aprobación del supervisor (correo + PIN → token firmado por el API). Solo en línea. */
const props = defineProps<{ action: 'discount' | 'void' | 'cash_close_diff'; amount: number; saleClientId?: string; reason?: string }>();
const emit = defineEmits<{ close: []; approved: [token: string] }>();
const pos = usePosStore();
const email = ref('');
const pin = ref('');
const loading = ref(false);
const error = ref<string | null>(null);

async function submit() {
  error.value = null;
  loading.value = true;
  try {
    const token = await pos.requestApproval({ userEmail: email.value.trim(), pin: pin.value, action: props.action, amount: props.amount, saleClientId: props.saleClientId });
    pin.value = '';
    emit('approved', token);
  } catch (e) {
    const code = (e as { code?: string })?.code;
    error.value =
      code === 'SUPERVISOR_DENIED' || code === 'INVALID_PIN'
        ? 'El correo o el PIN no coinciden. Revisa e intenta de nuevo.'
        : code === 'PIN_LOCKED' || (e as { status?: number })?.status === 423
          ? 'El PIN quedó bloqueado por varios intentos fallidos. Espera unos minutos o pide a otro supervisor.'
          : code === 'RATE_LIMITED'
            ? 'Demasiados intentos seguidos. Espera unos minutos antes de volver a intentarlo.'
            : errorMessage(e);
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <PosModal title="Aprobación del supervisor" size="sm" @close="emit('close')">
    <form class="space-y-4" @submit.prevent="submit">
      <p class="text-sm text-fg-muted">
        {{ action === 'discount' ? `Descuento de ${formatCOP(amount)}` : action === 'void' ? `Anulación por ${formatCOP(amount)}` : `Cierre de caja con diferencia de ${formatCOP(amount)}` }}<template v-if="reason">: {{ reason }}</template>. Un supervisor debe autorizar con su correo y PIN.
      </p>
      <p v-if="!isOnline" class="flex items-center gap-2 rounded-xl bg-warning/15 p-3 text-sm font-medium text-warning"><WifiOff class="h-4 w-4" /> Sin conexión no se puede aprobar.</p>
      <div>
        <label class="label" for="sup-email">Correo del supervisor</label>
        <input id="sup-email" v-model="email" class="input" type="email" autocomplete="off" required />
      </div>
      <div>
        <label class="label" for="sup-pin">PIN</label>
        <input id="sup-pin" v-model="pin" class="input text-center text-2xl tracking-[0.4em]" type="password" inputmode="numeric" autocomplete="off" minlength="4" maxlength="12" required />
      </div>
      <p v-if="error" class="rounded-xl bg-danger/10 p-3 text-sm font-medium text-danger" role="alert">{{ error }}</p>
      <button class="btn-primary w-full" :disabled="loading || !isOnline">
        <Loader2 v-if="loading" class="h-5 w-5 animate-spin" /><ShieldCheck v-else class="h-5 w-5" /> Aprobar
      </button>
    </form>
  </PosModal>
</template>
