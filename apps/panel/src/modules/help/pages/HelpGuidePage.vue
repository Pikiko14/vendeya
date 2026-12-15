<script setup lang="ts">
import { ROLE_LABELS, type Role } from '@vendeya/shared';
import { ArrowRight, ChevronRight, Lightbulb, Wallet } from 'lucide-vue-next';
import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import PageHeader from '@/components/PageHeader.vue';
import PlanLock from '@/components/PlanLock.vue';
import Button from '@/components/ui/Button.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import { useAuthStore } from '@/stores/auth';
import { GUIDES } from '../guides';
import type { GuideLink } from '../search';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();

const guide = computed(() => GUIDES.find((g) => g.slug === route.params.slug) ?? null);
const locked = computed(() => !!guide.value?.feature && !auth.can(guide.value.feature));
const roleNames = computed(() => (guide.value?.roles ?? []).map((r: Role) => ROLE_LABELS[r]).join(', '));

/** Solo se muestran los botones de pantallas a las que este usuario puede entrar con su rol. */
function allowed(link: GuideLink) {
  try {
    const roles = router.resolve({ name: link.route }).meta.roles as Role[] | undefined;
    return !roles?.length || auth.hasRole(...roles);
  } catch {
    return false;
  }
}
const links = computed(() => (guide.value?.links ?? []).filter(allowed));
// Otras guías: primero las del mismo módulo, luego las demás.
const others = computed(() => {
  const rest = GUIDES.filter((g) => g.slug !== guide.value?.slug);
  return [...rest.filter((g) => g.module === guide.value?.module), ...rest.filter((g) => g.module !== guide.value?.module)].slice(0, 6);
});
</script>

<template>
  <div class="page-container">
    <template v-if="guide">
      <PageHeader :title="guide.title" :description="guide.summary" :back="{ name: 'help' }" back-label="Todas las guías" />

      <div class="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <article class="min-w-0 space-y-5">
          <PlanLock v-if="locked && guide.feature" :feature="guide.feature" :description="`Tu plan actual no incluye esta parte. Puedes leer la guía y mejorar tu plan cuando quieras.`" />

          <section v-for="(s, i) in guide.sections" :key="i" class="rounded-xl border border-border bg-surface p-4 shadow-card sm:p-5">
            <h2 class="text-base font-semibold text-fg">{{ s.title }}</h2>
            <p v-if="s.text" class="mt-1.5 text-sm leading-relaxed text-fg-muted">{{ s.text }}</p>
            <ol v-if="s.steps?.length" class="mt-3 space-y-2">
              <li v-for="(step, j) in s.steps" :key="j" class="flex gap-3 text-sm leading-relaxed text-fg">
                <span class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">{{ j + 1 }}</span>
                <span class="pt-0.5">{{ step }}</span>
              </li>
            </ol>
            <div v-if="s.example" class="mt-3 flex gap-2.5 rounded-lg bg-success/10 px-3 py-2.5 text-sm text-fg">
              <Wallet class="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />
              <p><span class="font-medium">Ejemplo: </span>{{ s.example }}</p>
            </div>
            <div v-if="s.tip" class="mt-3 flex gap-2.5 rounded-lg bg-warning/10 px-3 py-2.5 text-sm text-fg">
              <Lightbulb class="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
              <p>{{ s.tip }}</p>
            </div>
          </section>

          <section v-if="guide.faqs.length" class="rounded-xl border border-border bg-surface shadow-card">
            <h2 class="px-4 pt-4 text-base font-semibold text-fg sm:px-5">Preguntas frecuentes</h2>
            <div class="mt-2 divide-y divide-border">
              <details v-for="(f, i) in guide.faqs" :key="i" class="group px-4 py-3 sm:px-5">
                <summary class="flex cursor-pointer list-none items-start justify-between gap-3 text-sm font-medium text-fg">
                  {{ f.q }}
                  <ChevronRight class="mt-0.5 h-4 w-4 shrink-0 text-fg-muted transition-transform group-open:rotate-90" aria-hidden="true" />
                </summary>
                <p class="mt-2 text-sm leading-relaxed text-fg-muted">{{ f.a }}</p>
              </details>
            </div>
          </section>
        </article>

        <aside class="space-y-4 lg:sticky lg:top-20 lg:self-start">
          <div v-if="links.length" class="rounded-xl border border-border bg-surface p-4 shadow-card">
            <h2 class="text-sm font-semibold text-fg">Ir a la pantalla</h2>
            <div class="mt-3 flex flex-col gap-2">
              <Button v-for="l in links" :key="l.route + l.label" variant="outline" block :to="{ name: l.route, query: l.query }" class="justify-between">
                {{ l.label }} <ArrowRight class="h-4 w-4" />
              </Button>
            </div>
          </div>
          <div v-if="roleNames" class="rounded-xl border border-border bg-surface p-4 text-sm shadow-card">
            <h2 class="font-semibold text-fg">¿Quién lo usa?</h2>
            <p class="mt-1 text-fg-muted">{{ roleNames }}.</p>
          </div>
          <div class="rounded-xl border border-border bg-surface p-4 shadow-card">
            <h2 class="text-sm font-semibold text-fg">Más guías de {{ guide.module }}</h2>
            <ul class="mt-2 space-y-1">
              <li v-for="g in others" :key="g.slug">
                <RouterLink :to="{ name: 'help-guide', params: { slug: g.slug } }" class="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-fg-muted hover:bg-muted hover:text-fg">
                  <component :is="g.icon" class="h-4 w-4" aria-hidden="true" /> {{ g.title }}
                </RouterLink>
              </li>
            </ul>
          </div>
        </aside>
      </div>
    </template>
    <EmptyState v-else title="No encontramos esa guía" description="Puede que el enlace esté mal escrito. Mira todas las guías en el centro de ayuda.">
      <Button :to="{ name: 'help' }">Ir al centro de ayuda</Button>
    </EmptyState>
  </div>
</template>
