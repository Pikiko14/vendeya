<script setup lang="ts">
import { formatDate, PLAN_LABELS, ROLE_LABELS } from '@vendeya/shared';
import { ArrowRight, Check, CreditCard, MapPin, ShieldCheck, Sparkles, Truck, Users } from 'lucide-vue-next';
import { computed, onMounted, ref, type Component } from 'vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import type { DeliveryZone, Location, Merchant } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/stores/auth';
import { useUiStore } from '@/stores/ui';
import { locationsApi, merchantApi, teamApi, zonesApi } from '../settings/api';

const auth = useAuthStore();
const ui = useUiStore();
const loading = ref(true);
const merchant = ref<Merchant | null>(null);
const locations = ref<Location[]>([]);
const zones = ref<DeliveryZone[]>([]);
const teamSize = ref(0);
const isAdmin = computed(() => auth.hasRole('OWNER', 'ADMIN'));

const greeting = computed(() => {
  const h = Number(new Intl.DateTimeFormat('es-CO', { hour: 'numeric', hourCycle: 'h23', timeZone: 'America/Bogota' }).format(new Date()));
  return h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches';
});
const firstName = computed(() => auth.user?.name.split(' ')[0] ?? '');

onMounted(async () => {
  try {
    const [m, l, z, t] = await Promise.allSettled([
      merchantApi.get(),
      locationsApi.list(),
      zonesApi.list(),
      isAdmin.value ? teamApi.list() : Promise.resolve({ members: [], invitations: [] }),
    ]);
    if (m.status === 'fulfilled') merchant.value = m.value;
    if (l.status === 'fulfilled') locations.value = l.value;
    if (z.status === 'fulfilled') zones.value = z.value;
    if (t.status === 'fulfilled') teamSize.value = t.value.members.length + t.value.invitations.length;
  } finally {
    loading.value = false;
  }
});

interface Task {
  id: string;
  title: string;
  description: string;
  icon: Component;
  done: boolean;
  to: string;
  cta: string;
}

const tasks = computed<Task[]>(() => {
  const loc = locations.value[0];
  const pm = merchant.value?.paymentMethods ?? [];
  return [
    {
      id: 'location',
      title: 'Completa la dirección de tu sede',
      description: 'Ubícala en el mapa para calcular domicilios y mostrar la sede más cercana.',
      icon: MapPin,
      done: !!loc?.address && loc.lat !== null,
      to: loc ? `/configuracion/sedes/${loc.id}` : '/configuracion/sedes',
      cta: 'Editar sede',
    },
    {
      id: 'zones',
      title: 'Crea tus zonas de entrega',
      description: 'Define barrios o un radio con costo, pedido mínimo y tiempo estimado.',
      icon: Truck,
      done: zones.value.length > 0,
      to: '/configuracion/zonas',
      cta: 'Crear zona',
    },
    {
      id: 'payments',
      title: 'Configura cómo te pagan',
      description: 'Nequi, Daviplata, Bre-B, transferencia o contraentrega.',
      icon: CreditCard,
      done: pm.filter((p) => p.enabled).length > 1 || pm.some((p) => p.enabled && p.code !== 'CASH_ON_DELIVERY'),
      to: '/configuracion/pagos',
      cta: 'Configurar pagos',
    },
    {
      id: 'team',
      title: 'Invita a tu equipo',
      description: 'Vendedores, bodegueros y agentes de chat con permisos por sede.',
      icon: Users,
      done: teamSize.value > 1,
      to: '/configuracion/equipo',
      cta: 'Invitar',
    },
    {
      id: 'mfa',
      title: 'Activa la verificación en dos pasos',
      description: 'Protege tu cuenta con un código de tu celular al iniciar sesión.',
      icon: ShieldCheck,
      done: !!auth.user?.mfaEnabled,
      to: '/perfil#seguridad',
      cta: 'Activar',
    },
  ];
});

const doneCount = computed(() => tasks.value.filter((t) => t.done).length);
</script>

<template>
  <div class="page-container space-y-6">
    <div class="flex flex-wrap items-end justify-between gap-4">
      <div>
        <p class="text-sm text-fg-muted">{{ formatDate(new Date()) }}</p>
        <h1 class="mt-1 text-2xl font-semibold tracking-tight text-fg">{{ greeting }}, {{ firstName }}</h1>
        <p class="mt-1 text-sm text-fg-muted">
          {{ auth.currentMerchant?.name }} · {{ auth.role ? ROLE_LABELS[auth.role] : '' }}
        </p>
      </div>
      <Badge v-if="auth.plan" variant="primary" class="px-3 py-1 text-sm">Plan {{ PLAN_LABELS[auth.plan.code] }}</Badge>
    </div>

    <div class="grid gap-6 lg:grid-cols-3">
      <Card v-if="isAdmin" class="min-w-0 lg:col-span-2" :padded="false">
        <template #header>
          <div class="w-full">
            <div class="flex items-center justify-between gap-3">
              <div>
                <h2 class="text-[15px] font-semibold text-fg">Deja lista tu tienda</h2>
                <p class="mt-0.5 text-sm text-fg-muted">Completa estos pasos para empezar a vender con todo.</p>
              </div>
              <span class="text-sm font-medium tabular-nums text-fg-muted">{{ doneCount }}/{{ tasks.length }}</span>
            </div>
            <div class="mt-3 h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" :aria-valuenow="doneCount" aria-valuemin="0" :aria-valuemax="tasks.length" aria-label="Progreso de configuración">
              <div class="h-full rounded-full bg-primary transition-[width] duration-500" :style="{ width: `${(doneCount / tasks.length) * 100}%` }" />
            </div>
          </div>
        </template>
        <ul v-if="loading" class="space-y-3 p-5">
          <li v-for="i in 4" :key="i" class="flex gap-3"><Skeleton class="h-9 w-9 rounded-full" /><Skeleton :lines="2" class="flex-1" /></li>
        </ul>
        <ul v-else class="mt-4 divide-y divide-border border-t border-border">
          <li v-for="t in tasks" :key="t.id" class="flex items-center gap-3 px-5 py-3.5">
            <span
              :class="cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-full', t.done ? 'bg-success/10 text-success' : 'bg-muted text-fg-muted')"
              :aria-label="t.done ? 'Completado' : 'Pendiente'"
            >
              <Check v-if="t.done" class="h-4 w-4" />
              <component :is="t.icon" v-else class="h-4 w-4" />
            </span>
            <div class="min-w-0 flex-1">
              <p :class="cn('text-sm font-medium', t.done ? 'text-fg-muted line-through' : 'text-fg')">{{ t.title }}</p>
              <p class="truncate text-xs text-fg-muted">{{ t.description }}</p>
            </div>
            <Button v-if="!t.done" :to="t.to" variant="outline" size="sm">{{ t.cta }}</Button>
          </li>
        </ul>
      </Card>

      <div :class="cn('min-w-0 space-y-6', !isAdmin && 'lg:col-span-3')">
        <Card title="Tu negocio">
          <dl v-if="!loading" class="space-y-3 text-sm">
            <div class="flex justify-between gap-3"><dt class="text-fg-muted">Sedes</dt><dd class="font-medium tabular-nums text-fg">{{ locations.length }}<span v-if="auth.plan?.maxLocations" class="text-fg-muted"> / {{ auth.plan.maxLocations }}</span></dd></div>
            <div class="flex justify-between gap-3"><dt class="text-fg-muted">Zonas de entrega</dt><dd class="font-medium tabular-nums text-fg">{{ zones.length }}</dd></div>
            <div v-if="isAdmin" class="flex justify-between gap-3"><dt class="text-fg-muted">Equipo</dt><dd class="font-medium tabular-nums text-fg">{{ teamSize }}<span v-if="auth.plan?.maxUsers" class="text-fg-muted"> / {{ auth.plan.maxUsers }}</span></dd></div>
            <div class="flex justify-between gap-3"><dt class="text-fg-muted">Catálogo</dt><dd class="truncate font-medium text-fg">vendeya.co/t/{{ auth.currentMerchant?.slug }}</dd></div>
          </dl>
          <Skeleton v-else :lines="4" />
        </Card>

        <div v-if="auth.plan && auth.plan.code !== 'DISTRIBUTOR'" class="relative overflow-hidden rounded-xl bg-slate-950 p-5 text-white">
          <div class="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-indigo-500/40 blur-2xl" />
          <Sparkles class="relative h-5 w-5 text-amber-300" aria-hidden="true" />
          <p class="relative mt-3 font-semibold">Vende más con inteligencia artificial</p>
          <p class="relative mt-1 text-sm text-slate-300">Bot con IA, lectura de comprobantes y pedidos en texto libre: exclusivo del plan Distribuidor.</p>
          <button type="button" class="relative mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-amber-300 hover:underline" @click="ui.showUpgrade({ feature: 'ai' })">
            Conocer el plan Distribuidor <ArrowRight class="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
