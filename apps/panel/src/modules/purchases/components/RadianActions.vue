<script setup lang="ts">
import { RADIAN_CLAIM_REASONS, RADIAN_EVENTS, type RadianClaimReason, type RadianEventCode } from '@vendeya/shared';
import { CheckCircle2 } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import PlanLock from '@/components/PlanLock.vue';
import Button from '@/components/ui/Button.vue';
import Dialog from '@/components/ui/Dialog.vue';
import FormField from '@/components/ui/FormField.vue';
import Select from '@/components/ui/Select.vue';
import Textarea from '@/components/ui/Textarea.vue';
import { toast } from '@/stores/toast';
import { accountingDay } from '@/modules/accounting/api';
import { friendlyError, radianButtons, receptionApi, type ReceivedDocument } from '../api';

/**
 * Eventos RADIAN de una factura recibida, en el orden legal: acuse (030) → recibí la mercancía (032) →
 * aceptar (033) o reclamar (031). Solo se muestran los botones permitidos, cada uno con su explicación.
 */
const props = defineProps<{ doc: ReceivedDocument; canSend: boolean; hasEInvoicing: boolean }>();
const emit = defineEmits<{ updated: [d: ReceivedDocument] }>();

/** Los eventos RADIAN son de la factura (título valor): las notas crédito y débito no los tienen. */
const isNote = computed(() => props.doc.radianApplies === false || (!!props.doc.kind && props.doc.kind !== 'INVOICE'));
const buttons = computed(() => (isNote.value ? [] : radianButtons(props.doc)));
const pending = ref<RadianEventCode | null>(null);
const reason = ref<RadianClaimReason | ''>('');
const note = ref('');
const sending = ref(false);
const error = ref<string | null>(null);
const reasonError = ref<string | null>(null);
const open = computed({ get: () => !!pending.value, set: (v: boolean) => !v && (pending.value = null) });
const reasonOptions = [{ value: '' as const, label: 'Elige el motivo' }, ...(Object.keys(RADIAN_CLAIM_REASONS) as RadianClaimReason[]).map((k) => ({ value: k, label: RADIAN_CLAIM_REASONS[k] }))];
const current = computed(() => (pending.value ? buttons.value.find((b) => b.code === pending.value) ?? { code: pending.value, ...RADIAN_EVENTS[pending.value] } : null));

function ask(code: RadianEventCode) {
  pending.value = code;
  reason.value = '';
  note.value = '';
  error.value = null;
  reasonError.value = null;
}

async function send() {
  if (!pending.value) return;
  error.value = null;
  reasonError.value = null;
  if (pending.value === '031' && !reason.value) {
    reasonError.value = 'Elige el motivo del reclamo';
    return;
  }
  sending.value = true;
  try {
    const body: { code: RadianEventCode; reason?: RadianClaimReason; note?: string } = { code: pending.value };
    if (pending.value === '031' && reason.value) body.reason = reason.value;
    if (note.value.trim()) body.note = note.value.trim().slice(0, 500);
    const d = await receptionApi.sendEvent(props.doc.id, body);
    toast.success(`${current.value?.short ?? 'Evento'} enviado a la DIAN`);
    emit('updated', d);
    pending.value = null;
  } catch (e) {
    error.value = friendlyError(e, 'No se pudo enviar el evento');
  } finally {
    sending.value = false;
  }
}
</script>

<template>
  <section v-if="isNote" aria-labelledby="radian-title" class="space-y-2" data-testid="radian-note">
    <h3 id="radian-title" class="text-[15px] font-semibold text-fg">Pasos ante la DIAN (RADIAN)</h3>
    <p class="text-sm text-fg-muted">
      Las notas crédito y débito no llevan acuse, recibo de mercancía, aceptación ni reclamo: esos pasos se hacen sobre la factura.
      Si algo no cuadra con esta nota, respóndelo en la factura que corrige o habla con el proveedor.
    </p>
  </section>
  <section v-else aria-labelledby="radian-title" class="space-y-3" data-testid="radian">
    <div>
      <h3 id="radian-title" class="text-[15px] font-semibold text-fg">Responder a la DIAN (RADIAN)</h3>
      <p class="text-sm text-fg-muted">Para que la factura quede en firme se confirman unos pasos en orden. Te explicamos cada uno.</p>
    </div>
    <ol v-if="doc.events.length" class="space-y-1.5 text-sm" aria-label="Eventos enviados">
      <li v-for="e in doc.events" :key="e.id" class="flex items-start gap-2">
        <CheckCircle2 class="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />
        <span><strong>{{ e.short }}</strong> <span class="text-fg-muted">({{ e.code }} · {{ e.name }}) · {{ accountingDay((e.issuedAt ?? e.createdAt)?.slice(0, 10)) }}</span><template v-if="e.reason"> · {{ e.reason }}</template></span>
      </li>
    </ol>
    <p v-if="doc.decisionDeadline && buttons.some((b) => b.code === '031')" class="text-sm font-medium text-warning">Tienes hasta el {{ accountingDay(doc.decisionDeadline) }} para aceptar o reclamar; después queda aceptada sola.</p>
    <PlanLock v-if="!hasEInvoicing" feature="eInvoicing" compact />
    <p v-else-if="!buttons.length" class="text-sm text-fg-muted">No hay más pasos: la factura ya fue {{ doc.status === 'CLAIMED' ? 'reclamada' : 'aceptada' }}.</p>
    <ul v-else-if="canSend" class="grid gap-2 sm:grid-cols-2">
      <li v-for="b in buttons" :key="b.code" class="rounded-lg border border-border p-3">
        <Button :variant="b.code === '031' ? 'outline' : 'primary'" size="sm" :data-testid="`radian-${b.code}`" @click="ask(b.code)">{{ b.short }}</Button>
        <p class="mt-1.5 text-xs text-fg-muted">{{ b.explanation }}</p>
      </li>
    </ul>
    <p v-else class="text-sm text-fg-muted">Siguiente paso: {{ buttons.map((b) => b.short).join(' o ') }}. Solo el propietario, un administrador o el contador pueden enviarlo.</p>

    <Dialog v-model:open="open" :title="current ? `${current.short} (${current.code})` : ''" :description="current?.explanation" size="md">
      <form id="radian-form" class="space-y-4" novalidate @submit.prevent="send">
        <p class="text-xs text-fg-muted">Término técnico: {{ current?.name }}. Se envía a la DIAN y no se puede deshacer.</p>
        <FormField v-if="pending === '031'" label="Motivo del reclamo" for="radian-reason" :error="reasonError" required>
          <Select id="radian-reason" v-model="reason" :options="reasonOptions" :invalid="!!reasonError" />
        </FormField>
        <FormField label="Nota" for="radian-note" optional>
          <Textarea id="radian-note" v-model="note" :rows="2" maxlength="500" />
        </FormField>
        <p v-if="error" class="rounded-lg bg-danger/5 p-3 text-sm text-danger" role="alert">{{ error }}</p>
      </form>
      <template #footer>
        <Button variant="ghost" @click="pending = null">Cancelar</Button>
        <Button type="submit" form="radian-form" :loading="sending" :variant="pending === '031' ? 'danger' : 'primary'" data-testid="radian-confirm">Confirmar y enviar</Button>
      </template>
    </Dialog>
  </section>
</template>
