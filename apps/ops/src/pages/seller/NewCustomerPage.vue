<script setup lang="ts">
import { normalizeColombianPhone } from '@vendeya/shared';
import { Loader2, Save, WifiOff } from 'lucide-vue-next';
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import PageHeader from '@/components/PageHeader.vue';
import { http } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { isOnline } from '@/lib/network';
import { bogotaWeekday, WEEKDAYS_SHORT } from '@/lib/route';
import { normalize } from '@/lib/text';
import { useDataStore } from '@/stores/data';
import { toast } from '@/stores/toast';

const data = useDataStore();
const router = useRouter();

const name = ref('');
const phone = ref('');
const neighborhood = ref('');
const priceListId = ref('');
const visitDays = ref<number[]>([bogotaWeekday()]);
const saving = ref(false);
const error = ref<string | null>(null);

function toggleDay(d: number) {
  visitDays.value = visitDays.value.includes(d) ? visitDays.value.filter((x) => x !== d) : [...visitDays.value, d].sort();
}

async function save() {
  error.value = null;
  const normalized = normalizeColombianPhone(phone.value);
  if (!normalized) {
    error.value = 'Escribe un celular válido (10 dígitos).';
    return;
  }
  saving.value = true;
  try {
    const c = await http.post<{ id: string; name: string; phone: string; neighborhood: string | null; priceListId: string | null; tags: string[] }>('/customers', {
      name: name.value.trim(),
      phone: normalized,
      ...(neighborhood.value.trim() ? { neighborhood: neighborhood.value.trim() } : {}),
      ...(priceListId.value ? { priceListId: priceListId.value } : {}),
      visitDays: visitDays.value,
    });
    await data.upsertCustomer({
      id: c.id,
      name: c.name,
      phone: c.phone,
      neighborhood: c.neighborhood,
      tags: c.tags ?? [],
      ordersCount: 0,
      totalSpent: 0,
      lastOrderAt: null,
      priceListId: c.priceListId,
      avgTicket: 0,
      visitDays: visitDays.value,
      search: normalize([c.name, c.phone, c.neighborhood].filter(Boolean).join(' ')),
    });
    toast.success('Cliente creado');
    await router.replace(`/clientes/${c.id}`);
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="page">
    <PageHeader title="Nuevo cliente" back="/ruta" />
    <p v-if="!isOnline" class="mb-4 flex items-center gap-2 rounded-xl bg-warning/15 p-3 text-sm font-medium text-warning"><WifiOff class="h-4 w-4" /> Crear clientes requiere conexión.</p>
    <form class="space-y-4" @submit.prevent="save">
      <div>
        <label class="label" for="name">Nombre del negocio o cliente</label>
        <input id="name" v-model="name" class="input" required minlength="2" maxlength="80" autocomplete="off" />
      </div>
      <div>
        <label class="label" for="phone">Celular</label>
        <input id="phone" v-model="phone" class="input" required inputmode="tel" placeholder="300 123 4567" autocomplete="off" />
      </div>
      <div>
        <label class="label" for="nb">Barrio</label>
        <input id="nb" v-model="neighborhood" class="input" maxlength="80" autocomplete="off" />
      </div>
      <div>
        <label class="label" for="pl">Lista de precios</label>
        <select id="pl" v-model="priceListId" class="input">
          <option value="">Precio base</option>
          <option v-for="l in data.priceLists" :key="l.id" :value="l.id">{{ l.name }}</option>
        </select>
      </div>
      <fieldset>
        <legend class="label">Días de visita</legend>
        <div class="grid grid-cols-7 gap-1">
          <button v-for="(d, i) in WEEKDAYS_SHORT" :key="d" type="button" class="min-h-11 rounded-lg border text-sm font-semibold" :class="visitDays.includes(i) ? 'border-primary bg-primary/10 text-primary' : 'border-border'" :aria-pressed="visitDays.includes(i)" @click="toggleDay(i)">{{ d }}</button>
        </div>
      </fieldset>
      <p v-if="error" class="rounded-xl bg-danger/10 p-3 text-sm text-danger" role="alert">{{ error }}</p>
      <button class="btn-primary w-full" :disabled="saving || !isOnline"><Loader2 v-if="saving" class="h-5 w-5 animate-spin" /><Save v-else class="h-5 w-5" /> Guardar cliente</button>
    </form>
  </div>
</template>
