<script setup lang="ts">
import { Check } from 'lucide-vue-next';
import { BASE_INCLUDED, cop, displayPrice, highlightedPlan, planFeatures, planLimits, yearlySavingsMonths, type PublicPlan } from '~/utils/landing';

/** Planes y precios: siempre los del API (GET /billing/plans), nunca escritos a mano. */
const props = defineProps<{ plans: PublicPlan[]; register: string }>();
const cycle = ref<'monthly' | 'yearly'>('monthly');
const hot = computed(() => highlightedPlan(props.plans));
const savings = computed(() => Math.max(0, ...props.plans.map(yearlySavingsMonths)));
const savingsLabel = computed(() => (savings.value === 1 ? '1 mes gratis' : `${savings.value} meses gratis`));
const cta = (p: PublicPlan) => (p.priceMonthly <= 0 ? 'Empezar gratis' : `Empezar con ${p.name}`);
</script>

<template>
  <div>
    <div v-if="plans.length" class="lp-head" style="margin-bottom: 40px">
      <div class="lp-toggle" role="group" aria-label="Forma de pago">
        <button type="button" :aria-pressed="cycle === 'monthly'" @click="cycle = 'monthly'">Mensual</button>
        <button type="button" :aria-pressed="cycle === 'yearly'" @click="cycle = 'yearly'">
          Anual <small v-if="savings > 0">{{ savingsLabel }}</small>
        </button>
      </div>
    </div>

    <div v-if="plans.length" class="lp-plans">
      <article v-for="p in plans" :key="p.code" class="lp-plan lp-reveal" :class="{ 'is-hot': p.code === hot }" :aria-labelledby="`plan-${p.code}`">
        <span v-if="p.code === hot" class="lp-plan-badge">Recomendado</span>
        <h3 :id="`plan-${p.code}`" class="lp-plan-name">{{ p.name }}</h3>
        <p class="lp-price" aria-live="polite">
          <b>{{ cop(displayPrice(p, cycle).main) }}</b>
          <span>{{ displayPrice(p, cycle).note }}</span>
        </p>
        <p v-if="cycle === 'yearly' && yearlySavingsMonths(p) > 0" class="lp-plan-sub">Ahorras {{ cop(p.priceMonthly * 12 - p.priceYearly) }} al año</p>
        <hr />
        <ul>
          <li v-for="t in planLimits(p)" :key="t"><Check aria-hidden="true" />{{ t }}</li>
          <li v-for="t in BASE_INCLUDED" :key="t"><Check aria-hidden="true" />{{ t }}</li>
          <li v-for="t in planFeatures(p)" :key="t"><Check aria-hidden="true" />{{ t }}</li>
          <li v-if="p.features.includes('watermark')"><Check aria-hidden="true" />Tu catálogo muestra «Hecho con VendeYa»</li>
        </ul>
        <a :href="register" class="lp-btn lp-btn-block" :class="p.code === hot ? 'lp-btn-primary' : 'lp-btn-ghost'">{{ cta(p) }}</a>
      </article>
    </div>
    <div v-else class="lp-card" style="text-align: center; max-width: 560px; margin: 0 auto">
      <p class="lp-text">No pudimos cargar los precios en este momento. Puedes crear tu tienda gratis y ver todos los planes desde tu panel.</p>
      <a :href="register" class="lp-btn lp-btn-primary" style="margin-top: 18px">Crear mi tienda gratis</a>
    </div>
    <p v-if="plans.length" class="lp-note">Empiezas gratis y cambias de plan cuando lo necesites desde tu panel. Las campañas de WhatsApp tienen además un costo por mensaje, que ves antes de enviarlas.</p>
  </div>
</template>
