<script setup lang="ts">
import type { SectionType } from '@vendeya/shared';
import {
  Award,
  Braces,
  GalleryHorizontalEnd,
  Lock,
  BadgePercent,
  Copy,
  Eye,
  EyeOff,
  GripVertical,
  Images,
  Info,
  LayoutGrid,
  LayoutTemplate,
  Megaphone,
  MessageCircle,
  CircleHelp,
  Paintbrush,
  PanelBottom,
  PanelTop,
  Plus,
  Quote,
  RectangleHorizontal,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Star,
  Trash2,
  TrendingUp,
  Image as ImageIcon,
} from 'lucide-vue-next';
import { computed, ref, type Component } from 'vue';
import { cn } from '@/lib/utils';
import { addableTypes, MAX_SECTIONS, SECTION_LABELS, type EditableSection } from './api';
import { errorCount, FOOTER_ID, HEADER_ID, layerLabel, type CssAccess } from './editor';

/** Capas del diseño: cabecera, secciones (arrastrables) y pie de página. */
const props = defineProps<{
  sections: EditableSection[];
  selected: string | null;
  errors: Record<string, string>;
  preset?: string;
  /** Acceso al CSS personalizado (oculto para quien no es dueño ni administrador). */
  cssAccess?: CssAccess;
}>();
const emit = defineEmits<{
  select: [id: string];
  global: [];
  css: [];
  templates: [];
  move: [from: number, to: number];
  toggle: [index: number];
  duplicate: [index: number];
  remove: [index: number];
  add: [type: SectionType];
  /** «Nueva sección con IA» (describe la sección y la IA la arma). */
  addAi: [];
}>();

const SECTION_ICONS: Record<SectionType, Component> = {
  hero: ImageIcon,
  announcement: Megaphone,
  featured: Star,
  categories: LayoutGrid,
  offers: BadgePercent,
  bestsellers: TrendingUp,
  banner: RectangleHorizontal,
  benefits: ShieldCheck,
  gallery: Images,
  brands: Award,
  testimonials: Quote,
  whatsapp: MessageCircle,
  info: Info,
  faq: CircleHelp,
  products: ShoppingBag,
  imageBanner: GalleryHorizontalEnd,
};
/** Tipos destacados al agregar: el banner de imagen resuelve el caso de artes que ya traen texto. */
const HIGHLIGHT: Partial<Record<SectionType, string>> = { imageBanner: 'Ideal para banners que ya traen texto' };

const dragFrom = ref<number | null>(null);
const dragOver = ref<number | null>(null);
function drop(to: number) {
  const from = dragFrom.value;
  dragFrom.value = dragOver.value = null;
  if (from !== null && from !== to) emit('move', from, to);
}
function onKey(e: KeyboardEvent, i: number) {
  if (!e.altKey) return;
  if (e.key === 'ArrowUp' && i > 0) {
    e.preventDefault();
    emit('move', i, i - 1);
  } else if (e.key === 'ArrowDown' && i < props.sections.length - 1) {
    e.preventDefault();
    emit('move', i, i + 1);
  }
}
const adding = ref(false);
const addable = computed(() => {
  const list = addableTypes(props.sections);
  return [...list.filter((t) => HIGHLIGHT[t]), ...list.filter((t) => !HIGHLIGHT[t])];
});
function add(t: SectionType) {
  adding.value = false;
  emit('add', t);
}
const rowClass = (active: boolean) =>
  cn('group flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm transition-colors', active ? 'bg-primary/10 text-primary' : 'text-fg hover:bg-muted');
</script>

<template>
  <nav aria-label="Capas del diseño" class="space-y-3">
    <div class="space-y-1">
      <button type="button" :class="rowClass(selected === '@global')" :aria-current="selected === '@global' || undefined" @click="emit('global')">
        <Paintbrush class="h-4 w-4 shrink-0" aria-hidden="true" /><span class="flex-1 truncate font-medium">Estilos globales</span>
        <span v-if="errorCount(errors, '@tokens')" class="h-2 w-2 rounded-full bg-danger" aria-label="Con errores" />
      </button>
      <button
        v-if="cssAccess && cssAccess !== 'role'"
        type="button"
        :class="cn(rowClass(selected === '@css'), 'pl-6')"
        :aria-current="selected === '@css' || undefined"
        data-layer="css"
        @click="emit('css')"
      >
        <Braces class="h-4 w-4 shrink-0" aria-hidden="true" /><span class="flex-1 truncate">CSS personalizado</span>
        <Lock v-if="cssAccess === 'plan'" class="h-3.5 w-3.5 shrink-0 text-fg-muted" aria-label="Requiere plan Pro" />
        <span v-else-if="errors['@customCss']" class="h-2 w-2 rounded-full bg-danger" aria-label="Con errores" />
      </button>
      <button type="button" :class="rowClass(false)" @click="emit('templates')">
        <LayoutTemplate class="h-4 w-4 shrink-0" aria-hidden="true" /><span class="flex-1 truncate font-medium">Plantillas</span>
        <span v-if="preset" class="truncate text-[11px] text-fg-muted">{{ preset }}</span>
      </button>
    </div>

    <div>
      <p class="mb-1 px-2 text-[11px] font-semibold uppercase tracking-wide text-fg-muted">Página</p>
      <button type="button" :class="rowClass(selected === HEADER_ID)" :aria-current="selected === HEADER_ID || undefined" @click="emit('select', HEADER_ID)">
        <PanelTop class="h-4 w-4 shrink-0" aria-hidden="true" /><span class="flex-1 truncate">Cabecera</span>
        <span v-if="errorCount(errors, HEADER_ID)" class="h-2 w-2 rounded-full bg-danger" aria-label="Con errores" />
      </button>
      <ul class="my-0.5 space-y-0.5" aria-label="Secciones (Alt + flechas para reordenar)">
        <li
          v-for="(s, i) in sections"
          :key="s.id"
          draggable="true"
          :class="cn('rounded-lg border border-transparent', dragOver === i && dragFrom !== i && 'border-primary', !s.enabled && 'opacity-60')"
          @dragstart="dragFrom = i"
          @dragend="dragFrom = dragOver = null"
          @dragover.prevent="dragOver = i"
          @dragleave="dragOver = null"
          @drop.prevent="drop(i)"
        >
          <div :class="rowClass(selected === s.id)">
            <GripVertical class="h-3.5 w-3.5 shrink-0 cursor-grab text-fg-muted" aria-hidden="true" />
            <button
              type="button"
              class="flex min-w-0 flex-1 items-center gap-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
              :aria-current="selected === s.id || undefined"
              :aria-label="`${layerLabel(s)} (${SECTION_LABELS[s.type]})${s.enabled ? '' : ', oculta'}`"
              @click="emit('select', s.id)"
              @keydown="onKey($event, i)"
            >
              <component :is="SECTION_ICONS[s.type]" class="h-4 w-4 shrink-0" aria-hidden="true" />
              <span class="min-w-0 flex-1 truncate">{{ layerLabel(s) }}</span>
            </button>
            <span v-if="errorCount(errors, s.id)" class="h-2 w-2 shrink-0 rounded-full bg-danger" :aria-label="`${errorCount(errors, s.id)} errores`" />
            <span class="flex shrink-0 items-center opacity-100 lg:opacity-0 lg:group-focus-within:opacity-100 lg:group-hover:opacity-100">
              <button type="button" class="rounded p-1 text-fg-muted hover:bg-surface hover:text-fg" :aria-label="`Duplicar ${layerLabel(s)}`" :disabled="sections.length >= MAX_SECTIONS" @click="emit('duplicate', i)"><Copy class="h-3.5 w-3.5" /></button>
              <button type="button" class="rounded p-1 text-fg-muted hover:bg-surface hover:text-danger" :aria-label="`Eliminar ${layerLabel(s)}`" @click="emit('remove', i)"><Trash2 class="h-3.5 w-3.5" /></button>
            </span>
            <button type="button" class="shrink-0 rounded p-1 text-fg-muted hover:bg-surface hover:text-fg" :aria-label="s.enabled ? `Ocultar ${layerLabel(s)}` : `Mostrar ${layerLabel(s)}`" :aria-pressed="!s.enabled" @click="emit('toggle', i)">
              <Eye v-if="s.enabled" class="h-3.5 w-3.5" /><EyeOff v-else class="h-3.5 w-3.5" />
            </button>
          </div>
        </li>
      </ul>
      <button type="button" :class="rowClass(selected === FOOTER_ID)" :aria-current="selected === FOOTER_ID || undefined" @click="emit('select', FOOTER_ID)">
        <PanelBottom class="h-4 w-4 shrink-0" aria-hidden="true" /><span class="flex-1 truncate">Pie de página</span>
        <span v-if="errorCount(errors, FOOTER_ID)" class="h-2 w-2 rounded-full bg-danger" aria-label="Con errores" />
      </button>
    </div>

    <div>
      <button
        type="button"
        class="flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-border px-3 py-2 text-sm font-medium text-fg-muted hover:bg-muted hover:text-fg disabled:opacity-50"
        :aria-expanded="adding"
        :disabled="sections.length >= MAX_SECTIONS"
        @click="adding = !adding"
      >
        <Plus class="h-4 w-4" aria-hidden="true" /> Agregar sección
      </button>
      <button
        type="button"
        class="mt-1 flex w-full items-center justify-center gap-1.5 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-sm font-medium text-primary hover:bg-primary/10 disabled:opacity-50"
        data-testid="nueva-seccion-ia"
        :disabled="sections.length >= MAX_SECTIONS"
        title="Describe la sección que quieres y la IA la arma con tus productos"
        @click="emit('addAi')"
      >
        <Sparkles class="h-4 w-4" aria-hidden="true" /> Nueva sección con IA
      </button>
      <ul v-if="adding" class="mt-1 max-h-80 space-y-0.5 overflow-y-auto rounded-lg border border-border bg-surface p-1 shadow-pop" aria-label="Tipos de sección">
        <li v-for="t in addable" :key="t">
          <button
            type="button"
            :class="cn('flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-fg hover:bg-muted', HIGHLIGHT[t] && 'mb-1 border border-primary/30 bg-primary/5 py-2')"
            :data-add="t"
            @click="add(t)"
          >
            <component :is="SECTION_ICONS[t]" :class="cn('h-4 w-4 shrink-0', HIGHLIGHT[t] ? 'text-primary' : 'text-fg-muted')" aria-hidden="true" />
            <span class="min-w-0 flex-1">
              <span :class="HIGHLIGHT[t] && 'font-medium'">{{ SECTION_LABELS[t] }}</span>
              <span v-if="HIGHLIGHT[t]" class="block text-[11px] text-fg-muted">{{ HIGHLIGHT[t] }}</span>
            </span>
          </button>
        </li>
      </ul>
      <p class="mt-1 px-1 text-[11px] text-fg-muted">{{ sections.length }}/{{ MAX_SECTIONS }} secciones · Arrastra para reordenar (o usa ↑ ↓ en la sección)</p>
    </div>
  </nav>
</template>
