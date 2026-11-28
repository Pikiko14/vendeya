<script setup lang="ts">
import { formatCOP, PLAN_LABELS, type PlanFeature } from '@vendeya/shared';
import { Check, Sparkles } from 'lucide-vue-next';
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import { FEATURE_LABELS, FEATURE_MIN_PLAN, PLAN_CATALOG } from '@/lib/plans';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/stores/auth';
import { useUiStore } from '@/stores/ui';
import Button from './ui/Button.vue';
import Dialog from './ui/Dialog.vue';

const ui = useUiStore();
const auth = useAuthStore();
const router = useRouter();

const open = computed({ get: () => ui.upgrade.open, set: (v: boolean) => (ui.upgrade = { ...ui.upgrade, open: v }) });
const feature = computed(() => ui.upgrade.feature as PlanFeature | undefined);
const target = computed(() => (feature.value ? FEATURE_MIN_PLAN[feature.value] : undefined));
const currentIdx = computed(() => PLAN_CATALOG.findIndex((p) => p.code === auth.plan?.code));
const plans = computed(() => PLAN_CATALOG.filter((_, i) => i > currentIdx.value));

const title = computed(() =>
  feature.value && FEATURE_LABELS[feature.value] ? `${FEATURE_LABELS[feature.value]} no está en tu plan` : 'Mejora tu plan',
);

function goPlan() {
  open.value = false;
  void router.push({ name: 'settings-plan' });
}
</script>

<template>
  <Dialog v-model:open="open" size="lg">
    <template #header>
      <div class="flex items-start gap-3">
        <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-amber-400 text-white">
          <Sparkles class="h-5 w-5" />
        </span>
        <div>
          <h2 class="text-base font-semibold text-fg">{{ title }}</h2>
          <p class="mt-0.5 text-sm text-fg-muted">
            {{ ui.upgrade.message ?? `Estás en el plan ${auth.plan?.name ?? 'Gratis'}. Desbloquea más funciones para vender más.` }}
          </p>
        </div>
      </div>
    </template>
    <div class="grid gap-3 sm:grid-cols-2">
      <div
        v-for="p in plans"
        :key="p.code"
        :class="cn('rounded-xl border p-4', p.code === target ? 'border-primary ring-2 ring-primary/20' : 'border-border')"
      >
        <div class="flex items-center justify-between">
          <p class="font-semibold text-fg">{{ PLAN_LABELS[p.code] }}</p>
          <span v-if="p.code === target" class="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">Recomendado</span>
        </div>
        <p class="mt-1 text-xl font-semibold text-fg">{{ formatCOP(p.price) }}<span class="text-sm font-normal text-fg-muted"> /mes</span></p>
        <ul class="mt-3 space-y-1.5">
          <li v-for="h in p.highlights" :key="h" class="flex gap-2 text-sm text-fg-muted">
            <Check class="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />{{ h }}
          </li>
        </ul>
      </div>
    </div>
    <p v-if="!plans.length" class="text-sm text-fg-muted">Ya tienes el plan más completo.</p>
    <template #footer>
      <Button variant="outline" @click="open = false">Ahora no</Button>
      <Button @click="goPlan"><Sparkles class="h-4 w-4" /> Mejorar mi plan</Button>
    </template>
  </Dialog>
</template>
