<script setup lang="ts">
import { PLAN_LABELS, type PlanFeature } from '@vendeya/shared';
import { Lock, Sparkles } from 'lucide-vue-next';
import { computed } from 'vue';
import { FEATURE_LABELS, FEATURE_MIN_PLAN } from '@/lib/plans';
import { useUiStore } from '@/stores/ui';
import Button from './ui/Button.vue';

const props = defineProps<{ feature: PlanFeature; title?: string; description?: string; compact?: boolean }>();
const ui = useUiStore();

const planName = computed(() => {
  const code = FEATURE_MIN_PLAN[props.feature];
  return code ? PLAN_LABELS[code] : 'un plan superior';
});
const isAi = computed(() => props.feature === 'ai');
</script>

<template>
  <div v-if="compact" class="inline-flex items-center gap-2 text-sm text-fg-muted">
    <Lock class="h-3.5 w-3.5" aria-hidden="true" />
    <span>Disponible desde el plan {{ planName }}.</span>
    <button type="button" class="font-medium text-primary hover:underline" @click="ui.showUpgrade({ feature })">Mejora tu plan</button>
  </div>
  <div v-else class="relative overflow-hidden rounded-xl border border-dashed border-border bg-muted/30 p-5">
    <div class="flex flex-col gap-4 sm:flex-row sm:items-center">
      <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-surface text-fg-muted shadow-card">
        <Lock class="h-5 w-5" aria-hidden="true" />
      </span>
      <div class="min-w-0 flex-1">
        <p class="font-medium text-fg">{{ title ?? FEATURE_LABELS[feature] ?? 'Función bloqueada' }}</p>
        <p class="mt-0.5 text-sm text-fg-muted">
          {{ description ?? (isAi ? 'La inteligencia artificial es exclusiva del plan Distribuidor.' : `Disponible desde el plan ${planName}.`) }}
        </p>
      </div>
      <Button variant="outline" size="sm" @click="ui.showUpgrade({ feature })">
        <Sparkles class="h-4 w-4" /> {{ isAi ? 'Subir a Distribuidor' : 'Mejora tu plan' }}
      </Button>
    </div>
  </div>
</template>
