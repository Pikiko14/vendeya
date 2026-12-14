<script setup lang="ts">
import { ArrowLeft, ArrowRight, Lock, X } from 'lucide-vue-next';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import Button from '@/components/ui/Button.vue';
import { useFocusTrap } from '@/composables/useFocusTrap';
import { useNav } from '@/composables/useNav';
import { useAuthStore } from '@/stores/auth';
import { buildTourSteps, placeCard, type Rect } from '../tour';
import { useTourStore } from '../tourStore';

const tour = useTourStore();
const auth = useAuthStore();
const nav = useNav();
const router = useRouter();

const mq = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(max-width: 767px)') : null;
const mobile = ref(!!mq?.matches);
const onMq = () => (mobile.value = !!mq?.matches);

const steps = computed(() =>
  buildTourSteps(nav.items.value, {
    mobile: mobile.value,
    mobilePrimaryIds: nav.mobilePrimary.value.map((i) => i.id),
    firstName: auth.user?.name?.split(' ')[0],
  }),
);
const step = computed(() => steps.value[Math.min(tour.index, steps.value.length - 1)]);
const isFirst = computed(() => tour.index === 0);
const isLast = computed(() => tour.index >= steps.value.length - 1);

const card = ref<HTMLElement | null>(null);
const rect = ref<Rect | null>(null);
const pos = ref({ top: 0, left: 0 });
const viewport = ref({ width: 0, height: 0 });
/** La tarjeta se muestra solo cuando ya se midió (si no, aparecería un instante en la esquina). */
const ready = ref(false);

/** Busca el elemento visible con ese `data-tour` (la barra lateral y la inferior se ocultan según el tamaño). */
function findTarget(name: string): HTMLElement | null {
  const nodes = Array.from(document.querySelectorAll<HTMLElement>(`[data-tour="${name}"]`));
  return nodes.find((n) => n.getClientRects().length > 0) ?? null;
}

function measure() {
  viewport.value = { width: window.innerWidth, height: window.innerHeight };
  const el = step.value?.target ? findTarget(step.value.target) : null;
  if (el) {
    const r = el.getBoundingClientRect();
    rect.value = { top: r.top, left: r.left, width: r.width, height: r.height };
  } else rect.value = null;
  const c = card.value?.getBoundingClientRect();
  const p = placeCard(rect.value, viewport.value, { width: c?.width ?? 340, height: c?.height ?? 220 });
  pos.value = { top: p.top, left: p.left };
  ready.value = true;
}

async function refresh() {
  await nextTick();
  const el = step.value?.target ? findTarget(step.value.target) : null;
  el?.scrollIntoView({ block: 'nearest' });
  measure();
  card.value?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
  // Segunda medida: la tarjeta cambia de alto según el texto.
  requestAnimationFrame(measure);
}

function next() {
  if (isLast.value) return void tour.finish('COMPLETED');
  tour.index += 1;
}
function prev() {
  if (!isFirst.value) tour.index -= 1;
}
function skip() {
  void tour.finish(isLast.value ? 'COMPLETED' : 'SKIPPED');
}
async function goHelp() {
  await tour.finish('COMPLETED');
  await router.push({ name: 'help' });
}

function onKey(e: KeyboardEvent) {
  if (!tour.open) return;
  if (e.key === 'ArrowRight') next();
  else if (e.key === 'ArrowLeft') prev();
}

useFocusTrap(card, computed(() => tour.open), skip);

watch(
  () => [tour.open, tour.index, mobile.value],
  () => {
    if (tour.open) void refresh();
    else ready.value = false;
  },
);

onMounted(() => {
  mq?.addEventListener?.('change', onMq);
  window.addEventListener('resize', measure);
  window.addEventListener('keydown', onKey);
  if (tour.open) void refresh();
});
onBeforeUnmount(() => {
  mq?.removeEventListener?.('change', onMq);
  window.removeEventListener('resize', measure);
  window.removeEventListener('keydown', onKey);
});

const pad = 6;
const spotStyle = computed(() =>
  rect.value
    ? {
        top: `${rect.value.top - pad}px`,
        left: `${rect.value.left - pad}px`,
        width: `${rect.value.width + pad * 2}px`,
        height: `${rect.value.height + pad * 2}px`,
      }
    : null,
);
</script>

<template>
  <Teleport to="body">
    <div v-if="tour.open && step" class="fixed inset-0 z-[60]" data-testid="tour">
      <!-- Capa que bloquea el panel mientras dura el recorrido -->
      <div v-if="!spotStyle" class="absolute inset-0 bg-black/60" aria-hidden="true" />
      <div v-else class="absolute inset-0" aria-hidden="true" />
      <div
        v-if="spotStyle"
        class="pointer-events-none absolute rounded-xl outline outline-[3px] outline-offset-0 outline-primary transition-all duration-200"
        :style="{ ...spotStyle, boxShadow: '0 0 0 9999px rgb(0 0 0 / 0.62)' }"
        aria-hidden="true"
      />

      <div
        ref="card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        aria-describedby="tour-body"
        tabindex="-1"
        class="absolute w-[min(22rem,calc(100vw-1.5rem))] rounded-2xl border border-border bg-surface p-4 shadow-pop duration-200 focus:outline-none sm:p-5"
        :class="ready ? 'transition-[top,left]' : 'opacity-0'"
        :style="{ top: `${pos.top}px`, left: `${pos.left}px` }"
      >
        <div class="flex items-start justify-between gap-3">
          <p class="text-xs font-medium text-fg-muted" aria-live="polite">Paso {{ tour.index + 1 }} de {{ steps.length }}</p>
          <button type="button" class="-mr-1 -mt-1 rounded-md p-1.5 text-fg-muted hover:bg-muted hover:text-fg" aria-label="Cerrar el recorrido" @click="skip">
            <X class="h-4 w-4" />
          </button>
        </div>
        <h2 id="tour-title" class="mt-1 flex items-center gap-2 text-base font-semibold text-fg">
          {{ step.title }}
          <Lock v-if="step.locked" class="h-4 w-4 text-fg-muted" aria-hidden="true" />
        </h2>
        <p id="tour-body" class="mt-1.5 text-sm leading-relaxed text-fg-muted">{{ step.body }}</p>
        <p v-if="step.locked" class="mt-2 rounded-lg bg-muted px-3 py-2 text-xs text-fg-muted">
          Tu plan actual no incluye esta opción: la ves con un candado. Puedes mejorar tu plan cuando quieras en Configuración › Plan.
        </p>
        <p v-if="step.inMore" class="mt-2 text-xs text-fg-muted">En el celular la encuentras tocando <strong class="text-fg">Más</strong>, en la barra de abajo.</p>

        <div class="mt-4 flex items-center gap-2">
          <template v-if="isFirst">
            <Button variant="ghost" size="sm" @click="skip">Ahora no</Button>
            <div class="flex-1" />
            <Button size="sm" data-autofocus @click="next">Sí, muéstrame <ArrowRight class="h-4 w-4" /></Button>
          </template>
          <template v-else-if="isLast">
            <Button variant="outline" size="sm" @click="goHelp">Ver la ayuda</Button>
            <div class="flex-1" />
            <Button size="sm" data-autofocus @click="next">Terminar</Button>
          </template>
          <template v-else>
            <Button variant="ghost" size="sm" aria-label="Paso anterior" @click="prev"><ArrowLeft class="h-4 w-4" /> Atrás</Button>
            <button type="button" class="text-xs text-fg-muted underline-offset-4 hover:underline" @click="skip">Saltar</button>
            <div class="flex-1" />
            <Button size="sm" data-autofocus @click="next">Siguiente <ArrowRight class="h-4 w-4" /></Button>
          </template>
        </div>
      </div>
    </div>
  </Teleport>
</template>
