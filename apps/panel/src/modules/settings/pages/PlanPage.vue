<script setup lang="ts">
import { formatCOP, PLAN_LABELS, type PlanFeature } from '@vendeya/shared';
import { Check, Lock, Mail, Sparkles } from 'lucide-vue-next';
import { computed, onMounted, ref } from 'vue';
import PageHeader from '@/components/PageHeader.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import { FEATURE_LABELS, PLAN_CATALOG, SALES_EMAIL } from '@/lib/plans';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/stores/auth';
import { locationsApi, teamApi } from '../api';

const auth = useAuthStore();
const usage = ref<{ locations: number | null; users: number | null }>({ locations: null, users: null });

onMounted(async () => {
  const [l, t] = await Promise.allSettled([locationsApi.list(), teamApi.list()]);
  usage.value = {
    locations: l.status === 'fulfilled' ? l.value.length : null,
    users: t.status === 'fulfilled' ? t.value.members.length + t.value.invitations.length : null,
  };
});

const currentIdx = computed(() => PLAN_CATALOG.findIndex((p) => p.code === auth.plan?.code));
const limits = computed(() => [
  { label: 'Sedes', used: usage.value.locations, max: auth.plan?.maxLocations ?? null },
  { label: 'Usuarios (incluye invitaciones)', used: usage.value.users, max: auth.plan?.maxUsers ?? null },
  { label: 'Productos (SKU)', used: null, max: auth.plan?.maxSkus ?? null },
  { label: 'Números de WhatsApp', used: null, max: auth.plan?.maxWhatsappNumbers ?? null },
  { label: 'Destinatarios de campañas al mes', used: null, max: auth.plan?.campaignRecipientsMonthly ?? null },
  { label: 'Créditos de IA al mes', used: null, max: auth.plan?.aiCreditsMonthly ?? null },
]);
const features = Object.keys(FEATURE_LABELS) as PlanFeature[];
const fmt = (n: number | null) => (n === null ? 'Ilimitado' : n.toLocaleString('es-CO'));
const mailto = (plan: string) =>
  `mailto:${SALES_EMAIL}?subject=${encodeURIComponent(`Quiero cambiar al plan ${plan}`)}&body=${encodeURIComponent(`Comercio: ${auth.currentMerchant?.name ?? ''}`)}`;
</script>

<template>
  <div class="space-y-6">
    <PageHeader title="Tu plan" description="Límites y funciones incluidas. Puedes cambiar de plan cuando quieras; el pago anual trae 2 meses gratis." />

    <Card v-if="auth.plan">
      <div class="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p class="text-sm text-fg-muted">Plan actual</p>
          <p class="mt-1 text-2xl font-semibold text-fg">{{ PLAN_LABELS[auth.plan.code] }}</p>
          <Badge v-if="auth.plan.subscriptionStatus === 'EXPIRED'" variant="danger" class="mt-2">Suscripción vencida</Badge>
        </div>
        <p class="text-2xl font-semibold text-fg">
          {{ formatCOP(PLAN_CATALOG[currentIdx]?.price ?? 0) }}<span class="text-sm font-normal text-fg-muted"> /mes</span>
        </p>
      </div>
      <dl class="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div v-for="l in limits" :key="l.label" class="rounded-xl border border-border p-4">
          <dt class="text-xs text-fg-muted">{{ l.label }}</dt>
          <dd class="mt-1 text-lg font-semibold tabular-nums text-fg">
            <template v-if="l.used !== null">{{ l.used.toLocaleString('es-CO') }} <span class="text-sm font-normal text-fg-muted">de {{ fmt(l.max) }}</span></template>
            <template v-else>{{ fmt(l.max) }}</template>
          </dd>
          <div v-if="l.used !== null && l.max" class="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
            <div :class="cn('h-full rounded-full', l.used >= l.max ? 'bg-danger' : 'bg-primary')" :style="{ width: `${Math.min(100, (l.used / l.max) * 100)}%` }" />
          </div>
        </div>
      </dl>
      <div class="mt-6">
        <p class="mb-2 text-sm font-medium text-fg">Funciones</p>
        <ul class="grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
          <li v-for="f in features" :key="f" :class="cn('flex items-center gap-2 text-sm', auth.can(f) ? 'text-fg' : 'text-fg-muted')">
            <Check v-if="auth.can(f)" class="h-4 w-4 text-success" aria-label="Incluida" />
            <Lock v-else class="h-3.5 w-3.5" aria-label="No incluida" />
            {{ FEATURE_LABELS[f] }}
          </li>
        </ul>
      </div>
    </Card>

    <div class="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
      <div
        v-for="(p, i) in PLAN_CATALOG"
        :key="p.code"
        :class="cn('flex flex-col rounded-xl border bg-surface p-5 shadow-card', i === currentIdx ? 'border-primary ring-2 ring-primary/20' : 'border-border')"
      >
        <div class="flex items-center justify-between">
          <p class="font-semibold text-fg">{{ p.name }}</p>
          <Badge v-if="i === currentIdx" variant="primary">Actual</Badge>
        </div>
        <p class="mt-2 text-2xl font-semibold text-fg">{{ formatCOP(p.price) }}<span class="text-sm font-normal text-fg-muted"> /mes</span></p>
        <ul class="mt-4 flex-1 space-y-2">
          <li v-for="h in p.highlights" :key="h" class="flex gap-2 text-sm text-fg-muted"><Check class="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />{{ h }}</li>
        </ul>
        <Button v-if="i > currentIdx" :href="mailto(p.name)" class="mt-5" block><Sparkles class="h-4 w-4" /> Mejorar a {{ p.name }}</Button>
        <Button v-else-if="i < currentIdx" :href="mailto(p.name)" variant="outline" class="mt-5" block><Mail class="h-4 w-4" /> Cambiar a {{ p.name }}</Button>
      </div>
    </div>
    <p class="text-sm text-fg-muted">Para cambiar de plan escríbenos a {{ SALES_EMAIL }}; lo activamos el mismo día hábil.</p>
  </div>
</template>
