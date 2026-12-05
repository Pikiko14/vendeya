<script setup lang="ts">
import { STORE_TEMPLATES, TEMPLATE_CATEGORIES, type StoreTemplate } from '@vendeya/shared';
import { Check, Lock, Search, SearchX, Sparkles } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import Input from '@/components/ui/Input.vue';
import { cn } from '@/lib/utils';
import { filterTemplates, templateCategoryCounts, type TemplateFilter } from './api';
import { paletteOf } from './look';
import TemplateThumb from './TemplateThumb.vue';

/** Galería de plantillas: filtros por categoría, búsqueda y miniaturas generadas con los tokens. */
/** `showAi` muestra la invitación «Crear plantilla con IA» (con candado si el plan no tiene IA). */
defineProps<{ current?: string; showAi?: boolean; aiLocked?: boolean; aiCredits?: number }>();
const emit = defineEmits<{ select: [template: StoreTemplate]; ai: [] }>();

const q = ref('');
const category = ref<TemplateFilter>('all');
const featuredCount = STORE_TEMPLATES.filter((t) => t.featured).length;
const categories = templateCategoryCounts();
const list = computed(() => filterTemplates(STORE_TEMPLATES, { category: category.value, q: q.value }));
const swatches = (t: StoreTemplate) => {
  const p = paletteOf(t.tokens);
  return [p.primary, p.accent, p.background];
};
</script>

<template>
  <div class="space-y-4">
    <div v-if="showAi" class="flex flex-col gap-3 rounded-xl border border-primary/30 bg-gradient-to-r from-primary/10 via-primary/5 to-transparent p-4 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p class="flex items-center gap-1.5 text-sm font-semibold text-fg"><Sparkles class="h-4 w-4 text-primary" aria-hidden="true" /> ¿No encuentras tu estilo?</p>
        <p class="text-xs text-fg-muted">
          Describe tu negocio y la IA crea una plantilla a tu medida.
          <template v-if="aiLocked">Incluido en el plan Distribuidor.</template>
          <template v-else-if="aiCredits">Usa {{ aiCredits }} créditos de IA.</template>
        </p>
      </div>
      <button
        type="button"
        data-testid="crear-plantilla-ia"
        class="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        @click="emit('ai')"
      >
        <Lock v-if="aiLocked" class="h-4 w-4" aria-hidden="true" />
        ✨ Crear plantilla con IA
      </button>
    </div>

    <slot name="mine" />

    <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <h2 class="text-[15px] font-semibold text-fg">Elige una plantilla</h2>
        <p class="text-sm text-fg-muted">{{ STORE_TEMPLATES.length }} diseños listos. Luego cambias colores, logo y secciones.</p>
      </div>
      <div class="relative sm:w-64">
        <Search class="pointer-events-none absolute left-3 top-1/2 z-[1] h-4 w-4 -translate-y-1/2 text-fg-muted" aria-hidden="true" />
        <Input v-model="q" type="search" placeholder="Buscar plantilla…" aria-label="Buscar plantilla" class="w-full [&_input]:pl-9" />
      </div>
    </div>

    <div class="scrollbar-none -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" role="radiogroup" aria-label="Categoría">
      <button
        type="button"
        role="radio"
        :aria-checked="category === 'all'"
        :class="cn('whitespace-nowrap rounded-full border px-3 py-1 text-xs font-medium transition-colors', category === 'all' ? 'border-primary bg-primary text-white' : 'border-border text-fg-muted hover:bg-muted')"
        @click="category = 'all'"
      >
        Todas <span class="opacity-70">{{ STORE_TEMPLATES.length }}</span>
      </button>
      <button
        v-if="featuredCount"
        type="button"
        role="radio"
        :aria-checked="category === 'featured'"
        :class="cn('inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-3 py-1 text-xs font-medium transition-colors', category === 'featured' ? 'border-primary bg-primary text-white' : 'border-primary/40 text-primary hover:bg-primary/10')"
        @click="category = 'featured'"
      >
        <Sparkles class="h-3 w-3" aria-hidden="true" /> Vanguardia <span class="opacity-70">{{ featuredCount }}</span>
      </button>
      <button
        v-for="c in categories"
        :key="c.value"
        type="button"
        role="radio"
        :aria-checked="category === c.value"
        :class="cn('whitespace-nowrap rounded-full border px-3 py-1 text-xs font-medium transition-colors', category === c.value ? 'border-primary bg-primary text-white' : 'border-border text-fg-muted hover:bg-muted')"
        @click="category = c.value"
      >
        {{ c.label }} <span class="opacity-70">{{ c.count }}</span>
      </button>
    </div>

    <EmptyState v-if="!list.length" :icon="SearchX" title="Sin resultados" description="Prueba con otra palabra o elige otra categoría." />
    <ul v-else class="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
      <li v-for="t in list" :key="t.id">
        <button
          type="button"
          :aria-label="`Usar plantilla ${t.name}`"
          :aria-current="current === t.id ? 'true' : undefined"
          :class="
            cn(
              'group block w-full overflow-hidden rounded-xl border bg-surface text-left shadow-card transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              current === t.id ? 'border-primary ring-2 ring-primary' : 'border-border hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-pop',
            )
          "
          @click="emit('select', t)"
        >
          <div class="relative border-b border-border">
            <TemplateThumb :template="t" />
            <span v-if="current === t.id" class="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full bg-primary px-2 py-0.5 text-[11px] font-semibold text-white shadow"><Check class="h-3 w-3" /> Actual</span>
            <span v-if="t.featured" class="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full bg-slate-950/80 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white shadow backdrop-blur" data-badge="insignia"><Sparkles class="h-3 w-3" aria-hidden="true" /> Nuevo · Insignia</span>
            <span v-if="current !== t.id" class="absolute inset-0 hidden items-center justify-center bg-slate-950/40 text-sm font-semibold text-white group-hover:flex group-focus-visible:flex">Usar esta plantilla</span>
          </div>
          <div class="p-3">
            <div class="flex items-center justify-between gap-2">
              <span class="truncate text-sm font-semibold text-fg">{{ t.name }}</span>
              <span class="flex shrink-0 -space-x-1" aria-hidden="true">
                <span v-for="(c, i) in swatches(t)" :key="i" class="h-3.5 w-3.5 rounded-full border border-white ring-1 ring-border" :style="{ background: c }" />
              </span>
            </div>
            <span class="mt-0.5 block text-[11px] font-medium uppercase tracking-wide text-primary">{{ TEMPLATE_CATEGORIES[t.category] }}</span>
            <span class="mt-1 line-clamp-2 block text-xs text-fg-muted">{{ t.description }}</span>
          </div>
        </button>
      </li>
    </ul>
  </div>
</template>
