<script setup lang="ts">
import { formatCOP } from '@vendeya/shared';
import { computed, ref, useId } from 'vue';
import Badge from '@/components/ui/Badge.vue';
import Card from '@/components/ui/Card.vue';
import Switch from '@/components/ui/Switch.vue';
import { cn } from '@/lib/utils';
import { casillaLabel, casillaSections, KEY_CASILLAS, type FormDraft } from '../api';
import { useTaxesStore } from '../store';

/**
 * Borrador del formulario casilla por casilla (número + nombre + valor). Nombres sencillos por defecto; en
 * «Modo contador» el nombre oficial, la sección y las notas de cada casilla. Valores redondeados a miles.
 */
const props = defineProps<{ form: FormDraft }>();
const store = useTaxesStore();
const showAll = ref(false);
const id = useId();
const sections = computed(() => casillaSections(props.form, showAll.value || store.accountantMode));
const keys = computed(() => new Set(KEY_CASILLAS[props.form.form] ?? []));
const total = computed(() => props.form.casillas.length);
/** Formularios municipales: diseño genérico (no es el oficial de la ciudad). */
const municipal = computed(() => props.form.form === 'ICA' || props.form.form === 'RETEICA');
const title = computed(() => (props.form.form === 'ICA' ? 'Borrador de la declaración de ICA' : props.form.form === 'RETEICA' ? 'Borrador de la declaración de ReteICA' : `Borrador del formulario ${props.form.form}`));
/** Parte B: el aviso «por validar» se muestra siempre (no solo en Modo contador). */
const alwaysFlag = computed(() => props.form.verified === false && !['300', '350'].includes(props.form.form));
</script>

<template>
  <Card :data-testid="`form-${form.form}`">
    <template #header>
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="min-w-0">
          <h2 class="text-base font-semibold">{{ title }}</h2>
          <p class="text-sm text-fg-muted">
            <template v-if="store.accountantMode">{{ form.name ?? `Formulario ${form.form}` }}<template v-if="form.version"> · versión {{ form.version }}</template></template>
            <template v-else-if="municipal">Así quedaría cada valor. Tu contador lo revisa y lo pasa al formulario oficial de la ciudad.</template>
            <template v-else>Así quedaría cada casilla. Tu contador la revisa y la copia en el portal de la DIAN.</template>
            <span v-if="form.rounding && form.rounding > 1"> Valores redondeados a miles, como los pide la DIAN.</span>
          </p>
        </div>
        <Switch v-if="!store.accountantMode" :id="`${id}-all`" v-model="showAll" label="Ver todas las casillas" />
      </div>
    </template>
    <p v-if="alwaysFlag || form.note" class="mb-3 flex flex-wrap items-center gap-2 rounded-lg bg-warning/5 p-2 text-xs text-fg-muted" data-testid="form-unverified">
      <Badge v-if="form.verified === false" variant="warning">{{ municipal ? 'Diseño genérico · por validar con tu contador' : 'Por validar con tu contador' }}</Badge>
      <span v-if="form.note">{{ form.note }}</span>
    </p>
    <p v-if="store.accountantMode && !alwaysFlag && (form.source || form.verified === false)" class="mb-3 text-xs text-fg-muted">
      <span v-if="form.source">Fuente: {{ form.source }}. </span>
      <Badge v-if="form.verified === false" variant="warning">Formulario por validar</Badge>
    </p>
    <div v-for="s in sections" :key="s.section" class="mb-4 last:mb-0">
      <h3 class="mb-1 text-xs font-semibold uppercase tracking-wide text-fg-muted">{{ s.section }}</h3>
      <ul class="divide-y divide-border rounded-lg border border-border">
        <li
          v-for="c in s.casillas"
          :key="c.number"
          :class="cn('grid grid-cols-[3rem_minmax(0,1fr)_auto] items-start gap-2 px-3 py-2 text-sm', keys.has(c.number) && 'bg-muted/40 font-medium')"
          :data-testid="`casilla-${c.number}`"
        >
          <span class="tabular-nums text-fg-muted" :aria-label="`Casilla ${c.number}`">{{ c.number }}</span>
          <span class="min-w-0">
            {{ casillaLabel(form.form, c, store.accountantMode) }}
            <Badge v-if="c.overridden" variant="primary" class="ml-1">Cambiada en la DIAN</Badge>
            <Badge v-if="store.accountantMode && c.verified === false" variant="warning" class="ml-1">Por validar</Badge>
            <span v-if="store.accountantMode && c.note" class="block text-xs font-normal text-fg-muted">{{ c.note }}</span>
          </span>
          <span class="text-right tabular-nums">{{ formatCOP(c.value) }}</span>
        </li>
      </ul>
    </div>
    <p v-if="!sections.length" class="text-sm text-fg-muted">Todas las casillas están en $0.</p>
    <p v-else-if="!showAll && !store.accountantMode" class="mt-2 text-xs text-fg-muted">Mostramos las casillas con valor y los totales ({{ total }} casillas en total).</p>
  </Card>
</template>
