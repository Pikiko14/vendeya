<script setup lang="ts">
import { BarChart3, Building2, Coins, Gem, LogOut, Settings2, ShieldAlert, Store } from 'lucide-vue-next';
import { useRouter } from 'vue-router';
import Logo from '@/components/Logo.vue';
import SectionLayout, { type Section } from '@/components/SectionLayout.vue';
import ThemeToggle from '@/components/ThemeToggle.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import { useAuthStore } from '@/stores/auth';

const auth = useAuthStore();
const router = useRouter();
const sections: Section[] = [
  { name: 'platform', label: 'Métricas', icon: BarChart3 },
  { name: 'platform-merchants', label: 'Comercios', icon: Building2 },
  { name: 'platform-plans', label: 'Planes', icon: Gem },
  { name: 'platform-settings', label: 'Configuración', icon: Settings2 },
  { name: 'platform-alerts', label: 'Alertas', icon: ShieldAlert },
  { name: 'platform-costs', label: 'Costos', icon: Coins },
];

async function logout() {
  await auth.logout();
  await router.replace({ name: 'login' });
}
</script>

<template>
  <div class="min-h-dvh bg-bg">
    <header class="sticky top-0 z-20 border-b border-border bg-surface/80 backdrop-blur-md">
      <div class="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4 sm:px-6 lg:px-8">
        <Logo />
        <Badge variant="primary">Plataforma</Badge>
        <div class="flex-1" />
        <Button v-if="auth.merchants.length" variant="ghost" size="sm" :to="{ name: 'dashboard' }"><Store class="h-4 w-4" /> <span class="hidden sm:inline">Ir a mi comercio</span></Button>
        <ThemeToggle />
        <span class="hidden text-sm text-fg-muted md:inline">{{ auth.user?.email }}</span>
        <Button variant="ghost" size="icon" aria-label="Cerrar sesión" title="Cerrar sesión" @click="logout"><LogOut class="h-4 w-4" /></Button>
      </div>
    </header>
    <SectionLayout title="Plataforma" :sections="sections" />
  </div>
</template>
