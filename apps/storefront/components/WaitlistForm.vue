<script setup lang="ts">
import { BellRing, CheckCircle2, Loader2 } from 'lucide-vue-next';

/** "Avísame cuando llegue": guarda celular (con consentimiento) para avisar por WhatsApp. */
const props = defineProps<{ productId: string; variantId?: string | null; storeName: string }>();
const slug = useStoreSlug();
const { post } = useApi();
const uid = useId();
const name = ref('');
const phone = ref('');
const consent = ref(false);
const sending = ref(false);
const done = ref(false);
const error = ref<string | null>(null);
const phoneError = ref<string | null>(null);
const policyOpen = ref(false);

async function submit() {
  error.value = null;
  const check = checkColombianMobile(phone.value);
  phoneError.value = check.error;
  if (!check.ok) return;
  if (!consent.value) {
    error.value = 'Debes autorizar el tratamiento de tus datos para avisarte.';
    return;
  }
  sending.value = true;
  try {
    await post(`/public/stores/${slug.value}/waitlist`, {
      productId: props.productId,
      ...(props.variantId ? { variantId: props.variantId } : {}),
      phone: check.normalized,
      ...(name.value.trim().length >= 2 ? { name: name.value.trim().slice(0, 80) } : {}),
      dataPolicy: true,
    });
    done.value = true;
  } catch (e) {
    error.value = apiError(e, 'No pudimos registrarte. Intenta de nuevo.').messages.join(' ');
  } finally {
    sending.value = false;
  }
}
</script>

<template>
  <div class="rounded-theme-lg border border-line bg-surface p-d2">
    <div v-if="done" class="flex items-start gap-3" role="status">
      <CheckCircle2 class="h-6 w-6 shrink-0 text-emerald-600" aria-hidden="true" />
      <div>
        <p class="font-semibold">¡Listo! Te avisaremos por WhatsApp</p>
        <p class="text-sm text-muted">Cuando vuelva a estar disponible te escribiremos al número que dejaste.</p>
      </div>
    </div>
    <form v-else novalidate class="space-y-3" @submit.prevent="submit">
      <p class="flex items-center gap-2 font-semibold"><BellRing class="h-5 w-5 text-primary-text" aria-hidden="true" /> Avísame cuando llegue</p>
      <div class="grid gap-3 sm:grid-cols-2">
        <div>
          <label :for="`${uid}-name`" class="label">Nombre <span class="font-normal text-muted">(opcional)</span></label>
          <input :id="`${uid}-name`" v-model="name" class="input" autocomplete="given-name" maxlength="80" />
        </div>
        <div>
          <label :for="`${uid}-phone`" class="label">Celular</label>
          <input
            :id="`${uid}-phone`"
            v-model="phone"
            class="input"
            type="tel"
            inputmode="tel"
            autocomplete="tel-national"
            placeholder="300 123 4567"
            :aria-invalid="!!phoneError"
            :aria-describedby="phoneError ? `${uid}-perr` : undefined"
            required
          />
          <p v-if="phoneError" :id="`${uid}-perr`" class="field-error">{{ phoneError }}</p>
        </div>
      </div>
      <label class="flex items-start gap-2.5 text-sm">
        <input v-model="consent" type="checkbox" class="mt-0.5 h-5 w-5 shrink-0 accent-[rgb(var(--c-primary))]" required />
        <span>
          Autorizo el tratamiento de mis datos personales conforme a la
          <button type="button" class="font-semibold text-primary-text underline" @click="policyOpen = true">Política de tratamiento de datos</button>
          (Ley 1581 de 2012) para avisarme por WhatsApp.
        </span>
      </label>
      <p v-if="error" class="field-error" role="alert">{{ error }}</p>
      <button type="submit" class="btn-primary w-full sm:w-auto" :disabled="sending">
        <Loader2 v-if="sending" class="h-4 w-4 animate-spin" aria-hidden="true" />
        Avisarme
      </button>
    </form>
    <DataPolicyModal :open="policyOpen" :store-name="storeName" @close="policyOpen = false" />
  </div>
</template>
