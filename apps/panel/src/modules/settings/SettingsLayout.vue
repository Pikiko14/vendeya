<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/stores/auth';
import { SETTINGS_SECTIONS, sectionRoles } from './sections';

const route = useRoute();
const auth = useAuthStore();
/** El contador y solo lectura solo ven Datos fiscales y Sedes. */
const sections = computed(() => SETTINGS_SECTIONS.filter((s) => auth.hasRole(...sectionRoles(s))));
const isActive = (path: string) => route.path === `/configuracion/${path}` || route.path.startsWith(`/configuracion/${path}/`);
</script>

<template>
  <div class="page-container">
    <h1 class="sr-only">Configuración</h1>
    <div class="lg:grid lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-8">
      <nav aria-label="Secciones de configuración" class="-mx-4 mb-6 border-b border-border px-4 lg:mx-0 lg:mb-0 lg:border-0 lg:px-0">
        <p class="mb-2 hidden px-3 text-xs font-medium uppercase tracking-wide text-fg-muted lg:block">Configuración</p>
        <ul class="scrollbar-none flex gap-1 overflow-x-auto lg:sticky lg:top-20 lg:flex-col">
          <li v-for="s in sections" :key="s.name" class="shrink-0">
            <RouterLink
              :to="{ name: s.name }"
              :aria-current="isActive(s.path) ? 'page' : undefined"
              :class="
                cn(
                  'flex items-center gap-2.5 whitespace-nowrap px-3 text-sm font-medium transition-colors',
                  'h-10 border-b-2 lg:h-9 lg:rounded-lg lg:border-b-0',
                  isActive(s.path) ? 'border-primary text-fg lg:bg-muted' : 'border-transparent text-fg-muted hover:text-fg lg:hover:bg-muted/60',
                )
              "
            >
              <component :is="s.icon" class="hidden h-4 w-4 lg:block" aria-hidden="true" />
              {{ s.label }}
            </RouterLink>
          </li>
        </ul>
      </nav>
      <div class="min-w-0">
        <RouterView />
      </div>
    </div>
  </div>
</template>
