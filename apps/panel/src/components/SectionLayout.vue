<script setup lang="ts">
import { Lock } from 'lucide-vue-next';
import { computed, type Component } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { cn } from '@/lib/utils';

/** Layout con sub-navegación (lateral en escritorio, pestañas con scroll en celular). */
export interface Section {
  name: string;
  label: string;
  icon: Component;
  locked?: boolean;
  badge?: number;
  /** Encabezado de grupo (p. ej. "Avanzado"): se muestra antes de la primera sección del grupo. */
  group?: string;
}

/** `wide`: pantallas de trabajo que necesitan todo el ancho (la sub-navegación pasa a pestañas). */
const props = defineProps<{ title: string; sections: Section[]; wide?: boolean }>();
const route = useRoute();
const router = useRouter();
/** Activa la sección cuya ruta es el prefijo más largo de la ruta actual. */
const activeName = computed(() => {
  let best: { name: string; len: number } | null = null;
  for (const s of props.sections) {
    const path = router.resolve({ name: s.name }).path;
    if ((route.path === path || route.path.startsWith(`${path}/`)) && (!best || path.length > best.len)) best = { name: s.name, len: path.length };
  }
  return best?.name ?? null;
});
const isActive = (name: string) => activeName.value === name;
/** Muestra el encabezado cuando el grupo cambia respecto a la sección anterior. */
const groupStart = (i: number) => {
  const g = props.sections[i]?.group;
  return !!g && g !== props.sections[i - 1]?.group;
};
</script>

<template>
  <div :class="cn('page-container', wide && 'max-w-[88rem]')">
    <h1 class="sr-only">{{ title }}</h1>
    <slot name="top" />
    <div :class="!wide && 'lg:grid lg:grid-cols-[210px_minmax(0,1fr)] lg:gap-8'">
      <nav :aria-label="`Secciones de ${title}`" :class="cn('-mx-4 mb-6 border-b border-border px-4', !wide && 'lg:mx-0 lg:mb-0 lg:border-0 lg:px-0')">
        <p v-if="!wide" class="mb-2 hidden px-3 text-xs font-medium uppercase tracking-wide text-fg-muted lg:block">{{ title }}</p>
        <ul :class="cn('scrollbar-none flex gap-1 overflow-x-auto', !wide && 'lg:sticky lg:top-20 lg:flex-col')">
          <template v-for="(s, i) in sections" :key="s.name">
          <li v-if="groupStart(i)" :class="cn('flex shrink-0 items-center px-2 text-[11px] font-medium uppercase tracking-wide text-fg-muted', !wide && 'lg:mt-4 lg:px-3 lg:pb-1')">
            <span class="hidden lg:inline">{{ s.group }}</span>
            <span class="h-5 border-l border-border lg:hidden" aria-hidden="true" /><span class="sr-only lg:hidden">{{ s.group }}</span>
          </li>
          <li class="shrink-0">
            <RouterLink
              :to="{ name: s.name }"
              :aria-current="isActive(s.name) ? 'page' : undefined"
              :class="
                cn(
                  'flex h-10 items-center gap-2.5 whitespace-nowrap border-b-2 px-3 text-sm font-medium transition-colors',
                  !wide && 'lg:h-9 lg:rounded-lg lg:border-b-0',
                  isActive(s.name) ? cn('border-primary text-fg', !wide && 'lg:bg-muted') : cn('border-transparent text-fg-muted hover:text-fg', !wide && 'lg:hover:bg-muted/60'),
                )
              "
            >
              <component :is="s.icon" :class="cn('hidden h-4 w-4', !wide && 'lg:block')" aria-hidden="true" />
              <span class="flex-1">{{ s.label }}</span>
              <span v-if="s.badge" class="rounded-full bg-primary px-1.5 text-[11px] font-semibold text-primary-fg">{{ s.badge }}</span>
              <Lock v-if="s.locked" class="h-3.5 w-3.5 opacity-70" aria-label="Requiere mejorar el plan" />
            </RouterLink>
          </li>
          </template>
        </ul>
      </nav>
      <div class="min-w-0"><RouterView /></div>
    </div>
  </div>
</template>
