<script setup lang="ts">
import { Check, LogOut } from 'lucide-vue-next';
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import Logo from '@/components/Logo.vue';
import ThemeToggle from '@/components/ThemeToggle.vue';
import Button from '@/components/ui/Button.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import { notifyError } from '@/lib/notify';
import type { Merchant } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { merchantApi, type MerchantPatch } from '../settings/api';
import StepBrand from './steps/StepBrand.vue';
import StepBusiness from './steps/StepBusiness.vue';
import StepLocation from './steps/StepLocation.vue';
import StepPayments from './steps/StepPayments.vue';
import StepWhatsapp from './steps/StepWhatsapp.vue';

const auth = useAuthStore();
const router = useRouter();
const merchant = ref<Merchant | null>(null);
const step = ref(1);
const saving = ref(false);

const STEPS = [
  { n: 1, label: 'Tu negocio', component: StepBusiness },
  { n: 2, label: 'Marca', component: StepBrand },
  { n: 3, label: 'Primera sede', component: StepLocation },
  { n: 4, label: 'Pagos', component: StepPayments },
  { n: 5, label: 'WhatsApp', component: StepWhatsapp },
];
const current = computed(() => STEPS[step.value - 1]!);
const progress = computed(() => ((step.value - 1) / STEPS.length) * 100);

onMounted(async () => {
  try {
    merchant.value = await merchantApi.get();
    step.value = Math.min(Math.max(merchant.value.onboardingStep || 1, 1), 5);
  } catch (e) {
    notifyError(e, 'No pudimos cargar tu negocio');
  }
});

/** Guarda el avance (y cambios del paso) y pasa al siguiente. */
async function advance(patch: MerchantPatch = {}) {
  saving.value = true;
  try {
    const finishing = step.value === 5;
    merchant.value = await merchantApi.update({
      ...patch,
      onboardingStep: Math.min(step.value + 1, 5),
      ...(finishing ? { onboardingDone: true } : {}),
    });
    if (finishing) {
      auth.markOnboardingDone();
      await auth.loadMe().catch(() => undefined);
      toast.success('¡Tu tienda está lista!', 'Ya puedes empezar a vender con VendeYa.');
      await router.replace({ name: 'dashboard' });
      return;
    }
    step.value++;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } catch (e) {
    notifyError(e, 'No se pudo guardar');
  } finally {
    saving.value = false;
  }
}

function back() {
  if (step.value > 1) step.value--;
}

async function logout() {
  await auth.logout();
  await router.replace({ name: 'login' });
}
</script>

<template>
  <div class="min-h-dvh bg-bg">
    <header class="sticky top-0 z-20 border-b border-border bg-surface/80 backdrop-blur-md">
      <div class="mx-auto flex h-14 max-w-3xl items-center justify-between px-4">
        <Logo />
        <div class="flex items-center gap-1">
          <ThemeToggle />
          <Button variant="ghost" size="sm" @click="logout"><LogOut class="h-4 w-4" /> Salir</Button>
        </div>
      </div>
      <div
        class="h-1 bg-muted"
        role="progressbar"
        :aria-valuenow="step"
        aria-valuemin="1"
        aria-valuemax="5"
        :aria-valuetext="`Paso ${step} de 5: ${current.label}`"
      >
        <div class="h-full bg-primary transition-[width] duration-500" :style="{ width: `${Math.max(progress, 4)}%` }" />
      </div>
    </header>

    <div class="mx-auto max-w-3xl px-4 py-8">
      <ol class="mb-8 hidden items-center gap-2 sm:flex" aria-label="Pasos del asistente">
        <li v-for="s in STEPS" :key="s.n" class="flex flex-1 items-center gap-2">
          <span
            :class="
              cn(
                'flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
                s.n < step ? 'bg-primary text-primary-fg' : s.n === step ? 'bg-primary/15 text-primary ring-2 ring-primary' : 'bg-muted text-fg-muted',
              )
            "
            :aria-current="s.n === step ? 'step' : undefined"
          >
            <Check v-if="s.n < step" class="h-4 w-4" aria-hidden="true" />
            <template v-else>{{ s.n }}</template>
          </span>
          <span :class="cn('truncate text-sm', s.n === step ? 'font-medium text-fg' : 'text-fg-muted')">{{ s.label }}</span>
          <span v-if="s.n < 5" class="h-px flex-1 bg-border" aria-hidden="true" />
        </li>
      </ol>
      <p class="mb-2 text-sm font-medium text-primary sm:hidden">Paso {{ step }} de 5 · {{ current.label }}</p>

      <div v-if="!merchant" class="space-y-4 rounded-2xl border border-border bg-surface p-6">
        <Skeleton class="h-7 w-1/2" />
        <Skeleton :lines="3" />
        <Skeleton class="h-10 w-32" />
      </div>
      <component :is="current.component" v-else :key="step" :merchant="merchant" :saving="saving" @next="advance" @back="back" />
    </div>
  </div>
</template>
