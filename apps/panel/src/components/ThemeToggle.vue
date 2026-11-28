<script setup lang="ts">
import { Moon, Sun } from 'lucide-vue-next';
import { useUiStore } from '@/stores/ui';
import Button from './ui/Button.vue';

const ui = useUiStore();
</script>

<template>
  <Button variant="ghost" size="icon" :aria-label="ui.isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'" :aria-pressed="ui.isDark" @click="ui.toggleTheme()">
    <Sun v-if="ui.isDark" class="h-4 w-4" />
    <Moon v-else class="h-4 w-4" />
  </Button>
</template>
