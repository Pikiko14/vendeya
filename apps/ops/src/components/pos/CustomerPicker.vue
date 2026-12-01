<script setup lang="ts">
import { Loader2, Search, UserPlus, UserRound, WifiOff } from 'lucide-vue-next';
import { computed, ref, watch } from 'vue';
import { errorMessage } from '@/lib/errors';
import { isOnline } from '@/lib/network';
import { matches } from '@/lib/text';
import type { PosCustomer } from '@/pos/types';
import { usePosStore } from '@/stores/pos';
import PosModal from './PosModal.vue';

/** Busca clientes guardados en el equipo o crea uno rápido (nombre, celular, documento; en línea). */
const emit = defineEmits<{ close: []; select: [c: PosCustomer] }>();
const pos = usePosStore();
const q = ref('');
const adding = ref(false);
const form = ref({ name: '', phone: '', document: '', email: '' });
const saving = ref(false);
const error = ref<string | null>(null);

// En línea también se consulta el servidor (debounce); lo encontrado queda guardado en el equipo.
let timer: ReturnType<typeof setTimeout> | null = null;
const searching = ref(false);
watch(q, (v) => {
  if (timer) clearTimeout(timer);
  if (!isOnline.value || v.trim().length < 2) return;
  timer = setTimeout(async () => {
    searching.value = true;
    await pos.searchCustomers(v);
    searching.value = false;
  }, 300);
});

const results = computed(() => {
  const query = q.value.trim();
  const list = query ? pos.customers.filter((c) => matches(c.search, query)) : pos.customers;
  return list.slice(0, 50);
});

function startAdd() {
  adding.value = true;
  const query = q.value.trim();
  if (/^[0-9 +()-]{7,}$/.test(query)) form.value.phone = query;
  else form.value.name = query;
}

async function save() {
  error.value = null;
  saving.value = true;
  try {
    const c = await pos.addCustomer({
      name: form.value.name.trim(),
      phone: form.value.phone.trim(),
      ...(form.value.document.trim() ? { document: form.value.document.trim() } : {}),
      ...(form.value.email.trim() ? { email: form.value.email.trim() } : {}),
    });
    emit('select', c);
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <PosModal :title="adding ? 'Nuevo cliente' : 'Cliente de la venta'" size="md" @close="emit('close')">
    <form v-if="adding" class="space-y-3" @submit.prevent="save">
      <p v-if="!isOnline" class="flex items-center gap-2 rounded-xl bg-warning/15 p-3 text-sm font-medium text-warning"><WifiOff class="h-4 w-4" /> Para crear clientes necesitas conexión.</p>
      <div>
        <label class="label" for="c-name">Nombre o razón social</label>
        <input id="c-name" v-model="form.name" class="input" required minlength="2" maxlength="80" />
      </div>
      <div>
        <label class="label" for="c-phone">Celular</label>
        <input id="c-phone" v-model="form.phone" class="input" inputmode="tel" required pattern="\+?[0-9 ()-]{7,20}" />
      </div>
      <div class="grid gap-3 sm:grid-cols-2">
        <div>
          <label class="label" for="c-doc">Cédula o NIT (para factura)</label>
          <input id="c-doc" v-model="form.document" class="input" pattern="[0-9A-Za-z.-]{5,20}" />
        </div>
        <div>
          <label class="label" for="c-email">Correo (opcional)</label>
          <input id="c-email" v-model="form.email" class="input" type="email" />
        </div>
      </div>
      <p v-if="error" class="rounded-xl bg-danger/10 p-3 text-sm font-medium text-danger" role="alert">{{ error }}</p>
      <div class="flex justify-end gap-2">
        <button type="button" class="btn-secondary" @click="adding = false">Volver</button>
        <button class="btn-primary" :disabled="saving || !isOnline"><Loader2 v-if="saving" class="h-5 w-5 animate-spin" /> Guardar y usar</button>
      </div>
    </form>
    <div v-else class="space-y-3">
      <label class="relative block">
        <span class="sr-only">Buscar cliente</span>
        <Search class="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-fg-muted" />
        <input v-model="q" class="input pl-11" placeholder="Nombre, celular o documento" autocomplete="off" />
      </label>
      <div class="max-h-[50dvh] divide-y divide-border overflow-y-auto rounded-xl border border-border">
        <button v-for="c in results" :key="c.id" class="flex w-full items-center gap-3 p-3 text-left hover:bg-muted" @click="emit('select', c)">
          <UserRound class="h-5 w-5 shrink-0 text-fg-muted" />
          <div class="min-w-0 flex-1">
            <p class="truncate font-semibold">{{ c.name }}</p>
            <p class="truncate text-xs text-fg-muted">{{ [c.phone, c.document ? `Doc. ${c.document}` : c.hasFiscalData ? 'Con datos fiscales' : 'Sin datos fiscales'].filter(Boolean).join(' · ') }}</p>
          </div>
        </button>
        <p v-if="!results.length" class="p-4 text-center text-sm text-fg-muted">{{ searching ? 'Buscando…' : q.trim() ? 'Sin resultados' : pos.customers.length ? '' : isOnline ? 'Escribe al menos 2 letras para buscar' : 'No hay clientes guardados en este equipo' }}</p>
      </div>
      <button class="btn-secondary w-full" @click="startAdd"><UserPlus class="h-5 w-5" /> Crear cliente rápido</button>
    </div>
  </PosModal>
</template>
