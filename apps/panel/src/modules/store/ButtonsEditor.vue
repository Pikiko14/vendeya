<script setup lang="ts">
import { BUTTON_ACTIONS, BUTTON_VARIANTS, type SectionButton } from '@vendeya/shared';
import { ArrowDown, ArrowUp, Copy, Plus, Trash2 } from 'lucide-vue-next';
import { useId } from 'vue';
import Button from '@/components/ui/Button.vue';
import Input from '@/components/ui/Input.vue';
import { MAX_BUTTONS, moveInList, newButton, nextId } from './editor';
import IconPicker from './IconPicker.vue';

/** Botones de una sección (máx. 3): texto, ícono, acción (+ enlace o categoría) y estilo. */
const model = defineModel<SectionButton[] | undefined>();
defineProps<{ categories: { name: string; slug: string }[]; errors?: Record<string, string> }>();
const id = useId();

const ACTION_LABELS = { products: 'Ir a los productos', whatsapp: 'Abrir WhatsApp', url: 'Abrir un enlace', category: 'Ir a una categoría', search: 'Abrir el buscador' } as const;
const VARIANT_LABELS = { primary: 'Principal', secondary: 'Secundario', outline: 'Contorno', link: 'Enlace' } as const;

const list = () => model.value ?? [];
function update(i: number, patch: Partial<SectionButton>) {
  const next = list().map((b, j) => (j === i ? { ...b, ...patch } : b));
  model.value = next;
}
function add() {
  if (list().length >= MAX_BUTTONS) return;
  model.value = [...list(), newButton(list())];
}
function duplicate(i: number) {
  if (list().length >= MAX_BUTTONS) return;
  const b = list()[i]!;
  const next = [...list()];
  next.splice(i + 1, 0, { ...b, id: nextId('btn', list().map((x) => x.id)) });
  model.value = next;
}
function remove(i: number) {
  const next = list().filter((_, j) => j !== i);
  model.value = next.length ? next : undefined;
}
</script>

<template>
  <div class="space-y-2">
    <div v-for="(b, i) in model ?? []" :key="b.id" class="space-y-2 rounded-lg border border-border p-2.5" :data-field="`buttons.${i}`">
      <div class="flex items-center gap-1.5">
        <IconPicker :model-value="b.icon" :label="`Ícono del botón ${i + 1}`" compact @update:model-value="update(i, { icon: $event ?? undefined })" />
        <Input
          :id="`${id}-l-${i}`"
          :data-field="`buttons.${i}.label`"
          :model-value="b.label"
          maxlength="30"
          placeholder="Texto del botón"
          :aria-label="`Botón ${i + 1}: texto`"
          :invalid="!!errors?.[`${i}.label`]"
          class="flex-1"
          @update:model-value="update(i, { label: String($event ?? '') })"
        />
      </div>
      <p v-if="errors?.[`${i}.label`]" class="text-xs text-danger" role="alert">El botón necesita un texto (máximo 30 caracteres).</p>
      <div class="grid grid-cols-2 gap-2">
        <div>
          <label :for="`${id}-a-${i}`" class="mb-1 block text-[11px] text-fg-muted">Al tocarlo</label>
          <select :id="`${id}-a-${i}`" class="h-9 w-full rounded-lg border border-border bg-surface px-2 text-xs text-fg" :value="b.action" @change="update(i, { action: ($event.target as HTMLSelectElement).value as SectionButton['action'] })">
            <option v-for="a in BUTTON_ACTIONS" :key="a" :value="a">{{ ACTION_LABELS[a] }}</option>
          </select>
        </div>
        <div>
          <label :for="`${id}-v-${i}`" class="mb-1 block text-[11px] text-fg-muted">Estilo</label>
          <select :id="`${id}-v-${i}`" class="h-9 w-full rounded-lg border border-border bg-surface px-2 text-xs text-fg" :value="b.variant" @change="update(i, { variant: ($event.target as HTMLSelectElement).value as SectionButton['variant'] })">
            <option v-for="v in BUTTON_VARIANTS" :key="v" :value="v">{{ VARIANT_LABELS[v] }}</option>
          </select>
        </div>
      </div>
      <div v-if="b.action === 'url'">
        <Input
          :data-field="`buttons.${i}.url`"
          :model-value="b.url ?? ''"
          type="url"
          inputmode="url"
          maxlength="300"
          placeholder="https://…"
          :aria-label="`Botón ${i + 1}: enlace`"
          :invalid="!!errors?.[`${i}.url`]"
          @update:model-value="update(i, { url: String($event ?? '') || undefined })"
        />
        <p v-if="errors?.[`${i}.url`]" class="mt-1 text-xs text-danger" role="alert">{{ errors[`${i}.url`] }}</p>
      </div>
      <div v-else-if="b.action === 'category'">
        <select
          :data-field="`buttons.${i}.category`"
          class="h-9 w-full rounded-lg border bg-surface px-2 text-xs text-fg"
          :class="errors?.[`${i}.category`] ? 'border-danger' : 'border-border'"
          :value="b.category ?? ''"
          :aria-label="`Botón ${i + 1}: categoría`"
          @change="update(i, { category: ($event.target as HTMLSelectElement).value || undefined })"
        >
          <option value="" disabled>Elige una categoría…</option>
          <option v-for="c in categories" :key="c.slug" :value="c.slug">{{ c.name }}</option>
        </select>
        <p v-if="!categories.length" class="mt-1 text-xs text-fg-muted">Aún no tienes categorías con productos visibles.</p>
        <p v-if="errors?.[`${i}.category`]" class="mt-1 text-xs text-danger" role="alert">{{ errors[`${i}.category`] }}</p>
      </div>
      <div class="flex justify-end gap-0.5">
        <Button variant="ghost" size="icon-sm" :disabled="i === 0" :aria-label="`Subir botón ${i + 1}`" @click="model = moveInList(list(), i, i - 1)"><ArrowUp class="h-4 w-4" /></Button>
        <Button variant="ghost" size="icon-sm" :disabled="i === list().length - 1" :aria-label="`Bajar botón ${i + 1}`" @click="model = moveInList(list(), i, i + 1)"><ArrowDown class="h-4 w-4" /></Button>
        <Button variant="ghost" size="icon-sm" :disabled="list().length >= MAX_BUTTONS" :aria-label="`Duplicar botón ${i + 1}`" @click="duplicate(i)"><Copy class="h-4 w-4" /></Button>
        <Button variant="ghost" size="icon-sm" :aria-label="`Quitar botón ${i + 1}`" @click="remove(i)"><Trash2 class="h-4 w-4" /></Button>
      </div>
    </div>
    <p v-if="errors?.['']" class="text-xs text-danger" role="alert">{{ errors[''] }}</p>
    <Button v-if="(model?.length ?? 0) < MAX_BUTTONS" variant="outline" size="sm" data-field="buttons" @click="add"><Plus class="h-4 w-4" /> Agregar botón</Button>
    <p v-else class="text-xs text-fg-muted">Máximo {{ MAX_BUTTONS }} botones por sección.</p>
  </div>
</template>
