<script setup lang="ts">
import { ChevronRight, Compass, Lock, Search } from 'lucide-vue-next';
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import PageHeader from '@/components/PageHeader.vue';
import Button from '@/components/ui/Button.vue';
import Input from '@/components/ui/Input.vue';
import { useAuthStore } from '@/stores/auth';
import { GUIDES } from '../guides';
import { HELP_MODULES, searchFaqs, searchGuides, type Guide } from '../search';
import { useTourStore } from '../tourStore';

const auth = useAuthStore();
const tour = useTourStore();
const route = useRoute();
const router = useRouter();

const query = ref(typeof route.query.q === 'string' ? route.query.q.slice(0, 80) : '');
watch(query, (q) => void router.replace({ query: q.trim() ? { q: q.trim() } : {} }));

const guides = computed(() => searchGuides(GUIDES, query.value));
const faqs = computed(() => searchFaqs(GUIDES, query.value).slice(0, query.value.trim() ? 12 : 8));
/** Sin búsqueda: guías agrupadas por módulo, en el orden de HELP_MODULES. Con búsqueda: lista plana por relevancia. */
const groups = computed(() => {
  const byModule = new Map<string, Guide[]>();
  for (const g of guides.value) byModule.set(g.module, [...(byModule.get(g.module) ?? []), g]);
  return HELP_MODULES.filter((m) => byModule.has(m)).map((m) => ({ module: m, id: `mod-${m.normalize('NFD').replace(/[^a-zA-Z]+/g, '-').toLowerCase()}`, guides: byModule.get(m)! }));
});
const searching = computed(() => !!query.value.trim());
const locked = (feature?: string) => !!feature && !auth.can(feature as never);
const canTour = computed(() => !!auth.currentMerchantId && !auth.onboardingPending);
</script>

<template>
  <div class="page-container">
    <PageHeader title="Centro de ayuda" description="Guías paso a paso para usar VendeYa, con ejemplos en pesos y respuestas a las preguntas más comunes.">
      <template v-if="canTour" #actions>
        <Button variant="outline" @click="tour.start()"><Compass class="h-4 w-4" /> Ver el recorrido guiado</Button>
      </template>
    </PageHeader>

    <div class="relative mb-6 max-w-xl">
      <label for="help-search" class="sr-only">Buscar en la ayuda</label>
      <Search class="pointer-events-none absolute left-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-fg-muted" aria-hidden="true" />
      <Input id="help-search" v-model="query" type="search" class="pl-9" placeholder="¿Qué necesitas? Ej.: cerrar caja, subir productos, IVA" maxlength="80" autocomplete="off" />
    </div>

    <nav v-if="!searching" aria-label="Módulos" class="mb-6 flex flex-wrap gap-2">
      <a v-for="grp in groups" :key="grp.id" :href="`#${grp.id}`" class="rounded-full border border-border bg-surface px-3 py-1.5 text-sm text-fg hover:border-primary/50 hover:text-primary">
        {{ grp.module }} <span class="text-fg-muted">· {{ grp.guides.length }}</span>
      </a>
    </nav>

    <section v-if="searching" aria-labelledby="guides-title">
      <h2 id="guides-title" class="mb-3 text-sm font-semibold text-fg">Guías que coinciden ({{ guides.length }})</h2>
      <p v-if="!guides.length" class="rounded-xl border border-dashed border-border p-5 text-sm text-fg-muted">
        No encontramos una guía con «{{ query }}». Prueba con otra palabra, por ejemplo «caja», «factura» o «WhatsApp».
      </p>
      <ul v-else class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <li v-for="g in guides" :key="g.slug">
          <RouterLink
            :to="{ name: 'help-guide', params: { slug: g.slug } }"
            class="group flex h-full items-start gap-3 rounded-xl border border-border bg-surface p-4 shadow-card transition-colors hover:border-primary/50"
          >
            <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <component :is="g.icon" class="h-5 w-5" aria-hidden="true" />
            </span>
            <span class="min-w-0 flex-1">
              <span class="flex items-center gap-1.5 font-medium text-fg">
                {{ g.title }}
                <Lock v-if="locked(g.feature)" class="h-3.5 w-3.5 text-fg-muted" aria-label="No incluido en tu plan" />
              </span>
              <span class="mt-0.5 block text-sm text-fg-muted">{{ g.summary }}</span>
              <span v-if="searching" class="mt-1 block text-xs text-primary">{{ g.module }}</span>
            </span>
            <ChevronRight class="mt-2.5 h-4 w-4 shrink-0 text-fg-muted group-hover:text-primary" aria-hidden="true" />
          </RouterLink>
        </li>
      </ul>
    </section>

    <template v-else>
      <section v-for="grp in groups" :id="grp.id" :key="grp.id" :aria-labelledby="`${grp.id}-t`" class="mb-8 scroll-mt-20">
        <h2 :id="`${grp.id}-t`" class="mb-3 text-base font-semibold text-fg">{{ grp.module }}</h2>
        <ul class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <li v-for="g in grp.guides" :key="g.slug">
          <RouterLink
            :to="{ name: 'help-guide', params: { slug: g.slug } }"
            class="group flex h-full items-start gap-3 rounded-xl border border-border bg-surface p-4 shadow-card transition-colors hover:border-primary/50"
          >
            <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <component :is="g.icon" class="h-5 w-5" aria-hidden="true" />
            </span>
            <span class="min-w-0 flex-1">
              <span class="flex items-center gap-1.5 font-medium text-fg">
                {{ g.title }}
                <Lock v-if="locked(g.feature)" class="h-3.5 w-3.5 text-fg-muted" aria-label="No incluido en tu plan" />
              </span>
              <span class="mt-0.5 block text-sm text-fg-muted">{{ g.summary }}</span>
              <span v-if="searching" class="mt-1 block text-xs text-primary">{{ g.module }}</span>
            </span>
            <ChevronRight class="mt-2.5 h-4 w-4 shrink-0 text-fg-muted group-hover:text-primary" aria-hidden="true" />
          </RouterLink>
          </li>
        </ul>
      </section>
    </template>

    <section v-if="faqs.length" aria-labelledby="faq-title" class="mt-8 max-w-3xl">
      <h2 id="faq-title" class="mb-3 text-sm font-semibold text-fg">Preguntas frecuentes</h2>
      <div class="divide-y divide-border rounded-xl border border-border bg-surface">
        <details v-for="(f, i) in faqs" :key="`${f.guide.slug}-${i}`" class="group px-4 py-3">
          <summary class="flex cursor-pointer list-none items-start justify-between gap-3 text-sm font-medium text-fg">
            {{ f.faq.q }}
            <ChevronRight class="mt-0.5 h-4 w-4 shrink-0 text-fg-muted transition-transform group-open:rotate-90" aria-hidden="true" />
          </summary>
          <p class="mt-2 text-sm leading-relaxed text-fg-muted">{{ f.faq.a }}</p>
          <RouterLink :to="{ name: 'help-guide', params: { slug: f.guide.slug } }" class="mt-2 inline-block text-sm font-medium text-primary hover:underline">
            Ver la guía: {{ f.guide.title }}
          </RouterLink>
        </details>
      </div>
    </section>
  </div>
</template>
