<script setup lang="ts">
import { Camera } from 'lucide-vue-next';
import { initials } from '@/lib/utils';
import type { Category } from './api';

/** Miniatura de la categoría (o sus iniciales). Si se puede editar, es un botón que abre el editor de imagen. */
const props = defineProps<{ category: Category; canEdit: boolean }>();
const emit = defineEmits<{ edit: [] }>();
const src = () => props.category.imageThumbUrl || props.category.imageUrl || null;
</script>

<template>
  <component
    :is="canEdit ? 'button' : 'span'"
    :type="canEdit ? 'button' : undefined"
    :tabindex="canEdit ? -1 : undefined"
    :aria-label="canEdit ? (src() ? `Cambiar la imagen de ${category.name}` : `Agregar imagen a ${category.name}`) : undefined"
    :title="canEdit ? (src() ? 'Cambiar imagen' : 'Agregar imagen') : undefined"
    class="group/thumb relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted text-[11px] font-semibold text-fg-muted"
    :class="canEdit && 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'"
    :style="category.imageBlur ? { backgroundImage: `url(${category.imageBlur})`, backgroundSize: 'cover' } : undefined"
    data-testid="category-thumb"
    @click="canEdit && emit('edit')"
  >
    <img v-if="src()" :src="src()!" alt="" loading="lazy" class="h-full w-full object-cover" />
    <span v-else aria-hidden="true">{{ initials(category.name) }}</span>
    <span v-if="canEdit" class="absolute inset-0 flex items-center justify-center bg-black/45 text-white opacity-0 transition-opacity group-hover/thumb:opacity-100 group-focus-visible/thumb:opacity-100" aria-hidden="true">
      <Camera class="h-4 w-4" />
    </span>
  </component>
</template>
