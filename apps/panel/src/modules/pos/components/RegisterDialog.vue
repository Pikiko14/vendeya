<script setup lang="ts">
import { Save } from 'lucide-vue-next';
import { computed, reactive, ref, watch } from 'vue';
import Button from '@/components/ui/Button.vue';
import Dialog from '@/components/ui/Dialog.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import { notifyError } from '@/lib/notify';
import { toast } from '@/stores/toast';
import { posApi, registerFormErrors, type CashRegister } from '../api';

/** Crear o renombrar una caja. La sede no se cambia después de creada. */
const open = defineModel<boolean>('open', { default: false });
const props = defineProps<{ register?: CashRegister | null; registers: CashRegister[]; locations: { value: string; label: string }[] }>();
const emit = defineEmits<{ saved: [CashRegister] }>();

const form = reactive({ name: '', locationId: '' });
const errors = ref<Record<string, string>>({});
const saving = ref(false);
const editing = computed(() => !!props.register);

watch(
  open,
  (o) => {
    if (!o) return;
    form.name = props.register?.name ?? '';
    form.locationId = props.register?.locationId ?? (props.locations.length === 1 ? props.locations[0]!.value : '');
    errors.value = {};
  },
  { immediate: true },
);

async function submit() {
  errors.value = registerFormErrors(form, props.registers, props.register?.id);
  if (Object.keys(errors.value).length) return;
  saving.value = true;
  try {
    const name = form.name.trim();
    const saved = props.register ? await posApi.updateRegister(props.register.id, { name }) : await posApi.createRegister({ name, locationId: form.locationId });
    const locationName = props.locations.find((l) => l.value === form.locationId)?.label;
    emit('saved', { ...props.register, ...saved, locationName: saved.locationName ?? locationName });
    toast.success(props.register ? 'Caja actualizada' : 'Caja creada', props.register ? undefined : 'Ya la pueden elegir los cajeros de esa sede al abrir turno.');
    open.value = false;
  } catch (e) {
    notifyError(e, 'No se pudo guardar la caja');
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <Dialog v-model:open="open" :title="editing ? 'Renombrar caja' : 'Nueva caja'" :description="editing ? undefined : 'Cada caja pertenece a una sede y tiene un solo turno abierto a la vez.'" size="sm">
    <form id="register-form" class="space-y-4" novalidate @submit.prevent="submit">
      <FormField label="Nombre" for="reg-name" :error="errors.name" hint="Por ejemplo: Caja 1, Caja rápida, Mostrador 2.">
        <Input id="reg-name" v-model="form.name" maxlength="60" autocomplete="off" :invalid="!!errors.name" data-autofocus />
      </FormField>
      <FormField v-if="!editing" label="Sede" for="reg-loc" :error="errors.locationId">
        <Select id="reg-loc" v-model="form.locationId" :options="locations" placeholder="Elige una sede" :invalid="!!errors.locationId" />
      </FormField>
    </form>
    <template #footer>
      <Button variant="outline" @click="open = false">Cancelar</Button>
      <Button type="submit" form="register-form" :loading="saving"><Save class="h-4 w-4" /> {{ editing ? 'Guardar' : 'Crear caja' }}</Button>
    </template>
  </Dialog>
</template>
