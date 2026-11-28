<script setup lang="ts">
import { PLAN_LABELS, ROLE_LABELS } from '@vendeya/shared';
import { Check, ChevronsUpDown } from 'lucide-vue-next';
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import Avatar from '@/components/ui/Avatar.vue';
import DropdownItem from '@/components/ui/DropdownItem.vue';
import DropdownMenu from '@/components/ui/DropdownMenu.vue';
import { notifyError } from '@/lib/notify';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/stores/auth';
import { toast } from '@/stores/toast';

defineProps<{ collapsed?: boolean }>();
const auth = useAuthStore();
const router = useRouter();
const switching = ref(false);

async function switchTo(id: string) {
  if (id === auth.currentMerchantId || switching.value) return;
  switching.value = true;
  try {
    await auth.switchMerchant(id);
    toast.success(`Ahora estás en ${auth.currentMerchant?.name ?? 'el comercio'}`);
    await router.replace(auth.onboardingPending ? { name: 'onboarding' } : { name: 'dashboard' });
  } catch (e) {
    notifyError(e, 'No se pudo cambiar de comercio');
  } finally {
    switching.value = false;
  }
}
</script>

<template>
  <DropdownMenu align="start" label="Cambiar de comercio" class="w-64">
    <template #trigger>
      <button
        type="button"
        :class="cn('flex w-full items-center gap-2.5 rounded-lg p-1.5 text-left transition-colors hover:bg-muted', collapsed && 'justify-center')"
        :aria-label="`Comercio actual: ${auth.currentMerchant?.name ?? ''}. Cambiar de comercio`"
        :aria-busy="switching"
      >
        <Avatar :name="auth.currentMerchant?.name" square />
        <span v-if="!collapsed" class="min-w-0 flex-1">
          <span class="block truncate text-sm font-semibold text-fg">{{ auth.currentMerchant?.name }}</span>
          <span class="block truncate text-xs text-fg-muted">Plan {{ auth.plan ? PLAN_LABELS[auth.plan.code] : '' }}</span>
        </span>
        <ChevronsUpDown v-if="!collapsed" class="h-4 w-4 shrink-0 text-fg-muted" aria-hidden="true" />
      </button>
    </template>
    <p class="px-2.5 pb-1 pt-1.5 text-[11px] font-medium uppercase tracking-wide text-fg-muted">Tus comercios</p>
    <DropdownItem v-for="m in auth.merchants" :key="m.id" @select="switchTo(m.id)">
      <span class="flex items-center gap-2.5">
        <Avatar :name="m.name" size="sm" square />
        <span class="min-w-0 flex-1">
          <span class="block truncate">{{ m.name }}</span>
          <span class="block text-xs text-fg-muted">{{ ROLE_LABELS[m.role] }}</span>
        </span>
        <Check v-if="m.id === auth.currentMerchantId" class="h-4 w-4 text-primary" aria-label="Comercio actual" />
      </span>
    </DropdownItem>
  </DropdownMenu>
</template>
