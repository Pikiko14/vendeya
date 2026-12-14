<script setup lang="ts">
import { ROLE_LABELS } from '@vendeya/shared';
import { CircleHelp, Compass, Keyboard, LogOut, Monitor, Moon, Sun, UserRound } from 'lucide-vue-next';
import { useRouter } from 'vue-router';
import Avatar from '@/components/ui/Avatar.vue';
import DropdownItem from '@/components/ui/DropdownItem.vue';
import DropdownMenu from '@/components/ui/DropdownMenu.vue';
import { cn } from '@/lib/utils';
import { useTourStore } from '@/modules/help/tourStore';
import { useAuthStore } from '@/stores/auth';
import { useUiStore, type ThemePref } from '@/stores/ui';

const auth = useAuthStore();
const ui = useUiStore();
const router = useRouter();
const tour = useTourStore();

const themes: { value: ThemePref; label: string; icon: unknown }[] = [
  { value: 'light', label: 'Claro', icon: Sun },
  { value: 'dark', label: 'Oscuro', icon: Moon },
  { value: 'system', label: 'Sistema', icon: Monitor },
];

async function logout() {
  await auth.logout();
  await router.replace({ name: 'login' });
}
</script>

<template>
  <DropdownMenu align="end" label="Menú de usuario" class="w-64">
    <template #trigger>
      <button type="button" class="rounded-full focus-visible:ring-2 focus-visible:ring-ring" aria-label="Abrir menú de usuario">
        <Avatar :name="auth.user?.name" />
      </button>
    </template>
    <div class="px-2.5 py-2">
      <p class="truncate text-sm font-medium text-fg">{{ auth.user?.name }}</p>
      <p class="truncate text-xs text-fg-muted">{{ auth.user?.email }}</p>
      <p v-if="auth.role" class="mt-1 text-xs text-fg-muted">{{ ROLE_LABELS[auth.role] }}</p>
    </div>
    <div class="my-1 h-px bg-border" />
    <DropdownItem :icon="UserRound" :to="{ name: 'profile' }">Mi perfil y seguridad</DropdownItem>
    <DropdownItem :icon="CircleHelp" :to="{ name: 'help' }">Centro de ayuda</DropdownItem>
    <DropdownItem :icon="Compass" @select="tour.start()">Ver el recorrido guiado</DropdownItem>
    <DropdownItem :icon="Keyboard" shortcut="?" @select="ui.shortcutsOpen = true">Atajos de teclado</DropdownItem>
    <div class="my-1 h-px bg-border" />
    <div class="px-2.5 py-1.5">
      <p class="mb-1.5 text-xs text-fg-muted">Tema</p>
      <div class="grid grid-cols-3 gap-1 rounded-lg bg-muted p-0.5" role="radiogroup" aria-label="Tema">
        <button
          v-for="t in themes"
          :key="t.value"
          type="button"
          role="radio"
          :aria-checked="ui.theme === t.value"
          :class="cn('flex items-center justify-center gap-1 rounded-md py-1 text-xs', ui.theme === t.value ? 'bg-surface text-fg shadow-sm' : 'text-fg-muted hover:text-fg')"
          @click="ui.theme = t.value"
        >
          <component :is="t.icon" class="h-3.5 w-3.5" aria-hidden="true" />{{ t.label }}
        </button>
      </div>
    </div>
    <div class="my-1 h-px bg-border" />
    <DropdownItem :icon="LogOut" danger @select="logout">Cerrar sesión</DropdownItem>
  </DropdownMenu>
</template>
