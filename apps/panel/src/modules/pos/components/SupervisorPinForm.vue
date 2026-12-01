<script setup lang="ts">
import { KeyRound } from 'lucide-vue-next';
import { reactive, ref } from 'vue';
import Button from '@/components/ui/Button.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import { notifyError } from '@/lib/notify';
import { toast } from '@/stores/toast';
import { pinFormErrors, posApi } from '../api';

/** PIN propio de supervisor (4–6 dígitos). Nunca se muestra ni se guarda en el navegador. */
const form = reactive({ pin: '', confirm: '' });
const errors = ref<Record<string, string>>({});
const saving = ref(false);

const digitsOnly = (v: unknown) => String(v ?? '').replace(/\D/g, '').slice(0, 6);
/** Corrige también lo que se ve en el campo (si el modelo no cambia, Vue no repinta). */
function sanitizeEl(e: Event) {
  const el = e.target as HTMLInputElement;
  const clean = digitsOnly(el.value);
  if (el.value !== clean) el.value = clean;
}

async function submit() {
  errors.value = pinFormErrors(form);
  if (Object.keys(errors.value).length) return;
  saving.value = true;
  try {
    await posApi.setPin(form.pin);
    toast.success('PIN de supervisor guardado', 'Úsalo en la caja para autorizar descuentos altos y anulaciones.');
  } catch (e) {
    notifyError(e, 'No se pudo guardar el PIN');
  } finally {
    // El PIN no se conserva en memoria del formulario, ni siquiera si falló.
    form.pin = '';
    form.confirm = '';
    saving.value = false;
  }
}
</script>

<template>
  <form class="space-y-4" novalidate autocomplete="off" data-testid="pin-form" @submit.prevent="submit">
    <div class="grid gap-4 sm:grid-cols-2">
      <FormField label="Nuevo PIN" for="pos-pin" :error="errors.pin" hint="Entre 4 y 6 dígitos. Evita 1234 o 1111.">
        <Input
          id="pos-pin"
          :model-value="form.pin"
          type="password"
          inputmode="numeric"
          autocomplete="new-password"
          maxlength="6"
          :invalid="!!errors.pin"
          @input="sanitizeEl"
          @update:model-value="form.pin = digitsOnly($event)"
        />
      </FormField>
      <FormField label="Confirma el PIN" for="pos-pin2" :error="errors.confirm">
        <Input
          id="pos-pin2"
          :model-value="form.confirm"
          type="password"
          inputmode="numeric"
          autocomplete="new-password"
          maxlength="6"
          :invalid="!!errors.confirm"
          @input="sanitizeEl"
          @update:model-value="form.confirm = digitsOnly($event)"
        />
      </FormField>
    </div>
    <Button type="submit" :loading="saving"><KeyRound class="h-4 w-4" /> Guardar PIN</Button>
  </form>
</template>
